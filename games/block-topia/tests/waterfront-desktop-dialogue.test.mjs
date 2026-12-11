import assert from 'node:assert/strict';
import { test } from 'node:test';
import { listDesktopModels, resolveDesktopDialogue } from '../waterfront/desktop-dialogue.mjs';

const answer = {
  ok: true, waterfront_life: true, reply: 'Current shift: Repair bench.',
  sources: [{ title: 'Nobby', path: '/wiki/nobby.html' }],
  desktop_dialogue: [
    { role: 'system', content: 'Answer as Nobby using the public World Journal.' },
    { role: 'user', content: '{"question":"What are you working on today?"}' },
  ],
};

test('desktop discovery returns only installed models from the player’s loopback address', async () => {
  const models = await listDesktopModels({ fetchImpl: async (url, options) => {
    assert.equal(url, 'http://127.0.0.1:11434/api/tags');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.redirect, 'error');
    return Response.json({ models: [
      { name: 'qwen3:4b', size: 1 },
      { name: 'qwen3:4b', size: 1 },
      { name: 'qwen3:cloud', size: 1 },
      { name: 'custom:latest', size: 1, remote_host: 'cloud' },
      { name: 'not-installed:latest', size: 0 },
    ] });
  } });
  assert.deepEqual(models, ['qwen3:4b']);
});

test('uses the player’s local model and keeps the official reply sources', async () => {
  const result = await resolveDesktopDialogue(answer, { model: 'qwen3:4b', fetchImpl: async (url, options) => {
    assert.equal(url, 'http://127.0.0.1:11434/api/chat');
    assert.equal(options.credentials, 'omit');
    const body = JSON.parse(options.body);
    assert.deepEqual(body.messages, answer.desktop_dialogue);
    assert.equal(body.model, 'qwen3:4b');
    assert.equal(body.options.num_predict, 128);
    assert.equal(body.telegram_auth, undefined);
    return Response.json({ done: true, message: { content: '{"reply":"I’m fixing the repair bench."}' } });
  } });
  assert.equal(result.desktop_generated, true);
  assert.equal(result.reply, 'I’m fixing the repair bench.');
  assert.deepEqual(result.sources, answer.sources);
});

test('timeouts, invalid output and failed calls retain the recorded answer', async () => {
  const responses = [
    () => { throw new DOMException('Timed out', 'TimeoutError'); },
    () => new Response(null, { status: 503 }),
    () => Response.json({ done: false, message: { content: '{"reply":"unfinished"}' } }),
    () => Response.json({ done: true, message: { content: 'not JSON' } }),
    () => Response.json({ done: true, message: { content: '{"reply":"See https://example.test"}' } }),
  ];
  for (const fetchImpl of responses) {
    assert.equal(await resolveDesktopDialogue(answer, { model: 'qwen3:4b', fetchImpl }), answer);
  }
});

test('normal replies and cancelled or malformed local requests skip Ollama', async () => {
  const abort = new AbortController();
  abort.abort();
  let calls = 0;
  const fetchImpl = () => { calls++; };
  const normal = { ...answer, desktop_dialogue: undefined };
  assert.equal(await resolveDesktopDialogue(normal, { model: 'qwen3:4b', fetchImpl }), normal);
  assert.equal(await resolveDesktopDialogue(answer, { model: 'qwen3:cloud', fetchImpl }), answer);
  assert.equal(await resolveDesktopDialogue(answer, { model: 'qwen3:4b', signal: abort.signal, fetchImpl }), answer);
  assert.equal(calls, 0);
});
