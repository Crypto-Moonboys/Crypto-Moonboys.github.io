import { readFile } from 'node:fs/promises';
import { homedir, hostname } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';
import { setTimeout as sleep } from 'node:timers/promises';
import { readBoundedJson } from '../workers/moonboys-api/shared/read-bounded-json.mjs';

const API_PATH = '/blocktopia/waterfront/brain';
const OLLAMA = 'http://127.0.0.1:11434';
const IDLE_MS = 3_000;
const BUSY_MS = 100;
const BODY_LIMIT = 32 * 1024;
const KINDS = {
  plan: { tokens: 64, timeout: 25_000, field: 'choice', maxLength: 80 },
  dialogue: { tokens: 128, timeout: 16_000, field: 'reply', maxLength: 400 },
};
const OPTIONS = { num_ctx: 2_048, temperature: 0.2 };
export const BENCHMARK_PROFILE = JSON.stringify({
  version: 1, options: OPTIONS, kinds: KINDS, think: false, keepAlive: '5m',
});
export const BENCHMARK_LOAD = Object.freeze({ plans: 9, dialogues: 3 });

export function benchmarkConfig(env = process.env) {
  const model = env.WATERFRONT_OLLAMA_MODEL?.trim() || 'qwen3:4b-instruct';
  if (!/^[a-z0-9][a-z0-9._:/-]{0,127}$/i.test(model)) throw new Error('WATERFRONT_OLLAMA_MODEL is invalid.');
  const receipt = env.WATERFRONT_BRAIN_BENCHMARK || join(homedir(), '.cache', 'moonboys', 'waterfront-npc-benchmark.json');
  return { model, receipt };
}

function daemonConfig(env) {
  const token = env.WATERFRONT_BRAIN_TOKEN?.trim();
  if (!/^[A-Za-z0-9_-]{32,128}$/.test(token ?? '')) throw new Error('Set WATERFRONT_BRAIN_TOKEN to the Worker brain token.');
  const url = new URL(env.WATERFRONT_BRAIN_API_ORIGIN || 'https://api.cryptomoonboys.com');
  if (url.protocol !== 'https:' || url.href !== url.origin + '/') {
    throw new Error('WATERFRONT_BRAIN_API_ORIGIN must be a bare HTTPS origin.');
  }
  const plan = env.WATERFRONT_BRAIN_PLAN ?? '1';
  if (plan !== '0' && plan !== '1') throw new Error('WATERFRONT_BRAIN_PLAN must be 0 or 1.');
  return { ...benchmarkConfig(env), url: new URL(API_PATH, url), token, plan: plan === '1' };
}

export async function verifyReceipt({ model, receipt }, host = hostname()) {
  let proof;
  try {
    proof = JSON.parse(await readFile(receipt, 'utf8'));
  } catch {
    throw new Error('Run scripts/waterfront-npc-benchmark.mjs on this VPS first.');
  }
  if (proof?.passed !== true || proof.host !== host || proof.model !== model ||
      proof.profile !== BENCHMARK_PROFILE || proof.summary?.plans?.passed !== BENCHMARK_LOAD.plans ||
      proof.summary?.dialogues?.passed !== BENCHMARK_LOAD.dialogues) {
    throw new Error('Benchmark proof does not match this hostname, model and settings. Run the benchmark again.');
  }
}

async function requestJson(url, { body, token, signal, timeout, fetchImpl }) {
  const deadline = AbortSignal.timeout(timeout);
  const res = await fetchImpl(url, {
    redirect: 'error',
    signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
    ...(body && { method: 'POST', body: JSON.stringify(body), headers: {
      'Content-Type': 'application/json',
      ...(token && { Authorization: 'Bearer ' + token }),
    } }),
  });
  if (!res.ok) {
    await res.body?.cancel();
    throw new Error('Request returned HTTP ' + res.status + '.');
  }
  const data = await readBoundedJson(res, BODY_LIMIT);
  if (!data) throw new Error('Response was not valid bounded JSON.');
  return data;
}

export async function ensureOllamaModel(model, fetchImpl = fetch) {
  const data = await requestJson(OLLAMA + '/api/tags', { timeout: 4_000, fetchImpl });
  if (!Array.isArray(data.models) || !data.models.some(item => item?.name === model || item?.model === model)) {
    throw new Error('Model ' + model + ' was not found in local Ollama. Check ollama list and WATERFRONT_OLLAMA_MODEL.');
  }
}

