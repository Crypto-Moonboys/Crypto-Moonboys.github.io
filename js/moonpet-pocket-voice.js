(function () {
  'use strict';

  const care = window.MoonpetPocketCare;
  const desk = window.MoonpetDeskSession;
  const panel = document.getElementById('moonpet-pocket-voice');
  if (!care || !panel) return;
  const talk = document.getElementById('moonpet-pocket-talk');
  // The frame and crest are appended beside the button's original text node.
  const talkLabel = talk.firstChild;
  const form = document.getElementById('moonpet-pocket-command-form');
  const command = document.getElementById('moonpet-pocket-command');
  const status = document.getElementById('moonpet-pocket-voice-status');
  const approval = document.getElementById('moonpet-pocket-approval');
  const confirm = document.getElementById('moonpet-pocket-confirm');
  const cancel = document.getElementById('moonpet-pocket-cancel');
  const deskEnter = document.getElementById('moonpet-desk-enter');
  const deskExit = document.getElementById('moonpet-desk-exit');
  const mute = document.getElementById('moonpet-desk-mute');
  const page = document.documentElement;

  const recordingMs = 12000;
  const sampleRate = 16000;
  const maxRecordingBytes = 512 * 1024;
  const mutePreference = 'moonpet:pocket:voice-muted';
  const Audio = window.AudioContext || window.webkitAudioContext;
  const hasMic = Boolean(navigator.mediaDevices?.getUserMedia && window.MediaRecorder && Audio && window.OfflineAudioContext);
  let deskMode = new URLSearchParams(window.location.search).get('desk') === '1';
  let deskFullscreen = false;
  let voiceMuted = false;
  let voicePetId = care.petId();
  let phase = 'idle';
  let speaking = false;
  let recording = null;
  let audio = null;
  let speaker = null;
  let planId = null;
  let captureGeneration = 0;
  let replyGeneration = 0;
  let expiry = 0;

  try {
    voiceMuted = window.localStorage.getItem(mutePreference) === '1';
  } catch (_) { /* Keep the current-session toggle if storage is unavailable. */ }

  function syncActivity() {
    panel.dataset.activity = phase === 'listening' ? 'listening' : speaking ? 'speaking' : 'idle';
  }

  function voiceAvailable() {
    return deskMode ? desk.available() : care.available();
  }

  function syncControls() {
    const available = voiceAvailable();
    panel.hidden = !available;
    const idle = phase === 'idle';
    const listening = phase === 'listening';
    if (deskMode && available) page.dataset.moonpetDesk = 'true';
    else delete page.dataset.moonpetDesk;
    if (deskEnter) deskEnter.hidden = !desk.available() || deskMode;
    if (deskExit) deskExit.hidden = !deskMode || !available;
    if (mute) {
      mute.hidden = !available;
      mute.setAttribute('aria-pressed', String(voiceMuted));
    }
    talk.hidden = !hasMic;
    talk.disabled = !available || !idle && !listening;
    talkLabel.textContent = listening ? 'Finish talking' : deskMode ? 'Talk' : 'Talk to pet';
    talk.setAttribute('aria-pressed', String(listening));
    command.disabled = !idle;
    form.querySelector('[type="submit"]').disabled = !idle;
    approval.hidden = !planId;
    confirm.disabled = !idle || !planId;
    cancel.disabled = !idle;
    syncActivity();
  }

  function clearApproval() {
    window.clearTimeout(expiry);
    planId = null;
    care.cancel();
  }

  function stopSpeech() {
    replyGeneration += 1;
    speaking = false;
    if (speaker) {
      const activeSpeaker = speaker;
      speaker = null;
      activeSpeaker.stop();
    }
    window.speechSynthesis?.cancel();
    syncActivity();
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
    if (voiceMuted) return;
    const synth = window.speechSynthesis;
    const voice = synth?.getVoices().find((entry) => entry.lang.toLowerCase().startsWith('en'));
    const line = message.slice(0, 420);
    const generation = replyGeneration;
    function showSpeaking(active) {
      if (generation !== replyGeneration) return;
      speaking = active;
      syncActivity();
    }
    if (voice && window.SpeechSynthesisUtterance) {
      const utterance = new SpeechSynthesisUtterance(line);
      utterance.voice = voice;
      utterance.onstart = () => showSpeaking(true);
      utterance.onend = utterance.onerror = () => showSpeaking(false);
      synth.speak(utterance);
      return;
    }
    if (!audio || document.hidden) return;
    try {
      const base64 = await (deskMode ? desk : care).speak(line);
      if (generation !== replyGeneration || document.hidden || !voiceAvailable()) return;
      const bytes = Uint8Array.from(window.atob(base64), (value) => value.charCodeAt(0));
      const buffer = await audio.decodeAudioData(bytes.buffer);
      if (generation !== replyGeneration || document.hidden || !voiceAvailable()) return;
      const source = audio.createBufferSource();
      source.buffer = buffer;
      source.connect(audio.destination);
      source.onended = () => {
        if (speaker !== source) return;
        speaker = null;
        showSpeaking(false);
      };
      source.start();
      speaker = source;
      showSpeaking(true);
    } catch (_) {
      // Keep the text and controls when speech synthesis cannot play.
    }
  }

  function reply(message) {
    stopSpeech();
    status.textContent = message;
    if (!document.hidden && voiceAvailable()) void speak(message);
  }

  async function reviewCommand(text) {
    const generation = captureGeneration;
    const current = () => generation === captureGeneration && !document.hidden && voiceAvailable();
    const words = text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    if (!words) return reply('I didn’t catch that. Try again or type a request.');
    if (words === 'confirm care' || words === 'yes do it') {
      if (planId) await approve();
      else reply('Ask me to plan daily care first.');
      return;
    }
    clearApproval();
    if (deskMode && window.MoonpetDesk) {
      const deskReply = await window.MoonpetDesk.reviewCommand(text);
      if (deskReply !== null) {
        if (current() && deskReply) reply(deskReply);
        return;
      }
    }
    if (/\b(?:what s|whats|what is) (?:still )?(?:left|remaining)(?: to do)? (?:for )?today\b/.test(words)) {
      if (!care.available()) return reply('Open Today to see your activities. Moonpet care appears when your pet is available.');
      const result = await care.remaining();
      if (current()) reply(result.summary);
      return;
    }
    const careRequest = /\b(daily care|care routine|daily chores|what do you need today)\b/.test(words)
      || /\b(recommended|daily|today s|todays)\b.*\b(tasks|chores|care)\b/.test(words);
    if (careRequest && !/\b(don t|do not|never|cancel)\b/.test(words)) {
      if (!care.available()) return reply('Open Moonpet to check access to your pet and its daily care.');
      const plan = await care.plan();
      if (!current()) return;
      if (plan.planId) {
        planId = plan.planId;
        expiry = window.setTimeout(() => {
          clearApproval();
          status.textContent = 'That care plan expired. Ask for a fresh one.';
          syncControls();
        }, 120000);
      }
      reply(plan.summary);
    } else if (/\b(how|need|status|ready|hello|hi|hey|yo)\b/.test(words)) {
      reply(care.status().summary);
    } else {
      reply('Ask “What’s left today?” or say “Do my recommended daily care tasks.”');
    }
  }

  async function approve() {
    if (!planId || !care.available() || document.hidden) return;
    const approvedId = planId;
    const generation = captureGeneration;
    planId = null;
    window.clearTimeout(expiry);
    phase = 'working';
    syncControls();
    status.textContent = 'Checking and saving the approved care tasks…';
    try {
      const result = await care.confirm(approvedId);
      if (generation === captureGeneration && care.available()) reply(result.summary);
    } catch (_) {
      if (generation === captureGeneration && care.available()) {
        reply('I couldn’t confirm every save. Use Sync Now to check what went through, then ask for a fresh plan.');
      }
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
      if (generation !== captureGeneration || document.hidden || !voiceAvailable()) {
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
          if (generation !== captureGeneration || document.hidden || !voiceAvailable()) return;
          const text = await (deskMode ? desk : care).transcribe(wav, 'audio/wav');
          if (generation === captureGeneration && !document.hidden && voiceAvailable()) await reviewCommand(text);
        } catch (_) {
          if (generation === captureGeneration && !document.hidden && voiceAvailable()) {
            reply('I couldn’t read that voice request. Try again or type it.');
          }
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
    if (!voiceAvailable()) return;
    if (phase === 'listening') stopCapture(false);
    else if (phase === 'idle') {
      stopSpeech();
      activateAudio();
      void startCapture();
    }
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (phase !== 'idle' || !voiceAvailable() || !command.value.trim()) return;
    stopSpeech();
    activateAudio();
    const text = command.value.trim();
    const generation = captureGeneration;
    command.value = '';
    phase = 'working';
    syncControls();
    try {
      await reviewCommand(text);
    } catch (_) {
      if (generation === captureGeneration && !document.hidden && voiceAvailable()) {
        reply('I couldn’t check your live save. Use Sync Now and try again.');
      }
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

  function setDeskMode(enabled) {
    deskMode = enabled;
    const url = new URL(window.location.href);
    url.searchParams.set('mode', 'pocket');
    if (enabled) url.searchParams.set('desk', '1');
    else url.searchParams.delete('desk');
    window.history.replaceState(window.history.state, '', url);
  }

  async function enterDeskMode() {
    if (!desk.available() || deskMode) return;
    setDeskMode(true);
    syncControls();
    (hasMic ? talk : command).focus();
    if (!page.requestFullscreen || document.fullscreenElement) return;
    try {
      await page.requestFullscreen();
      if (document.fullscreenElement !== page) return;
      if (deskMode) deskFullscreen = true;
      else await document.exitFullscreen();
    } catch (_) { /* Keep the desk layout when the browser declines fullscreen. */ }
  }

  function leaveDeskMode() {
    setDeskMode(false);
    const shouldExit = deskFullscreen && document.fullscreenElement === page;
    deskFullscreen = false;
    discardVoiceWork();
    if (shouldExit) document.exitFullscreen().catch(() => {});
    if (deskEnter && !deskEnter.hidden) deskEnter.focus();
  }

  deskEnter?.addEventListener('click', () => { void enterDeskMode(); });
  deskExit?.addEventListener('click', leaveDeskMode);
  mute?.addEventListener('click', () => {
    voiceMuted = !voiceMuted;
    if (voiceMuted) stopSpeech();
    try {
      window.localStorage.setItem(mutePreference, voiceMuted ? '1' : '0');
    } catch (_) { /* The current-session preference still applies. */ }
    syncControls();
  });
  document.addEventListener('fullscreenchange', () => {
    if (deskFullscreen && document.fullscreenElement !== page) leaveDeskMode();
  });
  window.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || !deskMode || panel.hidden) return;
    if (event.target.closest?.('#utility-layer')) return;
    event.preventDefault();
    leaveDeskMode();
  });

  window.addEventListener('moonpet:pocket-status', () => {
    const petId = care.petId();
    const changedPet = voicePetId !== null && petId !== voicePetId;
    voicePetId = petId;
    if (changedPet && !panel.hidden) {
      discardVoiceWork();
      status.textContent = petId ? 'Your selected Moonpet changed. Ask about the current pet.'
        : 'Ask “What’s left today?” or request recommended daily care.';
    } else syncControls();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) discardVoiceWork();
  });
  window.addEventListener('pagehide', discardVoiceWork);
  syncControls();
}());
