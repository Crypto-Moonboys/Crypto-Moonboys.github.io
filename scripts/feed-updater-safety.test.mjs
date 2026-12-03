#!/usr/bin/env node

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { safeFetchJson } from './site-feed-utils.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function full(relativePath) {
  return path.join(root, relativePath);
}

let attempts = 0;
const retried = await safeFetchJson('/fixture/transient', {
  source_key: 'retry_fixture',
  retries: 1,
  retryDelayMs: 0,
  fetchJson: async () => {
    attempts += 1;
    if (attempts === 1) throw new Error('fixture failed: HTTP 503');
    return { ok: true, generated_at: '2026-07-01T00:00:00.000Z' };
  },
});

assert.equal(attempts, 2, 'safeFetchJson should retry transient 503 once before fallback');
assert.equal(retried.ok, true, 'safeFetchJson should return fresh payload after retry succeeds');
assert.equal(retried.source_key, 'retry_fixture', 'safeFetchJson result should include source_key');
assert.equal(retried.used_previous, false, 'safeFetchJson should not mark fresh retry success as previous data');

const centralUpdater = fs.readFileSync(full('scripts/update-site-feeds.mjs'), 'utf8');
assert.match(centralUpdater, /for \(const feed of registry\.feeds\)/, 'central updater should process registered feeds in a loop');
assert.match(centralUpdater, /catch \(error\)/, 'central updater should catch one feed failure and continue later feeds');
assert.match(centralUpdater, /Updater threw before completing; previous feed output files were preserved\./, 'central updater should preserve previous outputs when a feed throws');

console.log('Feed updater safety regression passed.');

