const MODEL = '@cf/meta/llama-3.1-8b-instruct';
const DEADLINE_MS = 8_000;

export async function runSparkyBackup(env, messages, maxTokens = 350) {
  if (!env.SWARMSY_SEARCH_AI?.run) return null;
  let timeout;
  try {
    const result = await Promise.race([
      env.SWARMSY_SEARCH_AI.run(MODEL, { messages, max_tokens: maxTokens, temperature: 0.2 }),
      new Promise(resolve => { timeout = setTimeout(resolve, DEADLINE_MS, null); }),
    ]);
    return typeof result?.response === 'string' ? result.response.trim() || null : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}
