/**
 * Stage S5: Provider Pool & Capability Adapters.
 * Wraps the repo's existing AI providers cleanly with capability metadata,
 * key expansion, and D7 generous Gemini thinking-time headroom.
 */

export const PROVIDER_CAPABILITIES = Object.freeze({
  gemini: { vision: true, structuredJson: true, thinking: true, defaultTimeoutMs: 42_000 },
  openai: { vision: true, structuredJson: true, thinking: false, defaultTimeoutMs: 28_000 },
  groq: { vision: true, structuredJson: true, thinking: false, defaultTimeoutMs: 22_000 },
  openrouter: { vision: true, structuredJson: true, thinking: false, defaultTimeoutMs: 28_000 },
  sambanova: { vision: true, structuredJson: false, thinking: false, defaultTimeoutMs: 25_000 },
  nvidia: { vision: true, structuredJson: false, thinking: false, defaultTimeoutMs: 28_000 },
  cloudflare: { vision: true, structuredJson: false, thinking: false, defaultTimeoutMs: 25_000 },
});

const OPENAI_ENDPOINTS = Object.freeze({
  openai: { url: 'https://api.openai.com/v1/chat/completions', defaultModel: 'gpt-4.1-nano' },
  groq: { url: 'https://api.groq.com/openai/v1/chat/completions', defaultModel: 'meta-llama/llama-4-scout-17b-16e-instruct' },
  openrouter: { url: 'https://openrouter.ai/api/v1/chat/completions', defaultModel: 'google/gemini-2.5-flash-lite' },
  sambanova: { url: 'https://api.sambanova.ai/v1/chat/completions', defaultModel: 'Llama-3.2-11B-Vision-Instruct' },
  nvidia: { url: 'https://integrate.api.nvidia.com/v1/chat/completions', defaultModel: 'meta/llama-3.2-11b-vision-instruct' },
});

