import assert from 'node:assert/strict';
import { test } from 'node:test';
import { API, ID, SITE, fixture, loggedIn } from './lib/telegram-website-auth-fixtures.mjs';
import worker from '../workers/moonboys-api/worker.js';

const TRANSCRIBE = '/telegram-pets/app/transcribe';
const SPEAK = '/telegram-pets/app/speak';

function wav(sampleCount = 16_000, sampleRate = 16_000) {
  const dataBytes = sampleCount * 2;
  const buffer = Buffer.alloc(44 + dataBytes);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(buffer.length - 8, 4);
  buffer.write('WAVEfmt ', 8);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataBytes, 40);
  return buffer.toString('base64');
}

const audioInput = { mime_type: 'audio/wav', audio_base64: wav() };
const previewAudio = new Uint8Array([0xff, 0xfb, 0x90, 0x64]);

function mockAudioStream(audio) {
  return new ReadableStream({
    start(controller) {
      controller.enqueue(audio.subarray(0, 2));
      controller.enqueue(audio.subarray(2));
      controller.close();
    },
  });
}

async function setup(t) {
  const { env, sqlite } = fixture();
  t.after(() => sqlite.close());
  const { data } = await loggedIn(env);
  const calls = [];
  const limiterKeys = { user: [], site: [] };
  Object.assign(env, {
    CORS_ALLOWED_ORIGINS: SITE,
    SWARMSY_SEARCH_AI: {
      async run(model, input) {
        calls.push({ model, input });
        return model === '@cf/openai/whisper-large-v3-turbo'
          ? { text: '  Do recommended daily care.  ' }
          : mockAudioStream(previewAudio);
      },
    },
    MOONPET_VOICE_USER_LIMIT: {
      async limit({ key }) { limiterKeys.user.push(key); return { success: true }; },
    },
    MOONPET_VOICE_SITE_LIMIT: {
      async limit({ key }) { limiterKeys.site.push(key); return { success: true }; },
    },
  });
  return {
    env, sqlite, calls, limiterKeys, auth: data.telegram_auth,
    request(path, input, settings = {}) {
      const payload = { telegram_auth: data.telegram_auth, ...input };
      return worker.fetch(new Request(API + path, {
        method: 'POST',
        headers: { Origin: SITE, 'Content-Type': 'application/json', ...settings.headers },
        body: JSON.stringify(payload),
      }), env);
    },
  };
}

test('Moonpet voice uses the real website session, streams a spoken reply, and never changes the pet save', async t => {
  const s = await setup(t);
  const snapshot = () => ['telegram_pet_profiles', 'telegram_pet_instances', 'telegram_pet_events'].map(table =>
    s.sqlite.prepare('SELECT * FROM ' + table).all());
  const before = snapshot();

  const transcript = await s.request(TRANSCRIBE, audioInput);
  assert.equal(transcript.status, 200);
  assert.equal(transcript.headers.get('cache-control'), 'no-store');
  assert.equal(transcript.headers.get('access-control-allow-origin'), SITE);
  assert.deepEqual(await transcript.json(), { ok: true, text: 'Do recommended daily care.' });

  const reply = await s.request(SPEAK, { text: '  Daily care is ready.  ' });
  assert.equal(reply.status, 200);
  assert.equal(reply.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await reply.json(), { ok: true, audio_base64: Buffer.from(previewAudio).toString('base64') });
  assert.deepEqual(s.calls, [
    {
      model: '@cf/openai/whisper-large-v3-turbo',
      input: { audio: audioInput.audio_base64, task: 'transcribe', vad_filter: true, condition_on_previous_text: false },
    },
    { model: '@cf/deepgram/aura-2-en', input: { text: 'Daily care is ready.', encoding: 'mp3' } },
  ]);
  assert.deepEqual(s.limiterKeys, { user: [ID, ID], site: ['moonpet-voice', 'moonpet-voice'] });
  assert.deepEqual(snapshot(), before);
});

test('Moonpet voice refuses anonymous, revoked, mismatched and other-origin requests before inference', async t => {
  const s = await setup(t);
  assert.equal((await s.request(TRANSCRIBE, { ...audioInput, telegram_auth: undefined })).status, 401);
  assert.equal((await s.request(SPEAK, { text: 'Care', telegram_id: '700' })).status, 403);
  assert.equal((await s.request(SPEAK, { text: 'Care' }, { headers: { Origin: 'https://other.test' } })).status, 403);
  s.sqlite.prepare('UPDATE telegram_website_sessions SET revoked_at = ?').run(Math.floor(Date.now() / 1000));
  assert.equal((await s.request(SPEAK, { text: 'Care' })).status, 401);
  assert.equal(s.calls.length, 0);
  assert.deepEqual(s.limiterKeys, { user: [], site: [] });
});

