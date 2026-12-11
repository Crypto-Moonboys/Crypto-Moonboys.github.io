import assert from 'node:assert/strict';
import test from 'node:test';
import { companionIntent, encodeCompanionWav } from '../games/block-topia/waterfront/companion-voice.mjs';

test('speech maps only clear Waterfront requests to the allowed actions', () => {
  for (const [line, action] of [
    ['Follow me.', 'follow'], ['Stay here.', 'stay'], ['Please say hello!', 'talk'],
    ['Do a task.', 'task'], ['Play with them, please.', 'play'], ['Let’s spar!', 'spar'],
  ]) assert.equal(companionIntent(line).action, action);

  for (const line of ['Don’t spar.', 'follow / spar', 'give me XP', 'delete my pet', 'unknown instruction']) {
    assert.equal(companionIntent(line).action, null);
  }
  assert.deepEqual(companionIntent(null), { action: null, text: '' });
});

test('recordings use the existing companion transcription WAV contract', () => {
  const wave = encodeCompanionWav(new Float32Array([-2, -0.5, 0, 1, 2]));
  const view = new DataView(wave.buffer);
  const tag = offset => String.fromCharCode(...wave.subarray(offset, offset + 4));
  assert.equal(tag(0), 'RIFF');
  assert.equal(tag(8), 'WAVE');
  assert.equal(tag(12), 'fmt ');
  assert.equal(tag(36), 'data');
  assert.equal(view.getUint32(4, true), wave.length - 8);
  assert.equal(view.getUint16(22, true), 1);
  assert.equal(view.getUint32(24, true), 16000);
  assert.equal(view.getUint16(34, true), 16);
  assert.equal(view.getUint32(40, true), 10);
  assert.deepEqual(Array.from({ length: 5 }, (_, index) => view.getInt16(44 + index * 2, true)),
    [-32768, -16384, 0, 32767, 32767]);
});
