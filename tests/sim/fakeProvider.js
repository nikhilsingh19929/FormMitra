/**
 * Fake AI provider & HTTP fetch harness for deterministic unit/characterization tests.
 * Zero real network traffic and zero real credentials.
 */

export function createFakeFetch(routes = []) {
  const calls = [];
  let idx = 0;

  async function fakeFetch(url, init = {}) {
    const step = idx < routes.length ? routes[idx] : routes[routes.length - 1];
    idx += 1;

    const entry = typeof step === 'function' ? await step(url, init, idx - 1) : step;
    calls.push({
      url: String(url),
      method: init?.method || 'GET',
      stepIndex: idx - 1,
      matchUrl: entry?.match || null,
    });

    if (entry?.delayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, entry.delayMs));
    }
    if (entry?.throwError) {
      throw entry.throwError instanceof Error ? entry.throwError : new Error(String(entry.throwError));
    }

    const status = entry?.status ?? 200;
    const headers = { 'content-type': 'application/json', ...(entry?.headers || {}) };
    const bodyText = typeof entry?.body === 'string'
      ? entry.body
      : JSON.stringify(entry?.body ?? {});

    return {
      ok: status >= 200 && status < 300,
      status,
      headers: {
        get(name) {
          const k = String(name || '').toLowerCase();
          return headers[k] ?? null;
        },
      },
      async text() {
        return bodyText;
      },
      async json() {
        return JSON.parse(bodyText);
      },
    };
  }

  fakeFetch.calls = calls;
  return fakeFetch;
}

export function wrapGeminiPayload(jsonObj) {
  return {
    candidates: [
      {
        content: {
          parts: [{ text: typeof jsonObj === 'string' ? jsonObj : JSON.stringify(jsonObj) }],
        },
      },
    ],
  };
}

export function wrapOpenAiPayload(jsonObj) {
  return {
    choices: [
      {
        message: {
          content: typeof jsonObj === 'string' ? jsonObj : JSON.stringify(jsonObj),
        },
      },
    ],
  };
}

export function createFakeRouterEnv(extra = {}) {
  return {
    GEMINI_API_KEYS: 'fake-gemini-key-1,fake-gemini-key-2',
    GROQ_API_KEYS: 'fake-groq-key-1',
    OPENROUTER_API_KEYS: 'fake-openrouter-key-1',
    ALLOWED_ORIGINS: 'https://formmitra.example',
    AI_PROVIDER_ORDER: 'gemini,groq,openrouter',
    AI_ROTATION: 'failover',
    AI_MAX_ATTEMPTS: '3',
    ...extra,
  };
}
