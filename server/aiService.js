import { setTimeout as delay } from 'node:timers/promises';
import { validateItems } from '../src/engine/validator.js';
import { validateAiConfirmedContext } from '../src/engine/contextGuard.js';
import { FIXED_DECISIONS } from '../src/data/decisionList.js';

const VALID_DECISION_KEYS = new Set(FIXED_DECISIONS.map((d) => d.key));
const VALID_LABELS = new Set(['Confirmed', 'Unclear']);
const VALID_PRIORITIES = new Set(['blocking', 'high', 'medium', 'low']);

const SYSTEM_PROMPT = `You are a strict requirements extractor for BriefReady.
Extract ONLY additional facts or ambiguities explicitly present in the client request.
NEVER invent requirements, dates, budgets, or features.
NEVER mark negated ("no X", "don't need Y"), questioned ("do you provide Z?"), hedged ("maybe", "around", "probably"), or hypothetical ("if we add", "could we") statements as Confirmed.
Return STRICT JSON ONLY matching:
{
  "proposals": [
    {
      "label": "Confirmed" | "Unclear",
      "title": "Short title",
      "quote": "EXACT verbatim substring copied from the client request",
      "note": "Brief factual explanation",
      "question": "Clarifying question if Unclear, or empty string if Confirmed",
      "priority": "blocking" | "high" | "medium" | "low",
      "category": "deliverable" | "platform" | "feature" | "constraint" | "date" | "responsibility" | "vague",
      "decisionKey": null
    }
  ]
}
Every "quote" MUST be a non-empty verbatim substring copied from the input text.`;

function getUtcDayKey() {
  return new Date().toISOString().slice(0, 10);
}

/** Display names, used in logs and (through /api/health) in the AI consent notice. */
export const PROVIDER_LABELS = Object.freeze({ gemini: 'Google Gemini', groq: 'Groq' });

/**
 * One tracker per server: the shared daily cap (all providers together) and a cached health state
 * per provider, so /api/health probes each provider at most once per TTL.
 */
export function createAiHealthTracker() {
  return {
    dailyDayKey: getUtcDayKey(),
    dailyCount: 0,
    providers: {},
  };
}

function providerState(tracker, name) {
  if (!tracker.providers[name]) {
    tracker.providers[name] = { checkedAt: 0, available: false, reason: null, inFlightProbe: null };
  }
  return tracker.providers[name];
}

function syncDailyCounter(tracker) {
  const today = getUtcDayKey();
  if (tracker.dailyDayKey !== today) {
    tracker.dailyDayKey = today;
    tracker.dailyCount = 0;
  }
}

function providerKey(config, name) {
  if (name === 'gemini') return config.geminiApiKey;
  if (name === 'groq') return config.groqApiKey;
  return '';
}

function providerModel(config, name) {
  return name === 'groq' ? config.groqModel : config.geminiModel;
}

/** Providers listed in AI_PROVIDERS, in order, with whether each has a key. */
export function listAiProviders(config) {
  const order = Array.isArray(config.aiProviders) && config.aiProviders.length ? config.aiProviders : ['gemini'];
  return order.map((name) => ({ name, model: providerModel(config, name), configured: Boolean(providerKey(config, name)) }));
}

/** The providers that will actually be called (listed and with a key), in order. */
export function getConfiguredProviders(config) {
  return listAiProviders(config).filter((p) => p.configured);
}

export function getAiConfiguration(config) {
  const providers = getConfiguredProviders(config);
  if (!providers.length) return { configured: false, provider: null, model: null, providers: [] };
  return { configured: true, provider: providers[0].name, model: providers[0].model, providers };
}

class ModelResponseError extends Error {
  constructor(message, code, status = 502, upstreamStatus = null) {
    super(message);
    this.code = code;
    this.status = status;
    this.upstreamStatus = upstreamStatus;
  }
}