// Exercise the real dispatcher and HODL generator in an isolated repository.
const { mkdtempSync, cpSync, mkdirSync, writeFileSync, rmSync } = fs;
const { tmpdir } = await import('node:os');
const { execFileSync } = await import('node:child_process');
const { pathToFileURL } = await import('node:url');
const fixture = mkdtempSync(path.join(tmpdir(), 'feed-dispatch-'));
const originalFetch = globalThis.fetch;
const originalSkip = process.env.HODL_SKIP_THUMB_FETCH;
try {
  mkdirSync(path.join(fixture, 'scripts'), { recursive: true });
  mkdirSync(path.join(fixture, 'data'), { recursive: true });
  mkdirSync(path.join(fixture, 'wiki'), { recursive: true });
  for (const name of ['update-site-feeds.mjs', 'site-feed-utils.mjs', 'generate-hodlmoonboys-rarity.mjs']) {
    cpSync(full(`scripts/${name}`), path.join(fixture, 'scripts', name));
  }
  cpSync(full('data/hodlmoonboys'), path.join(fixture, 'data/hodlmoonboys'), { recursive: true });
  cpSync(full('wiki/hodlmoonboys-nft-collection.html'), path.join(fixture, 'wiki/hodlmoonboys-nft-collection.html'));
  const feed = JSON.parse(fs.readFileSync(full('data/feed-registry.json'), 'utf8')).feeds.find(row => row.feed_id === 'hodlmoonboys_rarity');
  writeFileSync(path.join(fixture, 'data/feed-registry.json'), JSON.stringify({ feeds: [feed] }));
  const git = (...args) => execFileSync('git', args, { cwd: fixture, stdio: 'pipe' });
  git('init', '-q');
  git('add', '.');
  git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'fixture');
  const before = fs.readFileSync(path.join(fixture, 'wiki/hodlmoonboys-nft-collection.html'), 'utf8');
  const oldTime = JSON.parse(fs.readFileSync(path.join(fixture, 'data/hodlmoonboys/sync-status.json'), 'utf8')).generated_at;
  const runner = await import(pathToFileURL(path.join(fixture, 'scripts/update-site-feeds.mjs')).href);
  let mode = 'fresh';
  globalThis.fetch = async url => {
    url = String(url);
    let data;
    if (url.includes('/collections/')) data = { collection_name: 'hodlmoonboys', name: 'HODL fixture' };
    else if (url.includes('/templates?')) data = mode === 'invalid-list' ? {} : [
      { template_id: 123, issued_supply: '5', max_supply: '10', immutable_data: { name: 'Fixture art' }, schema: { schema_name: 'art' } },
    ];
    else if (url.includes('/assets/_count?')) data = mode === 'bad-count' ? { unexpected: 5 } : { count: '4' };
    else throw new Error(`Unexpected request ${url}`);
    return { ok: true, json: async () => ({ success: true, data }) };
  };
  process.env.HODL_SKIP_THUMB_FETCH = '1';
  let [status] = await runner.updateSiteFeeds();
  assert.equal(status.feed_id, 'hodlmoonboys_rarity');
  assert.equal(status.status, 'ok');
  assert.equal(status.stale, false);
  const rarity = JSON.parse(fs.readFileSync(path.join(fixture, 'data/hodlmoonboys/template-rarity.json'), 'utf8'));
  assert.equal(rarity.ranked_templates[0].live_supply, 4, 'object-shaped counts must be read, not silently replaced with issued supply');
  assert.match(fs.readFileSync(path.join(fixture, 'wiki/hodlmoonboys-nft-collection.html'), 'utf8'), /Fixture art/);
  mode = 'bad-count';
  [status] = await runner.updateSiteFeeds();
  assert.equal(status.status, 'degraded', 'invalid counts must not claim a successful live count');
  mode = 'invalid-list';
  [status] = await runner.updateSiteFeeds();
  assert.equal(status.status, 'error');
  assert.equal(status.stale, true);
  assert.equal(status.source_updated_at, oldTime, 'fallback must not advance snapshot freshness');
  assert.equal(fs.readFileSync(path.join(fixture, 'wiki/hodlmoonboys-nft-collection.html'), 'utf8'), before);
  writeFileSync(path.join(fixture, 'scripts/helper-only.mjs'), 'export function helper() { throw new Error("DO NOT CALL"); }');
  const helperStatus = await runner.runFeed({ ...feed, updater: 'scripts/helper-only.mjs' });
  assert.match(helperStatus.last_error, /not implemented/);
  const missingStatus = await runner.runFeed({ ...feed, updater: 'scripts/missing.mjs' });
  assert.equal(missingStatus.status, 'error', 'import failures must be contained to their own feed');
  writeFileSync(path.join(fixture, 'scripts/no-status.mjs'), 'export default async function () {}');
  assert.match((await runner.runFeed({ ...feed, updater: 'scripts/no-status.mjs' })).last_error, /Invalid feed status/);
} finally {
  globalThis.fetch = originalFetch;
  if (originalSkip == null) delete process.env.HODL_SKIP_THUMB_FETCH;
  else process.env.HODL_SKIP_THUMB_FETCH = originalSkip;
  rmSync(fixture, { recursive: true, force: true });
}
console.log('Real HODL dispatcher, count validation, snapshot fallback and module isolation passed.');

