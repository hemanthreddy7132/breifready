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

export function getAiAvailability(config) {
  if (config.geminiApiKey) {
    return { available: true, provider: 'gemini' };
  }
  if (config.openaiApiKey) {
    return { available: true, provider: 'openai' };
  }
  return { available: false, provider: null };
}

function parseStrictModelJson(rawText) {
  if (typeof rawText !== 'string' || !rawText.trim()) {
    throw new ModelResponseError('AI model returned an empty response.', 'AI_MALFORMED_JSON');
  }
  const stripped = rawText
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  let parsed;
  try {
    parsed = JSON.parse(stripped);
  } catch {
    throw new ModelResponseError('AI model returned invalid JSON.', 'AI_MALFORMED_JSON');
  }

  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.proposals)) {
    throw new ModelResponseError(
      'AI model JSON did not match { "proposals": [] } schema.',
      'AI_MALFORMED_JSON'
    );
  }

  return parsed.proposals;
}

class ModelResponseError extends Error {
  constructor(message, code, status = 502) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

async function callProviderOnce(requestText, config, fetchImpl) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.aiTimeoutMs);

  try {
    if (config.geminiApiKey) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        config.geminiModel
      )}:generateContent?key=${encodeURIComponent(config.geminiApiKey)}`;

      const resp = await fetchImpl(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [
            {
              role: 'user',
              parts: [{ text: `${SYSTEM_PROMPT}\n\nClient Request:\n"""\n${requestText}\n"""` }],
            },
          ],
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
          502
        );
      }

      const data = await resp.json();
      const rawOut = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
      return { provider: 'gemini', rawProposals: parseStrictModelJson(rawOut) };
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
          { role: 'user', content: `Client Request:\n"""\n${requestText}\n"""` },
        ],
      }),
    });

    if (!resp.ok) {
      throw new ModelResponseError(
        `AI provider returned HTTP ${resp.status}.`,
        'AI_UPSTREAM_ERROR',
        502
      );
    }

    const data = await resp.json();
    const rawOut = data?.choices?.[0]?.message?.content || '';
    return { provider: 'openai', rawProposals: parseStrictModelJson(rawOut) };
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw new ModelResponseError('AI model request timed out.', 'AI_TIMEOUT', 504);
    }
    if (err instanceof ModelResponseError) throw err;
    throw new ModelResponseError('Failed to reach AI provider.', 'AI_UPSTREAM_ERROR', 502);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Calls the configured model with timeout + 1 retry on transient timeout/upstream failures,
 * drops structurally invalid items, and passes every item through the shared grounding validator.
 */
export async function runVerifiedAiExtraction(requestText, config, fetchImpl = fetch) {
  const aiStatus = getAiAvailability(config);
  if (!aiStatus.available) {
    return {
      ok: false,
      status: 503,
      code: 'AI_UNAVAILABLE',
      error: 'Optional AI extraction is not configured on this server.',
    };
  }

  let providerResult;
  let lastError;
  const maxAttempts = 2; // initial attempt + 1 retry

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      providerResult = await callProviderOnce(requestText, config, fetchImpl);
      break;
    } catch (err) {
      lastError = err;
      // Do not retry malformed JSON; only retry timeout/upstream transport failures
      if (err?.code === 'AI_MALFORMED_JSON' || attempt === maxAttempts) {
        return {
          ok: false,
          status: err?.status || 502,
          code: err?.code || 'AI_ERROR',
          error: err?.message || 'AI extraction failed.',
        };
      }
    }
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
