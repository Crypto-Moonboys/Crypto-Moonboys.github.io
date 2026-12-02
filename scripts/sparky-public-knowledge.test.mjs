import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
const root = new URL('../', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');

test('public SPARKY wiki guide uses the required non-redirect wiki shell', () => {
  const html = read('wiki/sparky-creator-knowledge.html');
  assert.equal((html.match(/src="\/js\/bible-loader\.js"/g) || []).length, 1);
  assert.equal((html.match(/src="\/js\/site-shell\.js"/g) || []).length, 1);
  assert.match(html, /data-page-kind="public-creator-guide"/);
  assert.match(html, /<!-- MANUAL_CONTENT:BEGIN -->/);
  assert.match(html, /<!-- MANUAL_CONTENT:END -->/);
  assert.match(html, /href="\/ai-user\.html"/);
  assert.match(html, /AnythingLLM.*not.*local|not.*AnythingLLM application installed|AnythingLLM-based SPARKY backend/s);
});

test('SPARKY public guide is explicitly approved as a non-canon creator guide', () => {
  const slugs = JSON.parse(read('brand-canon/approved-pages.json')).approved_slugs;
  assert.ok(slugs.includes('sparky-creator-knowledge'));
  const generator = read('scripts/generate-wiki-content-state.mjs');
  assert.match(generator, /PUBLIC_CREATOR_GUIDE_SLUGS[\s\S]{0,130}sparky-creator-knowledge/);
  assert.match(generator, /NON_LORE_REFERENCE_SLUGS[\s\S]{0,850}sparky-creator-knowledge/);
});

test('all local public guide links point at versioned source files', () => {
  const html = read('wiki/sparky-creator-knowledge.html');
  const linkedPaths = [...html.matchAll(/\bhref="(\/[^"#?]+)"/g)].map(match => match[1]);
  for (const path of linkedPaths) {
    // This test intentionally does not infer that a page has been deployed live.
    assert.ok(statSync(new URL('.' + path, root)).isFile(), path + ' should exist in source');
  }
  const studio = read('ai-user.html');
  assert.match(studio, /href="\/wiki\/sparky-creator-knowledge\.html"/);
  assert.match(studio, /id="copy-prompt"/);
  assert.match(studio, /src="\/creator-studio\/launcher\.js"/);
});

test('new SPARKY page links public guides but contains no owner-only data', () => {
  const html = read('wiki/sparky-creator-knowledge.html');
  assert.match(html, /guides\/sparky\/creator-campaign\.md/);
  assert.match(html, /graffiti-kings-creative-guide\.html/);
  assert.match(html, /original IP/i);
  assert.doesNotMatch(html, /brain\.cryptomoonboys\.com\/api|SWARMSY_WEB_TOKEN|PRIVATE_KEY/);
});
