(function () {
  'use strict';

  const care = window.MoonpetPocketCare;
  const panel = document.getElementById('moonpet-pocket-voice');
  if (!care || !panel) return;
  const talk = document.getElementById('moonpet-pocket-talk');
  const form = document.getElementById('moonpet-pocket-command-form');
  const command = document.getElementById('moonpet-pocket-command');
  const status = document.getElementById('moonpet-pocket-voice-status');
  const approval = document.getElementById('moonpet-pocket-approval');
  const confirm = document.getElementById('moonpet-pocket-confirm');
  const cancel = document.getElementById('moonpet-pocket-cancel');

  const recordingMs = 12000;
  const sampleRate = 16000;
  const maxRecordingBytes = 512 * 1024;
  const Audio = window.AudioContext || window.webkitAudioContext;
  const hasMic = Boolean(navigator.mediaDevices?.getUserMedia && window.MediaRecorder && Audio && window.OfflineAudioContext);
  let phase = 'idle';
  let recording = null;
  let audio = null;
  let speaker = null;
  let planId = null;
  let captureGeneration = 0;
  let replyGeneration = 0;
  let expiry = 0;

  function syncControls() {
    const available = care.available();
    panel.hidden = !available;
    const idle = phase === 'idle';
    const listening = phase === 'listening';
    talk.hidden = !hasMic;
    talk.disabled = !available || !idle && !listening;
    talk.textContent = listening ? 'Finish talking' : 'Talk to pet';
    talk.setAttribute('aria-pressed', String(listening));
    command.disabled = !idle;
    form.querySelector('[type="submit"]').disabled = !idle;
    approval.hidden = !planId;
    confirm.disabled = !idle || !planId;
    cancel.disabled = !idle;
  }

  function clearApproval() {
    window.clearTimeout(expiry);
    planId = null;
    care.cancel();
  }

  function stopSpeech() {
    replyGeneration += 1;
    if (speaker) {
      speaker.stop();
      speaker = null;
    }
    window.speechSynthesis?.cancel();
  }

  function activateAudio() {
    if (!Audio) return;
    try {
      audio ||= new Audio();
      if (audio.state !== 'running') audio.resume().catch(() => {});
    } catch (_) {
      // The written response remains usable without an audio device.
    }
  }

  function bytesToBase64(bytes) {
    let encoded = '';
    for (let start = 0; start < bytes.length; start += 8190) {
      encoded += window.btoa(String.fromCharCode(...bytes.subarray(start, start + 8190)));
    }
    return encoded;
  }

  async function toWav(blob) {
    const decoded = await audio.decodeAudioData(await blob.arrayBuffer());
    const frames = Math.min(sampleRate * recordingMs / 1000, Math.floor(decoded.duration * sampleRate));
    if (!frames) throw new Error('No speech recording');
    const offline = new OfflineAudioContext(1, frames, sampleRate);
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.connect(offline.destination);
    source.start();
    const samples = (await offline.startRendering()).getChannelData(0);
    const wav = new ArrayBuffer(44 + samples.length * 2);
    const view = new DataView(wav);
    const writeTag = (offset, tag) => {
      for (let i = 0; i < tag.length; i += 1) view.setUint8(offset + i, tag.charCodeAt(i));
    };
    writeTag(0, 'RIFF');
    view.setUint32(4, wav.byteLength - 8, true);
    writeTag(8, 'WAVE');
    writeTag(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeTag(36, 'data');
    view.setUint32(40, samples.length * 2, true);
    for (let i = 0; i < samples.length; i += 1) {
      const sample = Math.min(1, Math.max(-1, samples[i]));
      view.setInt16(44 + i * 2, sample < 0 ? sample * 32768 : sample * 32767, true);
    }
    return bytesToBase64(new Uint8Array(wav));
  }

  async function speak(message) {
    const synth = window.speechSynthesis;
    const voice = synth?.getVoices().find((entry) => entry.lang.toLowerCase().startsWith('en'));
    const line = message.slice(0, 420);
    if (voice && window.SpeechSynthesisUtterance) {
      const utterance = new SpeechSynthesisUtterance(line);
      utterance.voice = voice;
      synth.speak(utterance);
      return;
    }
    if (!audio || document.hidden) return;
    const generation = replyGeneration;
    try {
      const base64 = await care.speak(line);
      if (generation !== replyGeneration || document.hidden || !care.available()) return;
      const bytes = Uint8Array.from(window.atob(base64), (value) => value.charCodeAt(0));
      const buffer = await audio.decodeAudioData(bytes.buffer);
      if (generation !== replyGeneration || document.hidden || !care.available()) return;
      const source = audio.createBufferSource();
      source.buffer = buffer;
      source.connect(audio.destination);
      source.onended = () => { if (speaker === source) speaker = null; };
      source.start();
      speaker = source;
    } catch (_) {
      // Keep the text and controls when speech synthesis cannot play.
    }
  }

  function reply(message) {
    stopSpeech();
    status.textContent = message;
    if (!document.hidden && care.available()) void speak(message);
  }

  async function reviewCommand(text) {
    const words = text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    if (!words) return reply('I didn’t catch that. Try again or type a request.');
    if (words === 'confirm care' || words === 'yes do it') {
      if (planId) await approve();
      else reply('Ask me to plan daily care first.');
      return;
    }
    clearApproval();
    const careRequest = /\b(daily care|care routine|daily chores|what do you need today)\b/.test(words)
      || /\b(recommended|daily|today s|todays)\b.*\b(tasks|chores|care)\b/.test(words);
    if (careRequest && !/\b(don t|do not|never|cancel)\b/.test(words)) {
      const plan = await care.plan();
      if (!document.hidden && care.available() && plan.planId) {
        planId = plan.planId;
        expiry = window.setTimeout(() => {
          clearApproval();
          status.textContent = 'That care plan expired. Ask for a fresh one.';
          syncControls();
        }, 120000);
      }
      reply(plan.summary);
    } else if (/\b(how|need|status|ready|hello|hi|hey|yo)\b/.test(words)) {
      reply((await care.status()).summary);
    } else {
      reply('Ask how I’m doing, or say “Do my recommended daily care tasks.”');
    }
  }

  async function approve() {
    if (!planId || !care.available() || document.hidden) return;
    const approvedId = planId;
    planId = null;
    window.clearTimeout(expiry);
    phase = 'working';
    syncControls();
    status.textContent = 'Checking and saving the approved care tasks…';
    try {
      reply((await care.confirm(approvedId)).summary);
    } catch (_) {
      reply('I couldn’t confirm every save. Use Sync Now to check what went through, then ask for a fresh plan.');
    } finally {
      phase = 'idle';
      syncControls();
    }
  }

  function stopCapture(discard) {
    if (!recording) return;
    const session = recording;
    session.discard ||= discard;
    window.clearTimeout(session.timer);
    if (session.recorder.state !== 'inactive') session.recorder.stop();
    session.stream.getTracks().forEach((track) => track.stop());
    phase = 'working';
    syncControls();
  }

  async function startCapture() {
    const generation = ++captureGeneration;
    phase = 'permission';
    syncControls();
    status.textContent = 'Allow microphone access to talk to your pet.';
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (generation !== captureGeneration || document.hidden || !care.available()) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      const mimeType = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4'].find((type) => MediaRecorder.isTypeSupported(type));
      const recorder = new MediaRecorder(stream, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: 48000 });
      const session = { recorder, stream, timer: 0, discard: false };
      const chunks = [];
      let size = 0;
      recording = session;
      recorder.ondataavailable = ({ data }) => {
        size += data.size;
        if (size > maxRecordingBytes) {
          stopCapture(true);
          status.textContent = 'The recording was too large. Try a shorter request.';
        }
        else if (data.size && !session.discard) chunks.push(data);
      };
      recorder.onerror = () => {
        session.discard = true;
        stopCapture(true);
        status.textContent = 'The microphone stopped. Try again or type a request.';
      };
      recorder.onstop = async () => {
        recording = null;
        window.clearTimeout(session.timer);
        stream.getTracks().forEach((track) => track.stop());
        try {
          if (session.discard || generation !== captureGeneration || document.hidden) return;
          if (!chunks.length) return reply('I didn’t catch that. Try again or type a request.');
          status.textContent = 'Listening back to your request…';
          const wav = await toWav(new Blob(chunks, { type: recorder.mimeType }));
          const text = await care.transcribe(wav, 'audio/wav');
          if (generation === captureGeneration && !document.hidden && care.available()) await reviewCommand(text);
        } catch (_) {
          reply('I couldn’t read that voice request. Try again or type it.');
        } finally {
          phase = 'idle';
          syncControls();
        }
      };
      recorder.start(250);
      phase = 'listening';
      session.timer = window.setTimeout(() => stopCapture(false), recordingMs);
      status.textContent = 'Listening. Tap Finish talking when you’re done.';
      syncControls();
    } catch (_) {
      stream?.getTracks().forEach((track) => track.stop());
      if (generation !== captureGeneration) return;
      recording = null;
      phase = 'idle';
      status.textContent = 'The microphone is unavailable. You can still type a request.';
      syncControls();
    }
  }

  talk.addEventListener('click', () => {
    if (!care.available()) return;
    if (phase === 'listening') stopCapture(false);
    else if (phase === 'idle') {
      stopSpeech();
      activateAudio();
      void startCapture();
    }
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (phase !== 'idle' || !care.available() || !command.value.trim()) return;
    stopSpeech();
    activateAudio();
    const text = command.value.trim();
    command.value = '';
    phase = 'working';
    syncControls();
    try {
      await reviewCommand(text);
    } catch (_) {
      reply('I couldn’t check your live save. Use Sync Now and try again.');
    } finally {
      phase = 'idle';
      syncControls();
    }
  });
  confirm.addEventListener('click', () => {
    activateAudio();
    void approve();
  });
  cancel.addEventListener('click', () => {
    clearApproval();
    stopSpeech();
    status.textContent = 'Care plan cancelled.';
    syncControls();
  });

  function discardVoiceWork() {
    clearApproval();
    stopSpeech();
    captureGeneration += 1;
    if (recording) stopCapture(true);
    else if (phase === 'permission') phase = 'idle';
    syncControls();
  }

  window.addEventListener('moonpet:pocket-status', () => {
    if (!care.available() && !panel.hidden) discardVoiceWork();
    else syncControls();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) discardVoiceWork();
  });
  window.addEventListener('pagehide', discardVoiceWork);
  syncControls();
}());