test('Moonpet voice checks membership and respects the existing Moonpet pause', async t => {
  const s = await setup(t);
  s.env.MOONPET_PAUSED = 'true';
  assert.equal((await s.request(TRANSCRIBE, audioInput)).status, 503);
  delete s.env.MOONPET_PAUSED;
  s.env.TELEGRAM_GROUP_CHAT_ID = '-1001234567890';
  t.mock.method(globalThis, 'fetch', async (_url, request) => {
    assert.equal(JSON.parse(request.body).user_id, Number(ID));
    return Response.json({ ok: true, result: { status: 'left' } });
  });
  assert.equal((await s.request(TRANSCRIBE, audioInput)).status, 403);
  assert.equal(s.calls.length, 0);
});

test('Moonpet voice rejects non-PCM, out-of-duration, oversized and invalid input', async t => {
  const s = await setup(t);
  const forgedWav = Buffer.from(audioInput.audio_base64, 'base64');
  forgedWav.writeUInt32LE(10_000_000, 40);
  const rejected = [
    { ...audioInput, mime_type: 'audio/webm' },
    { ...audioInput, audio_base64: 'AA!=' },
    { ...audioInput, audio_base64: forgedWav.toString('base64') },
    { ...audioInput, audio_base64: wav(160, 8_000) },
    { ...audioInput, audio_base64: wav(12 * 16_000 + 1) },
    { ...audioInput, padding: 'x'.repeat(540_000) },
  ];
  for (const input of rejected) {
    assert.equal((await s.request(TRANSCRIBE, input)).status, 400);
  }
  assert.equal((await s.request(SPEAK, { text: 'x'.repeat(421) })).status, 400);
  assert.equal((await s.request(SPEAK, { text: ' ' })).status, 400);
  assert.equal((await s.request(SPEAK, { text: 'Care' }, { headers: { 'Content-Type': 'text/plain' } })).status, 415);
  assert.equal(s.calls.length, 0);
  assert.equal((await s.request(TRANSCRIBE, { ...audioInput, audio_base64: wav(12 * 16_000) })).status, 200);
});

test('Moonpet voice fails closed without native quotas and shares the quota across speech operations', async t => {
  const s = await setup(t);
  const saved = s.env.MOONPET_VOICE_SITE_LIMIT;
  delete s.env.MOONPET_VOICE_SITE_LIMIT;
  assert.equal((await s.request(TRANSCRIBE, audioInput)).status, 503);
  s.env.MOONPET_VOICE_SITE_LIMIT = saved;
  s.env.MOONPET_VOICE_USER_LIMIT.limit = async ({ key }) => {
    s.limiterKeys.user.push(key);
    return { success: s.limiterKeys.user.length < 2 };
  };
  assert.equal((await s.request(TRANSCRIBE, audioInput)).status, 200);
  const exceeded = await s.request(SPEAK, { text: 'Care' });
  assert.equal(exceeded.status, 429);
  assert.equal(exceeded.headers.get('retry-after'), '60');
  assert.deepEqual(s.limiterKeys.user, [ID, ID]);
  assert.equal(s.calls.length, 1);
});

test('Moonpet voice rejects overlong inference, caps streamed output, and masks provider failure', async t => {
  const s = await setup(t);
  const stub = (output) => { s.env.SWARMSY_SEARCH_AI.run = async () => output; };
  stub({ text: 'x'.repeat(421) });
  assert.deepEqual(await (await s.request(TRANSCRIBE, audioInput)).json(), { error: 'voice_transcript_too_long' });
  stub({ text: ' ' });
  assert.deepEqual(await (await s.request(TRANSCRIBE, audioInput)).json(), { error: 'voice_no_speech' });
  let cancelled = false;
  stub(new ReadableStream({
    start(controller) { controller.enqueue(new Uint8Array(640 * 1024 + 1)); },
    cancel() { cancelled = true; },
  }));
  assert.equal((await s.request(SPEAK, { text: 'Care' })).status, 503);
  assert.equal(cancelled, true);
  s.env.SWARMSY_SEARCH_AI.run = async () => { throw new Error('private audio and text'); };
  const failed = await s.request(SPEAK, { text: 'Care' });
  assert.equal(failed.status, 503);
  assert.deepEqual(await failed.json(), { error: 'voice_unavailable' });
});