export async function inferOllama({ kind, messages }, { model, signal, fetchImpl = fetch }) {
  if (!Object.hasOwn(KINDS, kind) || !Array.isArray(messages) || messages.length < 2 || messages.length > 12 ||
      !messages.every(message => ['system', 'user', 'assistant'].includes(message?.role) &&
        typeof message.content === 'string' && message.content.length <= 12_000)) {
    throw new Error('The inference job is malformed.');
  }
  const params = KINDS[kind];
  const started = performance.now();
  const data = await requestJson(OLLAMA + '/api/chat', {
    body: {
      model, messages, stream: false, think: false, keep_alive: '5m',
      format: { type: 'object', additionalProperties: false, required: [params.field], properties: {
        [params.field]: { type: 'string', minLength: 1, maxLength: params.maxLength },
      } },
      options: { ...OPTIONS, num_predict: params.tokens },
    },
    signal, timeout: params.timeout, fetchImpl,
  });
  const output = data.message?.content;
  if (data.done !== true || typeof output !== 'string' || output.length > 2_048) {
    throw new Error('Ollama did not return a complete bounded answer.');
  }
  let value;
  try {
    value = JSON.parse(output)?.[params.field];
  } catch {
    throw new Error('Ollama produced an invalid structured answer.');
  }
  if (typeof value !== 'string' || !value.trim() || value.length > params.maxLength) {
    throw new Error('Ollama produced an invalid structured answer.');
  }
  return {
    output, value, ms: performance.now() - started,
    loadMs: Number.isFinite(data.load_duration) ? data.load_duration / 1e6 : null,
    tokens: Number.isFinite(data.eval_count) ? data.eval_count : null,
    tokensPerSecond: data.eval_duration > 0 && Number.isFinite(data.eval_count)
      ? data.eval_count * 1e9 / data.eval_duration : null,
  };
}

export function createBrainWorker(config, { fetchImpl = fetch, logger = console } = {}) {
  let busy = false;
  const post = async (body, signal) => {
    const result = await requestJson(config.url, {
      body, token: config.token, signal, timeout: 7_000, fetchImpl,
    });
    if (result.ok !== true) throw new Error('Worker declined a brain request.');
    return result;
  };

  return async function tick(signal) {
    if (busy || signal?.aborted) return false;
    busy = true;
    try {
      const { job } = await post({ op: 'next', plan: config.plan }, signal);
      if (job === null) return false;
      if (typeof job?.id !== 'string' || !job.id || job.id.length > 128 ||
          typeof job.lease !== 'string' || !job.lease || job.lease.length > 128 ||
          !Object.hasOwn(KINDS, job.kind) || (job.kind === 'plan' && !config.plan)) {
        throw new Error('Worker returned an invalid brain job.');
      }
      let output = null;
      try {
        ({ output } = await inferOllama(job, { model: config.model, signal, fetchImpl }));
      } catch {
        if (!signal?.aborted) logger.warn('[waterfront-brain] Local inference failed. The Worker will use its fallback.');
      }
      if (!signal?.aborted) await post({ op: 'complete', id: job.id, lease: job.lease, output }, signal);
      return true;
    } finally {
      busy = false;
    }
  };
}

async function main() {
  const config = daemonConfig(process.env);
  await verifyReceipt(config);
  const stop = new AbortController();
  process.once('SIGTERM', () => stop.abort());
  process.once('SIGINT', () => stop.abort());
  const tick = createBrainWorker(config);
  let backoff = IDLE_MS;
  console.info('[waterfront-brain] Polling with ' + config.model + '. Planning ' + (config.plan ? 'enabled' : 'paused') + '.');
  while (!stop.signal.aborted) {
    let delay;
    try {
      delay = await tick(stop.signal) ? BUSY_MS : IDLE_MS;
      backoff = IDLE_MS;
    } catch {
      if (!stop.signal.aborted) console.warn('[waterfront-brain] Worker unavailable. Retrying after backoff.');
      backoff = Math.min(backoff * 2, 30_000);
      delay = backoff;
    }
    await sleep(delay, undefined, { signal: stop.signal }).catch(error => {
      if (!stop.signal.aborted) throw error;
    });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    console.error('[waterfront-brain] ' + error.message);
    process.exitCode = 1;
  });
}