function splitKeys(val) {
  return String(val || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function buildProviderPoolV2(env = process.env, opts = {}) {
  const mode = String(opts.mode || 'note').toLowerCase();
  const noteOnlyGemini = mode === 'note' || mode === 'auto';
  const defaultOrder = noteOnlyGemini
    ? 'gemini,openrouter,openai'
    : 'gemini,openrouter,openai,groq,sambanova,nvidia,cloudflare';
  const allowedSet = noteOnlyGemini
    ? new Set(['gemini', 'openrouter', 'openai'])
    : new Set(Object.keys(PROVIDER_CAPABILITIES));
  const order = String(env.AI_PROVIDER_ORDER || defaultOrder)
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter((p) => (p in PROVIDER_CAPABILITIES) && allowedSet.has(p));
  if (noteOnlyGemini) {
    order.sort((a, b) => (a === 'gemini' ? -1 : b === 'gemini' ? 1 : 0));
  }

  const requireStructured = Boolean(opts.requireStructured);
  const pool = [];

  for (const provider of order) {
    const caps = PROVIDER_CAPABILITIES[provider];
    if (requireStructured && !caps.structuredJson) continue;

    if (provider === 'gemini') {
      const keys = splitKeys(env.GEMINI_API_KEYS || env.GEMINI_API_KEY);
      const model = env.GEMINI_MODEL || 'gemini-2.5-flash-lite';
      keys.forEach((key, idx) => pool.push({ slotId: `gemini#${idx + 1}`, provider, key, model, caps }));
    } else if (provider === 'cloudflare') {
      const keys = splitKeys(env.CLOUDFLARE_API_TOKENS || env.CLOUDFLARE_API_TOKEN);
      const accountId = String(env.CLOUDFLARE_ACCOUNT_ID || '').trim();
      const model = env.CLOUDFLARE_MODEL || '@cf/meta/llama-3.2-11b-vision-instruct';
      if (accountId) {
        keys.forEach((key, idx) => pool.push({ slotId: `cloudflare#${idx + 1}`, provider, key, model, accountId, caps }));
      }
    } else if (provider in OPENAI_ENDPOINTS) {
      const envKeyMap = {
        openai: env.OPENAI_API_KEYS || env.OPENAI_API_KEY,
        groq: env.GROQ_API_KEYS || env.GROQ_API_KEY,
        openrouter: env.OPENROUTER_API_KEYS || env.OPENROUTER_API_KEY,
        sambanova: env.SAMBANOVA_API_KEYS || env.SAMBANOVA_API_KEY,
        nvidia: env.NVIDIA_API_KEYS || env.NVIDIA_API_KEY,
      };
      const envModelMap = {
        openai: env.OPENAI_MODEL,
        groq: env.GROQ_MODEL,
        openrouter: env.OPENROUTER_MODEL,
        sambanova: env.SAMBANOVA_MODEL,
        nvidia: env.NVIDIA_MODEL,
      };
      const keys = splitKeys(envKeyMap[provider]);
      const model = envModelMap[provider] || OPENAI_ENDPOINTS[provider].defaultModel;
      keys.forEach((key, idx) => pool.push({ slotId: `${provider}#${idx + 1}`, provider, key, model, caps }));
    }
  }
  return pool;
}

export function extractJsonFromProviderResponse(text) {
  const raw = String(text || '').trim();
  if (!raw) return null;
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(raw);
  const candidate = fenced ? fenced[1].trim() : raw;
  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(candidate.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

function splitDataUrl(img) {
  const s = String(img || '');
  const m = /^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/.exec(s);
  if (m) return { mimeType: m[1], base64: m[2] };
  return { mimeType: 'image/jpeg', base64: s };
}

export async function invokeProviderAdapter({ entry, prompt, images, timeoutMs, fetchImpl = fetch, signal }) {
  const controller = new AbortController();
  const extraImages = Math.max(0, (images?.length || 1) - 1);
  // D7 fix: Gemini thinking models receive explicit extra headroom before aborting
  const resolvedTimeout = timeoutMs || (entry.provider === 'gemini'
    ? entry.caps.defaultTimeoutMs + extraImages * 6_000
    : entry.caps.defaultTimeoutMs + extraImages * 4_000);

  const timer = setTimeout(() => controller.abort(new Error(`Timeout after ${resolvedTimeout}ms`)), resolvedTimeout);
  const onParentAbort = () => controller.abort(signal?.reason || new Error('Aborted'));
  if (signal) signal.addEventListener('abort', onParentAbort, { once: true });

  try {
    if (entry.provider === 'gemini') {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(entry.model)}:generateContent?key=${encodeURIComponent(entry.key)}`;
      const parts = [{ text: prompt }, ...images.map((img) => {
        const { mimeType, base64 } = splitDataUrl(img);
        return { inlineData: { mimeType, data: base64 } };
      })];
      const res = await fetchImpl(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts }],
          generationConfig: { responseMimeType: 'application/json', temperature: 0.1 },
        }),
        signal: controller.signal,
      });
      if (!res.ok) {
        const err = new Error(`HTTP ${res.status}`);
        err.status = res.status;
        throw err;
      }
      const payload = await res.json();
      const text = payload?.candidates?.[0]?.content?.parts?.[0]?.text || '';
      return { rawText: text, json: extractJsonFromProviderResponse(text) };
    }

    if (entry.provider === 'cloudflare') {
      const url = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(entry.accountId)}/ai/run/${entry.model}`;
      const { base64 } = splitDataUrl(images[0]);
      const res = await fetchImpl(url, {
        method: 'POST',
        headers: { authorization: `Bearer ${entry.key}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          messages: [{ role: 'user', content: prompt }],
          image: [...Buffer.from(base64, 'base64')],
        }),
        signal: controller.signal,
      });
      if (!res.ok) {
        const err = new Error(`HTTP ${res.status}`);
        err.status = res.status;
        throw err;
      }
      const payload = await res.json();
      const text = payload?.result?.response || '';
      return { rawText: text, json: extractJsonFromProviderResponse(text) };
    }

    const endpoint = OPENAI_ENDPOINTS[entry.provider];
    const content = [
      { type: 'text', text: prompt },
      ...images.map((img) => ({ type: 'image_url', image_url: { url: img } })),
    ];
    const res = await fetchImpl(endpoint.url, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${entry.key}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: entry.model,
        temperature: 0.1,
        messages: [{ role: 'user', content }],
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      const err = new Error(`HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    const payload = await res.json();
    const text = payload?.choices?.[0]?.message?.content || '';
    return { rawText: text, json: extractJsonFromProviderResponse(text) };
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onParentAbort);
  }
}
