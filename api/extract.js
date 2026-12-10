/**
 * Tiny server-side function for optional AI extraction.
 * Keeps API keys strictly on the server (never exposed in browser bundles).
 * Supports Gemini (GEMINI_API_KEY) or OpenAI (OPENAI_API_KEY).
 * Compatible with Vercel/Node serverless `(req, res)` style.
 */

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
Every "quote" MUST be copied verbatim from the input text. If unsure, omit it.`;

function extractJsonObject(raw) {
  if (typeof raw !== 'string') throw new Error('Empty model response');
  const stripped = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  const parsed = JSON.parse(stripped);
  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.proposals)) {
    throw new Error('Model response did not match strict { proposals: [] } JSON schema');
  }
  return parsed;
}

export async function runServerExtraction(requestText) {
  const geminiKey = process.env.GEMINI_API_KEY;
  const openaiKey = process.env.OPENAI_API_KEY;

  if (!geminiKey && !openaiKey) {
    return {
      status: 503,
      body: {
        error: 'Optional AI extraction is not configured on this server (no GEMINI_API_KEY or OPENAI_API_KEY).',
        proposals: [],
      },
    };
  }

  const trimmed = String(requestText || '').slice(0, 12000);
  if (!trimmed.trim()) {
    return { status: 400, body: { error: 'Request text is empty.', proposals: [] } };
  }

  if (geminiKey) {
    const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(geminiKey)}`;
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [{ text: `${SYSTEM_PROMPT}\n\nClient Request:\n"""\n${trimmed}\n"""` }],
          },
        ],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: 'application/json',
        },
      }),
    });

    if (!resp.ok) {
      return {
        status: 502,
        body: { error: `Upstream AI provider returned HTTP ${resp.status}.`, proposals: [] },
      };
    }

    const data = await resp.json();
    const textOut = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
    const parsed = extractJsonObject(textOut);
    return { status: 200, body: { proposals: parsed.proposals.slice(0, 15), provider: 'gemini' } };
  }

  // OpenAI fallback
  const openaiModel = process.env.OPENAI_MODEL || 'gpt-4o-mini';
  const resp = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${openaiKey}`,
    },
    body: JSON.stringify({
      model: openaiModel,
      temperature: 0.1,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: `Client Request:\n"""\n${trimmed}\n"""` },
      ],
    }),
  });

  if (!resp.ok) {
    return {
      status: 502,
      body: { error: `Upstream AI provider returned HTTP ${resp.status}.`, proposals: [] },
    };
  }

  const data = await resp.json();
  const textOut = data?.choices?.[0]?.message?.content || '';
  const parsed = extractJsonObject(textOut);
  return { status: 200, body: { proposals: parsed.proposals.slice(0, 15), provider: 'openai' } };
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.statusCode = 405;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: 'Method not allowed. Use POST.' }));
    return;
  }

  try {
    const text = req.body?.text ?? '';
    const result = await runServerExtraction(text);
    res.statusCode = result.status;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(result.body));
  } catch (err) {
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: err?.message || 'AI extraction failed.', proposals: [] }));
  }
}
