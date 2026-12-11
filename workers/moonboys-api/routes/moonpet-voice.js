import { readBoundedJson } from '../shared/read-bounded-json.mjs';

const TRANSCRIBE_PATH = '/telegram-pets/app/transcribe';
const SPEAK_PATH = '/telegram-pets/app/speak';
const TRANSCRIBE_MODEL = '@cf/openai/whisper-large-v3-turbo';
const SPEAK_MODEL = '@cf/deepgram/aura-2-en';
const MAX_TEXT_LENGTH = 420;
const MAX_PCM_BYTES = 12 * 16_000 * 2;
const WAV_HEADER_BYTES = 44;
const MAX_BASE64_LENGTH = Math.ceil((WAV_HEADER_BYTES + MAX_PCM_BYTES) / 3) * 4;
const MAX_SPEECH_BYTES = 640 * 1024;
const PROVIDER_TIMEOUT_MS = 10_000;

export function isMoonpetVoicePath(path) {
  return path === TRANSCRIBE_PATH || path === SPEAK_PATH;
}

function validatedAudio(body) {
  const audio = body?.audio_base64;
  if (body?.mime_type !== 'audio/wav' ||
      typeof audio !== 'string' || audio.length > MAX_BASE64_LENGTH ||
      audio.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(audio)) return null;

  const bytes = Uint8Array.from(atob(audio), char => char.charCodeAt(0));
  if (bytes.byteLength <= WAV_HEADER_BYTES || bytes.byteLength > WAV_HEADER_BYTES + MAX_PCM_BYTES) return null;
  const header = new DataView(bytes.buffer);
  const tag = (offset) => String.fromCharCode(...bytes.subarray(offset, offset + 4));
  const dataBytes = header.getUint32(40, true);
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE' || tag(12) !== 'fmt ' || tag(36) !== 'data' ||
      header.getUint32(4, true) !== bytes.byteLength - 8 || header.getUint32(16, true) !== 16 ||
      header.getUint16(20, true) !== 1 || header.getUint16(22, true) !== 1 ||
      header.getUint32(24, true) !== 16_000 || header.getUint32(28, true) !== 32_000 ||
      header.getUint16(32, true) !== 2 || header.getUint16(34, true) !== 16 ||
      dataBytes % 2 !== 0 || dataBytes !== bytes.byteLength - WAV_HEADER_BYTES) return null;
  return audio;
}

function validatedText(body) {
  const raw = body?.text;
  if (typeof raw !== 'string' || raw.length > MAX_TEXT_LENGTH) return null;
  return raw.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim() || null;
}

async function readAudioOutput(stream, signal) {
  if (typeof stream?.getReader !== 'function') throw new Error('invalid voice stream');
  const reader = stream.getReader();
  const cancel = () => { reader.cancel().catch(() => {}); };
  signal.addEventListener('abort', cancel, { once: true });
  const chunks = [];
  let size = 0;
  try {
    if (signal.aborted) throw new Error('voice output cancelled');
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (!(value instanceof Uint8Array)) throw new Error('invalid voice chunk');
      size += value.byteLength;
      if (size > MAX_SPEECH_BYTES) throw new Error('voice output too large');
      chunks.push(value);
    }
    if (!size) throw new Error('empty voice output');
    return { chunks, size };
  } finally {
    signal.removeEventListener('abort', cancel);
    cancel();
  }
}

function encodeAudioOutput(chunks) {
  const encoded = [];
  for (const chunk of chunks) {
    for (let offset = 0; offset < chunk.byteLength; offset += 8192) {
      encoded.push(String.fromCharCode(...chunk.subarray(offset, offset + 8192)));
    }
  }
  return btoa(encoded.join(''));
}

async function withVoiceDeadline(run) {
  const controller = new AbortController();
  let timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error('voice provider timed out'));
      controller.abort();
    }, PROVIDER_TIMEOUT_MS);
  });
  try {
    return await Promise.race([deadline, run(controller.signal)]);
  } finally {
    clearTimeout(timer);
  }
}

