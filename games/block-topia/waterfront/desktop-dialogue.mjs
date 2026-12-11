// Use the player's own Ollama installation. This address is never taken from
// the game API, a URL parameter or a user preference.
const OLLAMA = 'http://127.0.0.1:11434';
const MAX_REPLY = 400;

function isLocalModel(model) {
  return /^[a-z0-9][a-z0-9._:/-]{0,127}$/i.test(model) &&
    !/(?:-|:)cloud(?:$|[-:])/i.test(model);
}

async function desktopJson(path, { body, signal, timeout, fetchImpl }) {
  const deadline = AbortSignal.timeout(timeout);
  const response = await fetchImpl(OLLAMA + path, {
    cache: 'no-store', credentials: 'omit', redirect: 'error',
    signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
    ...(body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
  if (!response.ok) throw new Error('Ollama is unavailable.');
  return response.json();
}

export async function listDesktopModels({ signal, fetchImpl = fetch } = {}) {
  const result = await desktopJson('/api/tags', { signal, timeout: 4000, fetchImpl });
  if (!Array.isArray(result?.models)) throw new Error('Ollama returned an invalid model list.');
  return [...new Set(result.models.flatMap(item =>
    typeof item?.name === 'string' && isLocalModel(item.name) && !item.remote_model && !item.remote_host &&
      Number.isFinite(item.size) && item.size > 0 ? [item.name] : [],
  ))].sort();
}

export async function resolveDesktopDialogue(answer, { model, signal, fetchImpl = fetch } = {}) {
  const messages = answer?.desktop_dialogue;
  if (!answer?.ok || !answer.waterfront_life || !Array.isArray(messages) || messages.length !== 2 ||
      typeof model !== 'string' || !isLocalModel(model) || signal?.aborted ||
      !messages.every((message, index) => message?.role === (index ? 'user' : 'system') &&
        typeof message.content === 'string' && message.content.length > 0 && message.content.length <= 6000)) return answer;
  try {
    const data = await desktopJson('/api/chat', { signal, timeout: 16_000, fetchImpl, body: {
      model, messages, stream: false, think: false, keep_alive: '5m',
      format: { type: 'object', additionalProperties: false, required: ['reply'], properties: {
        reply: { type: 'string', minLength: 1, maxLength: MAX_REPLY },
      } },
      options: { num_ctx: 2048, num_predict: 128, temperature: 0.2 },
    } });
    const content = data?.message?.content;
    if (signal?.aborted || data?.done !== true || typeof content !== 'string' || content.length > 2048) return answer;
    const text = JSON.parse(content)?.reply;
    if (typeof text !== 'string' || !text.trim() || text.length > MAX_REPLY || /https?:\/\/|www\./i.test(text)) return answer;
    return { ...answer, reply: text.trim(), desktop_generated: true };
  } catch {
    // The signed Worker response already carries the saved journal answer.
    return answer;
  }
}