const guardFixture = mkdtempSync(path.join(tmpdir(), 'feed-pr-guard-'));
try {
  const workflow = fs.readFileSync(full('.github/workflows/update-site-feeds.yml'), 'utf8');
  const guard = workflow.split('        run: |\n')[1].split('\n  update-site-feeds:')[0].split('\n').map(line => line.replace(/^          /, '')).join('\n');
  const gh = path.join(guardFixture, 'gh');
  writeFileSync(gh, '#!/bin/bash\nif [[ "$1 $2" == "pr list" ]]; then\n  printf "%s\\n" "$MOCK_PR_COUNT"\n  exit "$MOCK_PR_EXIT"\nfi\nprintf "%s\\n" "$*" >> "$MOCK_CALLS"\n');
  fs.chmodSync(gh, 0o755);
  const { spawnSync } = await import('node:child_process');
  for (const [count, exitCode, expectedSkip, expectedCode] of [['0', '0', 'false', 0], ['1', '0', 'true', 0], ['', '1', null, 1], ['invalid', '0', null, 1]]) {
    const output = path.join(guardFixture, 'output');
    const calls = path.join(guardFixture, 'calls');
    writeFileSync(output, ''); writeFileSync(calls, '');
    const result = spawnSync('bash', ['-e', '-o', 'pipefail', '-c', guard], {
      encoding: 'utf8', timeout: 5000,
      env: { ...process.env, PATH: `${guardFixture}:${process.env.PATH}`, GITHUB_OUTPUT: output, GITHUB_REPOSITORY: 'fixture/repo', MOCK_PR_COUNT: count, MOCK_PR_EXIT: exitCode, MOCK_CALLS: calls },
    });
    assert.equal(result.status, expectedCode, result.stderr);
    assert.equal(fs.readFileSync(output, 'utf8'), expectedSkip == null ? '' : `skip=${expectedSkip}\n`);
    const dispatched = fs.readFileSync(calls, 'utf8');
    if (expectedSkip === 'true') assert.match(dispatched, /workflow run runtime-image-policy.yml.*--ref automation\/site-data-feeds/);
    else assert.equal(dispatched, '');
  }
} finally {
  rmSync(guardFixture, { recursive: true, force: true });
}
console.log('Feed PR guard passed: new review, preserved open review, failed lookup and malformed lookup.');

// Reproduce a page added since the last statistics build, then execute the
// workflow's refresh command before the audit consumes those statistics.
const statsFixture = mkdtempSync(path.join(tmpdir(), 'feed-stats-'));
try {
  const workflow = fs.readFileSync(full('.github/workflows/update-site-feeds.yml'), 'utf8');
  const refreshCommand = 'node scripts/generate-site-stats.js';
  const refreshAt = workflow.indexOf(`run: ${refreshCommand}`);
  assert.ok(refreshAt > workflow.indexOf('run: node scripts/update-site-feeds.mjs'));
  assert.ok(refreshAt < workflow.indexOf('node scripts/audit-nft-pages-and-feed-sync.mjs'));
  const stagedPaths = workflow.split('          add-paths: |\n')[1].split('          commit-message:')[0];
  for (const output of ['js/site-stats.json', 'index_stats.json']) {
    assert.ok(stagedPaths.split('\n').some(line => line.trim() === output), `${output} must be included in the feed PR`);
  }
  for (const dir of ['scripts', 'wiki', 'categories', 'js']) mkdirSync(path.join(statsFixture, dir));
  cpSync(full('scripts/generate-site-stats.js'), path.join(statsFixture, 'scripts/generate-site-stats.js'));
  for (const name of ['wiki-index.json', 'entity-map.json']) writeFileSync(path.join(statsFixture, 'js', name), '[]');
  const generate = () => execFileSync(process.execPath, refreshCommand.split(' ').slice(1), { cwd: statsFixture, stdio: 'pipe' });
  generate();
  writeFileSync(path.join(statsFixture, 'wiki/new-collection.html'), '<body data-page-type="nft_collection"></body>');
  generate();
  const stats = JSON.parse(fs.readFileSync(path.join(statsFixture, 'js/site-stats.json'), 'utf8'));
  const legacy = JSON.parse(fs.readFileSync(path.join(statsFixture, 'index_stats.json'), 'utf8'));
  assert.equal(stats.total_wiki_pages, 1);
  assert.equal(stats.nft_collection_pages, 1);
  assert.equal(legacy.total_wiki_pages, 1);
  generate();
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(statsFixture, 'js/site-stats.json'), 'utf8')), stats, 'unchanged inputs must preserve the statistics timestamp');
} finally {
  rmSync(statsFixture, { recursive: true, force: true });
}
console.log('Feed statistics refresh passed: new collection, both outputs, audit ordering and stable regeneration.');