/** What kind of failure this was, for a one-line message in the UI. */
export function aiFailureKind(err) {
  if (err?.code === 'AI_TIMEOUT') return 'timeout';
  if (err?.code === 'AI_MALFORMED_JSON') return 'bad-json';
  if (err?.code === 'AI_DAILY_CAP_REACHED') return 'quota';
  if (err?.upstreamStatus === 429) return 'rate-limited';
  if (err?.upstreamStatus === 503) return 'busy';
  return 'unavailable';
}

function logUpstreamEvent({ action, provider, model, upstreamStatus, errorType, enableLogging }) {
  if (!enableLogging) return;
  const statusPart = upstreamStatus != null ? ` status=${upstreamStatus}` : '';
  const errPart = errorType ? ` errorType=${errorType}` : '';
  console.log(`[AI] action=${action} provider=${provider} model=${model}${statusPart}${errPart}`);
}

function parseStrictModelJson(rawText) {
  if (typeof rawText !== 'string' || !rawText.trim()) {
    throw new ModelResponseError('AI model returned an empty response.', 'AI_MALFORMED_JSON', 502, 200);
  }
  const stripped = rawText
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  let parsed;
  try {
    parsed = JSON.parse(stripped);
  } catch {
    throw new ModelResponseError('AI model returned invalid JSON.', 'AI_MALFORMED_JSON', 502, 200);
  }

  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.proposals)) {
    throw new ModelResponseError(
      'AI model JSON did not match { "proposals": [] } schema.',
      'AI_MALFORMED_JSON',
      502,
      200
    );
  }

  return parsed.proposals;
}

/**
 * One HTTP call to a provider with its own timeout. Every failure becomes a ModelResponseError:
 * HTTP status (503/429/...), AI_TIMEOUT, network error, or AI_MALFORMED_JSON. Never logs the key or text.
 */
async function postJson(fetchImpl, url, { headers, body }, timeoutMs, extractText) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      signal: controller.signal,
      body: JSON.stringify(body),
    });
    if (!resp.ok) {
      throw new ModelResponseError(
        `AI provider returned HTTP ${resp.status}.`,
        'AI_UPSTREAM_ERROR',
        resp.status === 503 || resp.status === 429 ? 503 : 502,
        resp.status
      );
    }
    let data;
    try {
      data = await resp.json();
    } catch {
      throw new ModelResponseError('AI model returned invalid JSON.', 'AI_MALFORMED_JSON', 502, 200);
    }
    return { upstreamStatus: resp.status, rawProposals: parseStrictModelJson(extractText(data)) };
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw new ModelResponseError('AI model request timed out.', 'AI_TIMEOUT', 504, 'TIMEOUT');
    }
    if (err instanceof ModelResponseError) throw err;
    throw new ModelResponseError('Failed to reach AI provider.', 'AI_UPSTREAM_ERROR', 502, 'NETWORK_ERROR');
  } finally {
    clearTimeout(timer);
  }
}

