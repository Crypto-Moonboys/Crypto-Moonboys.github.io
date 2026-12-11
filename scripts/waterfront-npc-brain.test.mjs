import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createBrainWorker, ensureOllamaModel, inferOllama, verifyReceipt } from './waterfront-npc-brain.mjs';
import { runBenchmark } from './waterfront-npc-benchmark.mjs';

const MODEL = 'qwen3:4b-instruct';
const messages = [{ role: 'system', content: 'Write an NPC reply' }, { role: 'user', content: 'What is today’s job?' }];
const endpoint = 'https://worker.test/blocktopia/waterfront/brain';
const config = { model: MODEL, url: new URL(endpoint), token: 'test-token', plan: true };
const mockJob = { id: 'job-id', lease: 'current-lease', kind: 'dialogue', messages };
const output = '{"reply":"I’m fixing the bench."}';

function ollamaAnswer(content) {
  return Response.json({ done: true, message: { content }, eval_count: 10, eval_duration: 500e6, load_duration: 100e6 });
}

test('the VPS brain serializes jobs, keeps Worker auth off loopback and completes its original lease', async () => {
  const enteredOllama = Promise.withResolvers();
  const finishedOllama = Promise.withResolvers();
  const requests = [];
  const tick = createBrainWorker(config, {
    fetchImpl: async (target, request) => {
      const url = String(target);
      const body = JSON.parse(request.body);
      requests.push([url, body]);
      assert.equal(request.redirect, 'error');
      if (url === endpoint) {
        assert.equal(request.headers.Authorization, 'Bearer test-token');
        return Response.json(body.op === 'next' ? { ok: true, job: mockJob } : { ok: true });
      }
      assert.equal(url, 'http://127.0.0.1:11434/api/chat');
      assert.equal(request.headers.Authorization, undefined);
      assert.equal(body.model, MODEL);
      assert.deepEqual(body.messages, messages);
      assert.equal(body.think, false);
      assert.equal(body.stream, false);
      assert.equal(body.options.num_predict, 128);
      assert.equal(body.options.num_ctx, 2_048);
      assert.deepEqual(body.format.required, ['reply']);
      enteredOllama.resolve();
      await finishedOllama.promise;
      return ollamaAnswer(output);
    },
  });

  const first = tick();
  await enteredOllama.promise;
  assert.equal(await tick(), false);
  finishedOllama.resolve();
  assert.equal(await first, true);
  assert.deepEqual(requests.filter(([url]) => url === endpoint).map(([, body]) => body), [
    { op: 'next', plan: true },
    { op: 'complete', id: mockJob.id, lease: mockJob.lease, output },
  ]);
});

test('invalid Ollama answers complete as a fallback and a cancelled poll performs no requests', async () => {
  const requests = [];
  const notice = [];
  const tick = createBrainWorker({ ...config, plan: false }, {
    logger: { warn: message => notice.push(message) },
    fetchImpl: async (target, request) => {
      if (String(target) !== endpoint) return ollamaAnswer('not valid JSON');
      const body = JSON.parse(request.body);
      requests.push(body);
      return Response.json(body.op === 'next' ? { ok: true, job: mockJob } : { ok: true });
    },
  });
  assert.equal(await tick(AbortSignal.abort()), false);
  assert.deepEqual(requests, []);
  assert.equal(await tick(), true);
  assert.equal(requests[0].plan, false);
  assert.equal(requests[1].output, null);
  assert.equal(notice.length, 1);
  assert.doesNotMatch(notice[0], /not valid JSON|test-token/);
});

test('inference preflight checks the installed model and reports Ollama timing units and plan limits', async () => {
  await ensureOllamaModel(MODEL, async url => {
    assert.equal(url, 'http://127.0.0.1:11434/api/tags');
    return Response.json({ models: [{ model: MODEL }] });
  });
  await assert.rejects(ensureOllamaModel(MODEL, async () => Response.json({ models: [] })), /ollama list/);
  const measured = await inferOllama({ kind: 'plan', messages }, {
    model: MODEL,
    fetchImpl: async (url, request) => {
      const body = JSON.parse(request.body);
      assert.deepEqual(body.format.required, ['choice']);
      assert.equal(body.options.num_predict, 64);
      return ollamaAnswer('{"choice":"continue"}');
    },
  });
  assert.equal(measured.value, 'continue');
  assert.equal(measured.loadMs, 100);
  assert.equal(measured.tokensPerSecond, 20);
  await assert.rejects(inferOllama({ kind: 'dialogue', messages }, {
    model: MODEL, fetchImpl: async () => ollamaAnswer('{"reply":""}'),
  }), /invalid structured answer/);
});

test('the model receipt requires a matching successful nine-plan plus three-player run', async t => {
  const scratch = await mkdtemp(path.join(tmpdir(), 'waterfront-brain-test-'));
  t.after(() => rm(scratch, { recursive: true, force: true }));
  const receipt = path.join(scratch, 'benchmark.json');
  const order = [];
  const results = await runBenchmark({ model: MODEL, host: 'bench-host', infer: async job => {
    order.push(job.kind);
    return { value: job.kind === 'plan' ? 'continue' : 'A valid reply.', ms: 50, loadMs: 10, tokensPerSecond: 12 };
  } });
  assert.deepEqual(order, [...Array(9).fill('plan'), ...Array(3).fill('dialogue')]);
  assert.equal(results.passed, true);
  assert.equal(results.summary.plans.p95Ms, 50);
  assert.equal(results.summary.dialogues.burstReplyP95Ms >= 0, true);
  await assert.rejects(verifyReceipt({ model: MODEL, receipt }, 'bench-host'), /on this VPS first/);
  await writeFile(receipt, JSON.stringify(results));
  await verifyReceipt({ model: MODEL, receipt }, 'bench-host');
  await assert.rejects(verifyReceipt({ model: MODEL, receipt }, 'other-host'), /does not match/);
  await assert.rejects(verifyReceipt({ model: 'other-model', receipt }, 'bench-host'), /does not match/);

  const rejected = await runBenchmark({ model: MODEL, host: 'bench-host', infer: async () => ({ value: 'anything' }) });
  assert.equal(rejected.passed, false);
  assert.equal(rejected.summary.plans.passed, 0);
  await writeFile(receipt, JSON.stringify(rejected));
  await assert.rejects(verifyReceipt({ model: MODEL, receipt }, 'bench-host'), /does not match/);
});
