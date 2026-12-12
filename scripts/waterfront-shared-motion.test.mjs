import assert from 'node:assert/strict';
import test from 'node:test';
import { createSharedMotion } from '../games/block-topia/waterfront/shared-motion.mjs';

const visitor = (x, y, look = 'portrait') => ({ id: 'guest', x, y, look, facing: 0 });

test('remote companions walk a route around an obstacle and keep new art during the motion', () => {
  const path = [{ x: 0, y: 1 }, { x: 1, y: 1 }, { x: 2, y: 1 }, { x: 2, y: 0 }];
  const canWalk = (x, y) => x !== 1 || y !== 0;
  const motion = createSharedMotion(() => path, canWalk);
  motion.update([visitor(0, 0)], 0);
  motion.update([visitor(2, 0)], 1_000);
  assert.deepEqual(motion.frame(1_050, false)[0], { ...visitor(0, 0.5), frame: 1 });
  motion.update([visitor(2, 0, 'new art')], 1_080);
  const moving = motion.frame(1_150, false)[0];
  assert.equal(moving.y, 1);
  assert.equal(moving.x, 0.5);
  assert.equal(moving.facing, 2);
  assert.equal(moving.look, 'new art');
  assert.deepEqual(motion.frame(1_400, false), [visitor(2, 0, 'new art')]);
});

test('remote presence honors reduced motion, removes stale/offline actors and snaps after a large gap', () => {
  const motion = createSharedMotion(() => [{ x: 1, y: 0 }], () => true);
  motion.update([visitor(0, 0)], 0);
  motion.update([visitor(1, 0)], 100);
  assert.deepEqual(motion.frame(110, true), [visitor(1, 0)]);
  motion.update([visitor(24, 0)], 200);
  assert.deepEqual(motion.frame(210, false), [visitor(24, 0)]);
  assert.deepEqual(motion.frame(35_200, false), []);
  motion.update([visitor(1, 0)], 36_000);
  motion.update([], 36_050);
  assert.deepEqual(motion.frame(36_051, false), []);
});