async function callGemini(requestText, config, fetchImpl, timeoutMs, model, { probe = false } = {}) {
  const promptText = probe ? requestText : `${SYSTEM_PROMPT}\n\nClient Request:\n"""\n${requestText}\n"""`;
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(config.geminiApiKey)}`;
  const res = await postJson(
    fetchImpl,
    url,
    {
      headers: {},
      body: {
        contents: [{ role: 'user', parts: [{ text: promptText }] }],
        generationConfig: { temperature: 0.1, responseMimeType: 'application/json' },
      },
    },
    timeoutMs,
    (data) => data?.candidates?.[0]?.content?.parts?.[0]?.text || ''
  );
  return { provider: 'gemini', model, ...res };
}

async function callGroq(requestText, config, fetchImpl, timeoutMs, model, { probe = false } = {}) {
  const messages = probe
    ? [{ role: 'user', content: requestText }]
    : [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: `Client Request:\n"""\n${requestText}\n"""` },
      ];
  const res = await postJson(
    fetchImpl,
    'https://api.groq.com/openai/v1/chat/completions',
    {
      headers: { Authorization: `Bearer ${config.groqApiKey}` },
      body: { model, messages, temperature: 0.1, response_format: { type: 'json_object' } },
    },
    timeoutMs,
    (data) => data?.choices?.[0]?.message?.content || ''
  );
  return { provider: 'groq', model, ...res };
}

const CALLERS = { gemini: callGemini, groq: callGroq };

/** Each provider's attempt plan: Gemini keeps its retry and fallback model; Groq is one call. */
function attemptPlan(config, name) {
  if (name !== 'gemini') return [providerModel(config, name)];
  const plan = [config.geminiModel, config.geminiModel];
  if (config.geminiFallbackModel && config.geminiFallbackModel !== config.geminiModel) plan.push(config.geminiFallbackModel);
  return plan;
}

/**
 * Runs one provider within `deadline` (ms timestamp). Gemini: primary, then the primary again
 * (after 400 ms on 503/429), then its fallback model only on 503/429; malformed JSON is never retried.
 * Returns { ok: true, result } or { ok: false, err }.
 */
async function runProvider(name, requestText, config, fetchImpl, deadline, enableLogging) {
  const call = CALLERS[name];
  const plan = attemptPlan(config, name);
  let lastErr = null;
  for (let idx = 0; idx < plan.length; idx += 1) {
    const remaining = deadline - Date.now();
    if (remaining < 200) {
      lastErr = lastErr || new ModelResponseError('AI model request timed out.', 'AI_TIMEOUT', 504, 'TIMEOUT');
      break;
    }
    const model = plan[idx];
    try {
      const result = await call(requestText, config, fetchImpl, Math.min(config.aiTimeoutMs, remaining), model);
      logUpstreamEvent({ action: idx === 2 ? 'extract_fallback' : 'extract', provider: name, model, upstreamStatus: result.upstreamStatus, enableLogging });
      return { ok: true, result };
    } catch (err) {
      lastErr = err;
      logUpstreamEvent({ action: idx === 2 ? 'extract_fallback' : `extract_attempt_${idx + 1}`, provider: name, model, upstreamStatus: err?.upstreamStatus ?? null, errorType: err?.code || 'AI_ERROR', enableLogging });
      const transient = err?.upstreamStatus === 503 || err?.upstreamStatus === 429;
      if (err?.code === 'AI_MALFORMED_JSON') break;
      if (idx === 1 && !(transient && plan.length > 2)) break;
      if (idx === 0 && transient) await delay(400);
    }
  }
  return { ok: false, err: lastErr };
}

function healthEntry(p, state) {
  if (!p.configured) return { name: p.name, label: PROVIDER_LABELS[p.name], configured: false, available: false };
  return {
    name: p.name,
    label: PROVIDER_LABELS[p.name],
    configured: true,
    available: Boolean(state?.available),
    ...(state?.reason ? { reason: state.reason } : {}),
  };
}

/**
 * Reports AI availability for /api/health: the first available provider as `provider`, plus
 * `providers` (each listed provider's configured/available state). Each provider is probed at most
 * once per TTL (10 min after success, 30 s after failure); concurrent requests share one probe.
 */
export async function checkAiHealth(
  config,
  fetchImpl = fetch,
  tracker = createAiHealthTracker(),
  { enableLogging = true } = {}
) {
  const listed = listAiProviders(config);
  const configured = listed.filter((p) => p.configured);
  if (!configured.length) {
    return { configured: false, available: false, provider: null, providers: listed.map((p) => healthEntry(p, null)) };
  }

  syncDailyCounter(tracker);
  const dailyCap = Number(config.aiDailyCap || 200);
  if (tracker.dailyCount >= dailyCap) {
    return {
      configured: true,
      available: false,
      provider: configured[0].name,
      reason: 'AI_DAILY_CAP_REACHED',
      providers: listed.map((p) => (p.configured ? { ...healthEntry(p, { available: false }), reason: 'AI_DAILY_CAP_REACHED' } : healthEntry(p, null))),
    };
  }

  const successTtl = Number(config.aiHealthTtlMs || 600000);
  const failureTtl = Math.min(successTtl, 30000);
  const probeTimeout = Math.min(Number(config.aiTimeoutMs || 8000), Number(config.aiProviderTimeoutMs || 9000));
  const probePrompt = 'Return strict JSON: {"proposals":[]}';

  await Promise.all(
    configured.map(async (p) => {
      const state = providerState(tracker, p.name);
      const ttl = state.available ? successTtl : failureTtl;
      if (state.checkedAt > 0 && Date.now() - state.checkedAt < ttl) return;
      if (!state.inFlightProbe) {
        state.inFlightProbe = (async () => {
          try {
            const res = await CALLERS[p.name](probePrompt, config, fetchImpl, probeTimeout, p.model, { probe: true });
            Object.assign(state, { checkedAt: Date.now(), available: true, reason: null });
            logUpstreamEvent({ action: 'health_probe', provider: p.name, model: p.model, upstreamStatus: res.upstreamStatus, enableLogging });
          } catch (err) {
            Object.assign(state, { checkedAt: Date.now(), available: false, reason: err?.code || 'AI_UPSTREAM_ERROR' });
            logUpstreamEvent({ action: 'health_probe', provider: p.name, model: p.model, upstreamStatus: err?.upstreamStatus ?? null, errorType: state.reason, enableLogging });
          } finally {
            state.inFlightProbe = null;
          }
        })();
      }
      await state.inFlightProbe;
    })
  );

  const providers = listed.map((p) => healthEntry(p, p.configured ? providerState(tracker, p.name) : null));
  const firstUp = providers.find((p) => p.available);
  if (firstUp) return { configured: true, available: true, provider: firstUp.name, providers };
  const first = providers.find((p) => p.configured);
  return { configured: true, available: false, provider: first.name, reason: first.reason || 'AI_UPSTREAM_ERROR', providers };
}

/**
 * Tries each configured provider in order (AI_PROVIDERS) and moves to the next on any failure:
 * 503, 429, timeout, network error, malformed or non-JSON output (and any other upstream error).
 * A provider that is not last gets at most AI_PROVIDER_TIMEOUT_MS; the chain stops at
 * AI_TOTAL_TIMEOUT_MS. The daily cap counts every provider called, across all providers.
 * Whatever provider answers, its output goes through the same strict JSON parsing, structure
 * checks and the shared quote validator below.
 */
export async function runVerifiedAiExtraction(
  requestText,
  config,
  fetchImpl = fetch,
  tracker = null,
  { enableLogging = true } = {}
) {
  const providers = getConfiguredProviders(config);
  if (!providers.length) {
    return {
      ok: false,
      status: 503,
      code: 'AI_UNAVAILABLE',
      kind: 'not-configured',
      error: 'Optional AI extraction is not configured on this server.',
    };
  }

  const dailyCap = Number(config.aiDailyCap || 200);
  const start = Date.now();
  const totalDeadline = start + Number(config.aiTotalTimeoutMs || 19000);
  const tried = [];
  let providerResult = null;
  let lastError = null;

  for (let i = 0; i < providers.length; i += 1) {
    const p = providers[i];
    if (tracker) {
      syncDailyCounter(tracker);
      if (tracker.dailyCount >= dailyCap) {
        logUpstreamEvent({ action: 'extract_blocked', provider: p.name, model: p.model, errorType: 'AI_DAILY_CAP_REACHED', enableLogging });
        lastError = new ModelResponseError('AI limit reached, rule-based review still works.', 'AI_DAILY_CAP_REACHED', 429, null);
        break;
      }
      tracker.dailyCount += 1;
    }
    if (totalDeadline - Date.now() < 200) break;
    const isLast = i === providers.length - 1;
    const deadline = isLast ? totalDeadline : Math.min(totalDeadline, Date.now() + Number(config.aiProviderTimeoutMs || 9000));
    tried.push(p.name);
    const outcome = await runProvider(p.name, requestText, config, fetchImpl, deadline, enableLogging);
    if (tracker) {
      Object.assign(providerState(tracker, p.name), outcome.ok
        ? { checkedAt: Date.now(), available: true, reason: null }
        : { checkedAt: Date.now(), available: false, reason: outcome.err?.code || 'AI_ERROR' });
    }
    if (outcome.ok) {
      providerResult = outcome.result;
      if (i > 0) logUpstreamEvent({ action: 'provider_fallback', provider: p.name, model: p.model, enableLogging });
      break;
    }
    lastError = outcome.err;
  }

  if (!providerResult) {
    const err = lastError || new ModelResponseError('AI model request timed out.', 'AI_TIMEOUT', 504, 'TIMEOUT');
    if (err.code === 'AI_DAILY_CAP_REACHED') {
      return { ok: false, status: 429, code: 'AI_DAILY_CAP_REACHED', kind: 'quota', error: 'AI limit reached, rule-based review still works.' };
    }
    if (tried.length > 1) {
      // Several providers failed for different reasons: one clean message.
      return {
        ok: false,
        status: 503,
        code: 'AI_ALL_PROVIDERS_FAILED',
        kind: 'unavailable',
        error: 'AI unavailable, rule-based review still works.',
        tried,
      };
    }
    const friendlyError =
      err.code === 'AI_TIMEOUT' || err.code === 'AI_MALFORMED_JSON' ? err.message : 'AI unavailable, rule-based review still works.';
    return { ok: false, status: err.status || 503, code: err.code || 'AI_ERROR', kind: aiFailureKind(err), error: friendlyError };
  }

  // Filter structurally valid items (every item MUST have non-empty quote and title)
  const candidates = [];
  let droppedInvalidStructure = 0;

  for (const [idx, raw] of providerResult.rawProposals.slice(0, 20).entries()) {
    if (
      !raw ||
      typeof raw !== 'object' ||
      typeof raw.title !== 'string' ||
      !raw.title.trim() ||
      typeof raw.quote !== 'string' ||
      !raw.quote.trim()
    ) {
      droppedInvalidStructure += 1;
      continue;
    }

    const label = VALID_LABELS.has(raw.label) ? raw.label : 'Unclear';
    const priority = VALID_PRIORITIES.has(String(raw.priority || '').toLowerCase())
      ? String(raw.priority).toLowerCase()
      : 'medium';

    candidates.push({
      id: `ai-srv-${idx}`,
      label,
      title: raw.title.trim().slice(0, 140),
      quote: raw.quote.trim(),
      note: typeof raw.note === 'string' ? raw.note.trim().slice(0, 300) : 'Proposed by AI.',
      question: typeof raw.question === 'string' ? raw.question.trim().slice(0, 260) : '',
      priority,
      category: typeof raw.category === 'string' ? raw.category.trim().slice(0, 40) : 'ai-extra',
      decisionKey:
        typeof raw.decisionKey === 'string' && VALID_DECISION_KEYS.has(raw.decisionKey)
          ? raw.decisionKey
          : null,
      source: 'ai',
    });
  }

  // Reuse the shared grounding validator on every item, then enforce context rules on Confirmed items
  const validation = validateItems(requestText, candidates);
  let contextRejected = 0;
  const verifiedProposals = [];
  for (const item of validation.items) {
    if (item.verified !== true) continue;
    if (item.label === 'Confirmed') {
      const ctx = validateAiConfirmedContext(requestText, item.quote, item.decisionKey);
      if (!ctx.ok) {
        contextRejected += 1;
        continue;
      }
    }
    verifiedProposals.push(item);
  }
  const rejectedCount = droppedInvalidStructure + validation.stats.failedQuotes + contextRejected;

  return {
    ok: true,
    status: 200,
    provider: providerResult.provider,
    model: providerResult.model,
    proposals: verifiedProposals,
    rejectedCount,
  };
}
