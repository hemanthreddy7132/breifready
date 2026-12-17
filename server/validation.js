/**
 * Strict input validation helpers for all API endpoints.
 * Every failure produces { ok: false, status, code, error }.
 */

const TOKEN_REGEX = /^[A-Za-z0-9_-]{24,128}$/;

export function validateExtractBody(body, maxRequestChars = 25000) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_BODY',
      error: 'Request body must be a JSON object.',
    };
  }

  if (typeof body.text !== 'string') {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_TEXT_TYPE',
      error: 'Field "text" must be a string.',
    };
  }

  const trimmed = body.text.trim();
  if (!trimmed) {
    return {
      ok: false,
      status: 400,
      code: 'EMPTY_TEXT',
      error: 'Field "text" cannot be empty.',
    };
  }

  if (body.text.length > maxRequestChars) {
    return {
      ok: false,
      status: 400,
      code: 'INPUT_TOO_LARGE',
      error: `Request text exceeds maximum length of ${maxRequestChars.toLocaleString()} characters.`,
    };
  }

  return { ok: true, text: body.text };
}

export function validateSaveBriefBody(body, maxRequestChars = 25000) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_BODY',
      error: 'Request body must be a JSON object.',
    };
  }

  if (!Array.isArray(body.brief) || body.brief.length === 0 || body.brief.length > 50) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_BRIEF',
      error: 'Field "brief" must be a non-empty array of brief fields.',
    };
  }

  for (const field of body.brief) {
    if (
      !field ||
      typeof field !== 'object' ||
      typeof field.key !== 'string' ||
      typeof field.label !== 'string' ||
      typeof field.value !== 'string'
    ) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_BRIEF_FIELD',
        error: 'Each brief field must include string key, label, and value.',
      };
    }
    if (field.value.length > 5000 || field.label.length > 200 || field.key.length > 100) {
      return {
        ok: false,
        status: 400,
        code: 'BRIEF_FIELD_TOO_LONG',
        error: 'One or more brief fields exceed allowed character limits.',
      };
    }
  }

  if (!Array.isArray(body.checklist) || body.checklist.length > 100) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_CHECKLIST',
      error: 'Field "checklist" must be an array.',
    };
  }

  for (const item of body.checklist) {
    if (!item || typeof item !== 'object' || typeof item.text !== 'string') {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_CHECKLIST_ITEM',
        error: 'Each checklist item must include a string "text".',
      };
    }
    if (item.text.length > 1000) {
      return {
        ok: false,
        status: 400,
        code: 'CHECKLIST_ITEM_TOO_LONG',
        error: 'Checklist item text exceeds 1,000 characters.',
      };
    }
  }

  const questions = Array.isArray(body.questions) ? body.questions : [];
  if (body.questions !== undefined && !Array.isArray(body.questions)) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_QUESTIONS',
      error: 'Field "questions" must be an array when provided.',
    };
  }
  if (questions.length > 100) {
    return {
      ok: false,
      status: 400,
      code: 'TOO_MANY_QUESTIONS',
      error: 'Too many questions.',
    };
  }
  for (const q of questions) {
    if (!q || typeof q !== 'object' || typeof q.question !== 'string' || q.question.length > 1000) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_QUESTION_ITEM',
        error: 'Each question item must include a valid "question" string.',
      };
    }
  }

  const includeOriginalRequest = body.includeOriginalRequest === true;
  let originalRequest = null;

  if (includeOriginalRequest) {
    if (typeof body.originalRequest !== 'string' || !body.originalRequest.trim()) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_ORIGINAL_REQUEST',
        error: 'Original request must be a non-empty string when saving it is opted in.',
      };
    }
    if (body.originalRequest.length > maxRequestChars) {
      return {
        ok: false,
        status: 400,
        code: 'INPUT_TOO_LARGE',
        error: `Original request exceeds maximum length of ${maxRequestChars.toLocaleString()} characters.`,
      };
    }
    originalRequest = body.originalRequest;
  }

  return {
    ok: true,
    data: {
      brief: body.brief.map((f) => ({
        key: f.key,
        label: f.label,
        value: f.value,
        confirmed: Boolean(f.confirmed),
      })),
      checklist: body.checklist.map((c) => ({
        id: typeof c.id === 'string' ? c.id : undefined,
        text: c.text,
        quote: typeof c.quote === 'string' ? c.quote : '',
        done: Boolean(c.done),
      })),
      questions: questions.map((q) => ({
        id: typeof q.id === 'string' ? q.id : undefined,
        question: q.question,
        priority: typeof q.priority === 'string' ? q.priority : 'medium',
        label: typeof q.label === 'string' ? q.label : 'Missing',
        quote: typeof q.quote === 'string' ? q.quote : '',
        quotes: Array.isArray(q.quotes)
          ? q.quotes.filter((r) => typeof r === 'string' && r.length <= 1000).slice(0, 20)
          : [],
      })),
      originalRequest,
    },
  };
}

export function validateTokenParam(token) {
  if (typeof token !== 'string' || !TOKEN_REGEX.test(token)) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_TOKEN',
      error: 'Invalid brief token format.',
    };
  }
  return { ok: true, token };
}