export async function handleMoonpetVoice(request, env, path, cors, options) {
  const headers = { ...cors, 'Cache-Control': 'no-store' };
  const respond = (payload, status = 200, extra = {}) =>
    Response.json(payload, { status, headers: { ...headers, ...extra } });
  const unavailable = () => respond({ error: 'voice_unavailable' }, 503);
  if (request.headers.has('Origin') && !cors['Access-Control-Allow-Origin']) {
    return respond({ error: 'origin_not_allowed' }, 403);
  }
  if (request.method !== 'POST') return respond({ error: 'method_not_allowed' }, 405, { Allow: 'POST, OPTIONS' });
  if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return respond({ error: 'invalid_content_type' }, 415);
  }
  const limited = options.limitIp(request, headers);
  if (limited) return limited;

  const transcribing = path === TRANSCRIBE_PATH;
  const body = await readBoundedJson(request, transcribing ? MAX_BASE64_LENGTH + 16_384 : 16_384);
  if (body === null) return respond({ error: 'invalid_voice_request' }, 400);

  try {
    const verified = await options.authenticate(body, env);
    if (!verified.ok) return respond({ error: verified.error || 'mini app auth required' }, verified.status || 401);
    if (body.telegram_id != null && String(body.telegram_id) !== verified.telegramId) {
      return respond({ error: 'telegram_id_mismatch' }, 403);
    }
    const membership = await options.requireMembership(request, env, verified.telegramId);
    if (!membership.ok) return respond({ error: membership.error }, membership.status || 403);
    const input = transcribing ? validatedAudio(body) : validatedText(body);
    if (input === null) return respond({ error: transcribing ? 'invalid_voice_audio' : 'invalid_voice_text' }, 400);

    const ai = env.SWARMSY_SEARCH_AI;
    if (!ai?.run || !env.MOONPET_VOICE_USER_LIMIT?.limit || !env.MOONPET_VOICE_SITE_LIMIT?.limit) return unavailable();
    if (!(await env.MOONPET_VOICE_USER_LIMIT.limit({ key: verified.telegramId }))?.success ||
        !(await env.MOONPET_VOICE_SITE_LIMIT.limit({ key: 'moonpet-voice' }))?.success) {
      return respond({ error: 'rate_limited' }, 429, { 'Retry-After': '60' });
    }

    if (transcribing) {
      const result = await withVoiceDeadline(() => ai.run(TRANSCRIBE_MODEL, {
        audio: input, task: 'transcribe', vad_filter: true, condition_on_previous_text: false,
      }));
      if (typeof result?.text !== 'string') return unavailable();
      const text = result.text.trim();
      if (!text) return respond({ error: 'voice_no_speech' }, 422);
      // Reject an overlong answer instead of executing a truncated transcript.
      if (text.length > MAX_TEXT_LENGTH) return respond({ error: 'voice_transcript_too_long' }, 422);
      return respond({ ok: true, text });
    }
    const pcm = options.speechEncoding === 'linear16';
    const settings = pcm ? { encoding: 'linear16', sample_rate: 16_000, container: 'none' } : { encoding: 'mp3' };
    const { chunks, size } = await withVoiceDeadline(async (signal) => readAudioOutput(
      await ai.run(SPEAK_MODEL, { text: input, ...settings }), signal,
    ));
    if (pcm) {
      if (size % 2 !== 0) return unavailable();
      return new Response(new Blob(chunks), {
        headers: { ...headers, 'Content-Type': 'application/octet-stream',
          'Content-Length': String(size), 'X-Moonpet-Sample-Rate': '16000' },
      });
    }
    return respond({ ok: true, audio_base64: encodeAudioOutput(chunks) });
  } catch {
    // Provider exception messages can contain private input.
    return unavailable();
  }
}
