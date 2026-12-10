import { setTimeout as delay } from 'node:timers/promises';
import { validateItems } from '../src/engine/validator.js';
import { FIXED_DECISIONS } from '../src/data/decisionList.js';

const VALID_DECISION_KEYS = new Set(FIXED_DECISIONS.map((d) => d.key));
const VALID_LABELS = new Set(['Confirmed', 'Unclear']);
const VALID_PRIORITIES = new Set(['blocking', 'high', 'medium', 'low']);

const SYSTEM_PROMPT = `You are a strict requirements extractor for BriefReady.
Extract ONLY additional facts or ambiguities explicitly present in the client request.
NEVER invent requirements, dates, budgets, or features.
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

export function createAiHealthTracker() {
  return {
    checkedAt: 0,
    available: false,
    provider: null,
    reason: null,
    inFlightProbe: null,
    dailyDayKey: getUtcDayKey(),
    dailyCount: 0,
  };
}

function syncDailyCounter(tracker) {
  const today = getUtcDayKey();
  if (tracker.dailyDayKey !== today) {
    tracker.dailyDayKey = today;
    tracker.dailyCount = 0;
  }
}

export function getAiConfiguration(config) {
  if (config.geminiApiKey) {
    return { configured: true, provider: 'gemini', model: config.geminiModel };
  }
  if (config.openaiApiKey) {
    return { configured: true, provider: 'openai', model: config.openaiModel };
  }
  return { configured: false, provider: null, model: null };
}

class ModelResponseError extends Error {
  constructor(message, code, status = 502, upstreamStatus = null) {
    super(message);
    this.code = code;
    this.status = status;
    this.upstreamStatus = upstreamStatus;
  }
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

async function callProviderOnce(promptText, config, fetchImpl, timeoutMs, modelOverride = null) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    if (config.geminiApiKey) {
      const targetModel = modelOverride || config.geminiModel;
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        targetModel
      )}:generateContent?key=${encodeURIComponent(config.geminiApiKey)}`;

      const resp = await fetchImpl(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: promptText }] }],
          generationConfig: {
            temperature: 0.1,
            responseMimeType: 'application/json',
          },
        }),
      });

      if (!resp.ok) {
        throw new ModelResponseError(
          `AI provider returned HTTP ${resp.status}.`,
          'AI_UPSTREAM_ERROR',
          resp.status === 503 || resp.status === 429 ? 503 : 502,
          resp.status
        );
      }

      const data = await resp.json();
      const rawOut = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
      return {
        provider: 'gemini',
        model: targetModel,
        upstreamStatus: resp.status,
        rawProposals: parseStrictModelJson(rawOut),
      };
    }

    const resp = await fetchImpl('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.openaiApiKey}`,
      },
      signal: controller.signal,
      body: JSON.stringify({
        model: config.openaiModel,
        temperature: 0.1,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: promptText },
        ],
      }),
    });

    if (!resp.ok) {
      throw new ModelResponseError(
        `AI provider returned HTTP ${resp.status}.`,
        'AI_UPSTREAM_ERROR',
        502,
        resp.status
      );
    }

    const data = await resp.json();
    const rawOut = data?.choices?.[0]?.message?.content || '';
    return {
      provider: 'openai',
      model: config.openaiModel,
      upstreamStatus: resp.status,
      rawProposals: parseStrictModelJson(rawOut),
    };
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

/**
 * Reports `{ configured, available, provider, reason? }` for `/api/health`.
 * Caches live probes for `config.aiHealthTtlMs` (default 10 min) and deduplicates
 * concurrent probes so `/api/health` never hammers Gemini on every request.
 */
export async function checkAiHealth(
  config,
  fetchImpl = fetch,
  tracker = createAiHealthTracker(),
  { enableLogging = true } = {}
) {
  const { configured, provider, model } = getAiConfiguration(config);
  if (!configured) {
    return { configured: false, available: false, provider: null };
  }

  syncDailyCounter(tracker);
  const dailyCap = Number(config.aiDailyCap || 200);
  if (tracker.dailyCount >= dailyCap) {
    return {
      configured: true,
      available: false,
      provider,
      reason: 'AI_DAILY_CAP_REACHED',
    };
  }

  const now = Date.now();
  const successTtl = Number(config.aiHealthTtlMs || 600000);
  const failureTtl = Math.min(successTtl, 30000);
  const effectiveTtl = tracker.available ? successTtl : failureTtl;
  if (tracker.checkedAt > 0 && now - tracker.checkedAt < effectiveTtl && tracker.provider === provider) {
    return {
      configured: true,
      available: tracker.available,
      provider,
      ...(tracker.reason ? { reason: tracker.reason } : {}),
    };
  }

  if (tracker.inFlightProbe) {
    return tracker.inFlightProbe;
  }

  const probeTimeout = Number(config.aiTimeoutMs || 8000);
  const probePrompt = config.geminiApiKey
    ? 'Return strict JSON: {"proposals":[]}'
    : 'Client Request:\n"""\nPing\n"""';

  tracker.inFlightProbe = (async () => {
    try {
      const res = await callProviderOnce(probePrompt, config, fetchImpl, probeTimeout);
      tracker.checkedAt = Date.now();
      tracker.available = true;
      tracker.provider = res.provider;
      tracker.reason = null;
      logUpstreamEvent({
        action: 'health_probe',
        provider: res.provider,
        model: res.model,
        upstreamStatus: res.upstreamStatus,
        enableLogging,
      });
      return { configured: true, available: true, provider: res.provider };
    } catch (err) {
      tracker.checkedAt = Date.now();
      tracker.available = false;
      tracker.provider = provider;
      tracker.reason = err?.code || 'AI_UPSTREAM_ERROR';
      logUpstreamEvent({
        action: 'health_probe',
        provider,
        model,
        upstreamStatus: err?.upstreamStatus ?? null,
        errorType: tracker.reason,
        enableLogging,
      });
      return {
        configured: true,
        available: false,
        provider,
        reason: tracker.reason,
      };
    } finally {
      tracker.inFlightProbe = null;
    }
  })();

  return tracker.inFlightProbe;
}

