const SAMPLE_RATE = 16_000;
const RECORDING_MS = 8_000;
const MAX_AUDIO_BYTES = 512 * 1024;
const AUDIO_FORMATS = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4'];

const INTENTS = [
  ['follow', /^(?:follow(?: me)?|come with me|come along)$/i],
  ['stay', /^(?:stay(?: here)?|wait(?: here)?|hold position)$/i],
  ['talk', /^(?:talk(?: to (?:them|(?:the |this )?npc|(?:our |your )?neighbou?r))?|say (?:hello|hi)|greet(?: them)?)$/i],
  ['task', /^(?:task|help(?: them)?|do (?:a |the )?task|find (?:a |the )?task|(?:find|do) (?:a |the )?favou?r)$/i],
  ['job', /^(?:(?:do|find|start) (?:a |the )?job|job)$/i],
  ['play', /^(?:play(?: with them)?|let'?s play|ask (?:them )?to play)$/i],
  ['spar', /^(?:spar(?: with them)?|let'?s spar|ask (?:them )?to spar|challenge (?:them|the npc) to spar)$/i],
];

export function companionIntent(input) {
  const text = typeof input === 'string' ? input.trim().replace(/\s+/g, ' ').slice(0, 420) : '';
  const phrase = text.replace(/[’‘]/g, "'").replace(/[.!?]+$/, '').replace(/^please\s+/i, '').replace(/,?\s+please$/i, '');
  return { action: INTENTS.find(([, pattern]) => pattern.test(phrase))?.[0] ?? null, text };
}

export function encodeCompanionWav(samples) {
  const wav = new Uint8Array(44 + samples.length * 2);
  const view = new DataView(wav.buffer);
  for (const [offset, tag] of [[0, 'RIFF'], [8, 'WAVE'], [12, 'fmt '], [36, 'data']]) {
    for (let i = 0; i < tag.length; i++) wav[offset + i] = tag.charCodeAt(i);
  }
  view.setUint32(4, wav.length - 8, true);
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, SAMPLE_RATE, true);
  view.setUint32(28, SAMPLE_RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const sample = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, sample * (sample < 0 ? 32768 : 32767), true);
  }
  return wav;
}

async function toWav(chunks, mimeType) {
  const Audio = window.AudioContext || window.webkitAudioContext;
  const audio = new Audio();
  let decoded;
  try {
    decoded = await audio.decodeAudioData(await new Blob(chunks, { type: mimeType }).arrayBuffer());
  } finally {
    await audio.close().catch(() => {});
  }
  const frames = Math.min(RECORDING_MS * SAMPLE_RATE / 1000, Math.floor(decoded.duration * SAMPLE_RATE));
  if (!frames) throw new Error('No speech was recorded.');
  const offline = new OfflineAudioContext(1, frames, SAMPLE_RATE);
  const source = offline.createBufferSource();
  source.buffer = decoded;
  source.connect(offline.destination);
  source.start();
  const wave = encodeCompanionWav((await offline.startRendering()).getChannelData(0));
  let bytes = '';
  for (let offset = 0; offset < wave.length; offset += 8190) bytes += String.fromCharCode(...wave.subarray(offset, offset + 8190));
  return btoa(bytes);
}

export function createCompanionVoice(post, activeSession) {
  let capture;
  let speech;

  function stopListening() {
    if (!capture) return;
    if (!capture.recorder) capture.controller.abort();
    else if (capture.recorder.state === 'recording') capture.recorder.stop();
  }

  function cancelListening() {
    if (!capture) return;
    capture.controller.abort();
    stopListening();
    capture.stream?.getTracks().forEach(track => track.stop());
  }

  async function listen({ onStatus = () => {}, signal } = {}) {
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder || !window.OfflineAudioContext ||
        !(window.AudioContext || window.webkitAudioContext)) throw new Error('Microphone capture is unavailable. You can type an action.');
    if (capture) throw new Error('Already listening.');
    const turn = activeSession();
    const pending = { controller: new AbortController() };
    const abort = pending.controller.signal;
    capture = pending;
    const cancel = () => pending.controller.abort();
    signal?.addEventListener('abort', cancel, { once: true });
    if (signal?.aborted) cancel();
    let timer;
    try {
      if (abort.aborted) return '';
      onStatus('Allow microphone access to talk.');
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      pending.stream = stream;
      if (abort.aborted) return '';
      const mimeType = AUDIO_FORMATS.find(format => MediaRecorder.isTypeSupported(format));
      const recorder = new MediaRecorder(stream, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: 48000 });
      pending.recorder = recorder;
      const chunks = await new Promise((resolve, reject) => {
        let size = 0;
        const parts = [];
        const finished = () => { if (recorder.state === 'recording') recorder.stop(); };
        const cancelled = () => { finished(); resolve([]); };
        abort.addEventListener('abort', cancelled, { once: true });
        recorder.ondataavailable = ({ data }) => {
          if (data.size && !abort.aborted) {
            size += data.size;
            if (size > MAX_AUDIO_BYTES) { finished(); reject(new Error('Try a shorter voice request.')); }
            else parts.push(data);
          }
        };
        recorder.onerror = () => reject(new Error('The microphone stopped.'));
        recorder.onstop = () => {
          abort.removeEventListener('abort', cancelled);
          resolve(parts);
        };
        recorder.start(200);
        onStatus('Listening. Click Finish talking when done.');
        timer = window.setTimeout(finished, RECORDING_MS);
      });
      if (abort.aborted) return '';
      if (!chunks.length) throw new Error('No speech was recorded.');
      stream.getTracks().forEach(track => track.stop());
      onStatus('Reading your request…');
      const audio = await toWav(chunks, recorder.mimeType);
      if (abort.aborted) return '';
      const { text } = await post('transcribe', { audio_base64: audio, mime_type: 'audio/wav' }, turn, abort);
      return typeof text === 'string' ? text.trim().slice(0, 420) : '';
    } catch (error) {
      if (abort.aborted) return '';
      throw error;
    } finally {
      window.clearTimeout(timer);
      signal?.removeEventListener('abort', cancel);
      pending.stream?.getTracks().forEach(track => track.stop());
      if (capture === pending) capture = null;
    }
  }

  function stopSpeaking() {
    if (!speech) return;
    const old = speech;
    speech = null;
    old.controller.abort();
    if (old.local) window.speechSynthesis?.cancel();
    if (old.audio) {
      old.audio.pause();
      old.audio.removeAttribute('src');
      old.audio.load();
    }
    if (old.url) URL.revokeObjectURL(old.url);
  }

  async function speak(input) {
    const text = String(input ?? '').trim().slice(0, 420);
    if (!text) return;
    stopSpeaking();
    const turn = activeSession();
    const pending = { controller: new AbortController() };
    speech = pending;
    const finish = () => { if (speech === pending) stopSpeaking(); };
    const synth = window.speechSynthesis;
    const voice = synth?.getVoices().find(entry => entry.lang.toLowerCase().startsWith('en'));
    if (voice && window.SpeechSynthesisUtterance) {
      const utterance = new SpeechSynthesisUtterance(text);
      pending.local = true;
      utterance.voice = voice;
      utterance.onend = utterance.onerror = finish;
      synth.speak(utterance);
      return;
    }
    try {
      const response = await post('speak', { text }, turn, pending.controller.signal);
      if (speech !== pending) return;
      if (!response.audio_base64 || response.audio_base64.length > 900_000) throw new Error('Spoken reply unavailable.');
      const bytes = Uint8Array.from(atob(response.audio_base64), character => character.charCodeAt(0));
      pending.url = URL.createObjectURL(new Blob([bytes], { type: 'audio/mpeg' }));
      pending.audio = new Audio(pending.url);
      pending.audio.onended = pending.audio.onerror = finish;
      await pending.audio.play();
    } catch (error) {
      const aborted = pending.controller.signal.aborted;
      finish();
      if (!aborted) throw error;
    }
  }

  return { listen, stopListening, cancelListening, speak, stopSpeaking };
}
