import assert from 'node:assert/strict';
import test from 'node:test';
import gate from './wiki-publish-gate.js';

test('community registry pages are public but remain distinct from canon', () => {
  const canon = {
    blockedPatterns: [], approvedSlugs: new Set(), payloadApprovedSlugs: new Set(),
    communitySlugs: new Set(['alice', 'alice-timeline']), reviewSlugs: new Set(),
    brandIds: [], genericWords: new Set(),
  };
  const result = gate.classifyPage('alice', '<article><p>Short creator page.</p></article>', canon);
  assert.equal(result.status, gate.STATUS.APPROVED_COMMUNITY_PAGE);
  assert.notEqual(result.status, gate.STATUS.APPROVED_CANON_PAGE);
  assert.equal(gate.classifySlug('alice-timeline', canon).status, gate.STATUS.APPROVED_COMMUNITY_PAGE);
});