/**
 * Calls the configured model with global daily cap + timeout + 1 retry on transient failures,
 * drops structurally invalid items, and passes every item through the shared grounding validator.
 */
export async function runVerifiedAiExtraction(
  requestText,
  config,
  fetchImpl = fetch,
  tracker = null,
  { enableLogging = true } = {}
) {
  const { configured, provider, model } = getAiConfiguration(config);
  if (!configured) {
    return {
      ok: false,
      status: 503,
      code: 'AI_UNAVAILABLE',
      error: 'Optional AI extraction is not configured on this server.',
    };
  }

  const dailyCap = Number(config.aiDailyCap || 200);
  if (tracker) {
    syncDailyCounter(tracker);
    if (tracker.dailyCount >= dailyCap) {
      logUpstreamEvent({
        action: 'extract_blocked',
        provider,
        model,
        errorType: 'AI_DAILY_CAP_REACHED',
        enableLogging,
      });
      return {
        ok: false,
        status: 429,
        code: 'AI_DAILY_CAP_REACHED',
        error: 'AI limit reached, rule-based review still works.',
      };
    }
    tracker.dailyCount += 1;
  }

  const promptText = config.geminiApiKey
    ? `${SYSTEM_PROMPT}\n\nClient Request:\n"""\n${requestText}\n"""`
    : `Client Request:\n"""\n${requestText}\n"""`;

  const attemptModels = [model];
  if (config.geminiApiKey) {
    // Primary -> retry primary after 400ms on 503/429 (or 1 retry on other errors) -> optional fallback model
    attemptModels.push(model);
    if (config.geminiFallbackModel && config.geminiFallbackModel !== model) {
      attemptModels.push(config.geminiFallbackModel);
    }
  } else {
    attemptModels.push(model);
  }

  let providerResult;
  let lastError;

  for (let idx = 0; idx < attemptModels.length; idx += 1) {
    const targetModel = attemptModels[idx];
    const isFallbackStep = config.geminiApiKey && idx === 2;
    try {
      providerResult = await callProviderOnce(
        promptText,
        config,
        fetchImpl,
        config.aiTimeoutMs,
        config.geminiApiKey ? targetModel : null
      );
      logUpstreamEvent({
        action: isFallbackStep ? 'extract_fallback' : 'extract',
        provider: providerResult.provider,
        model: providerResult.model,
        upstreamStatus: providerResult.upstreamStatus,
        enableLogging,
      });
      if (tracker) {
        tracker.checkedAt = Date.now();
        tracker.available = true;
        tracker.provider = providerResult.provider;
        tracker.reason = null;
      }
      break;
    } catch (err) {
      lastError = err;
      logUpstreamEvent({
        action: isFallbackStep ? 'extract_fallback' : `extract_attempt_${idx + 1}`,
        provider,
        model: targetModel,
        upstreamStatus: err?.upstreamStatus ?? null,
        errorType: err?.code || 'AI_ERROR',
        enableLogging,
      });

      const isTransientRateOrBusy = err?.upstreamStatus === 503 || err?.upstreamStatus === 429;

      // Never retry malformed JSON; stop after attempt 2 unless a fallback model exists for 503/429
      if (
        err?.code === 'AI_MALFORMED_JSON' ||
        (idx === 1 && !(isTransientRateOrBusy && attemptModels.length > 2)) ||
        idx === attemptModels.length - 1
      ) {
        if (tracker) {
          tracker.checkedAt = Date.now();
          tracker.available = false;
          tracker.provider = provider;
          tracker.reason = err?.code || 'AI_ERROR';
        }
        const friendlyError =
          err?.code === 'AI_TIMEOUT' || err?.code === 'AI_MALFORMED_JSON'
            ? err.message
            : 'AI unavailable, rule-based review still works.';
        return {
          ok: false,
          status: err?.status || 503,
          code: err?.code || 'AI_ERROR',
          error: friendlyError,
        };
      }

      if (idx === 0 && isTransientRateOrBusy) {
        await delay(400);
      }
    }
  }

  if (!providerResult && lastError) {
    return {
      ok: false,
      status: lastError?.status || 503,
      code: lastError?.code || 'AI_ERROR',
      error: 'AI unavailable, rule-based review still works.',
    };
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

  // Reuse the shared grounding validator on every item
  const validation = validateItems(requestText, candidates);
  const verifiedProposals = validation.items.filter((item) => item.verified === true);
  const rejectedCount = droppedInvalidStructure + validation.stats.failedQuotes;

  return {
    ok: true,
    status: 200,
    provider: providerResult.provider,
    proposals: verifiedProposals,
    rejectedCount,
  };
}
