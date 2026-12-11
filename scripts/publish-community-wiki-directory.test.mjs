import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { publishCommunityWikiDirectory } from './publish-community-wiki-directory.mjs';

async function setup(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'my-moonboy-wiki-directory-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const artifact = path.join(root, 'public-site');
  const page = path.join(artifact, 'my-moonboy.html');
  const original = await readFile(new URL('../my-moonboy.html', import.meta.url), 'utf8');
  await mkdir(path.join(root, 'community-wikis'));
  await mkdir(path.join(artifact, 'wiki'), { recursive: true });
  await writeFile(page, original);
  return { root, artifact, page, original };
}

test('the first release has an empty directory inside the authenticated dashboard', async t => {
  const { root, artifact, page } = await setup(t);
  await publishCommunityWikiDirectory(root, artifact);
  const html = await readFile(page, 'utf8');
  const privateStart = html.indexOf('<div id="mm-private" hidden>');
  const privateEnd = html.indexOf('<section class="mm-entry" id="mm-start-here"');
  const directoryIndex = html.indexOf('id="mm-wiki-directory"');
  assert.ok(privateStart >= 0 && privateEnd > directoryIndex && directoryIndex > privateStart);
  assert.match(html, /href="#mm-wiki-directory">Community Wiki pages<\/a>/);
  assert.match(html, /Community Wiki pages will appear here once they’re published\./u);
});

test('each signed-in user sees the full published directory, with unpublished entries omitted', async t => {
  const { root, artifact, page, original } = await setup(t);
  const alicePages = ['community-alice-1', 'community-alice-1-timeline', 'community-alice-1-world',
    'community-alice-1-gallery', 'community-alice-1-sources'];
  const scopedRegistry = [
    { slug: 'community-zeta-2', github_login: 'Zeta', pages: ['community-zeta-2', 'community-zeta-2-timeline'] },
    { slug: 'community-alice-1', github_login: 'alice', pages: alicePages },
    { slug: 'unpublished', github_login: 'Unpublished', pages: ['unpublished'] },
    { slug: '../outside', github_login: 'Outside', pages: ['../outside'] },
    { slug: 'injected', github_login: '<img src=x>', pages: ['injected'] },
  ];
  await writeFile(path.join(root, 'community-wikis', 'registry.json'), JSON.stringify({ version: 1, members: scopedRegistry }));
  await Promise.all([...alicePages, 'community-zeta-2', 'injected', 'removed-from-registry'].map(slug =>
    writeFile(path.join(artifact, 'wiki', `${slug}.html`), '<h1>Page</h1>')));
  await publishCommunityWikiDirectory(root, artifact);
  const html = await readFile(page, 'utf8');
  const directory = html.match(/<!-- COMMUNITY_WIKI_DIRECTORY:START -->([\s\S]*?)<!-- COMMUNITY_WIKI_DIRECTORY:END -->/u)?.[1];
  assert.ok(directory);
  assert.deepEqual([...directory.matchAll(/href="([^"]+)"/gu)].map(match => match[1]),
    [...alicePages, 'community-zeta-2'].map(slug => `/wiki/${slug}.html`));
  assert.match(directory, /aria-label="Gallery by @alice"/);
  assert.doesNotMatch(directory, /@Unpublished|@Outside|<img src=x>|removed-from-registry/);
  assert.equal(original.includes('@alice'), false);

  await rm(path.join(artifact, 'wiki', 'community-alice-1-gallery.html'));
  await publishCommunityWikiDirectory(root, artifact);
  const rebuilt = await readFile(page, 'utf8');
  assert.doesNotMatch(rebuilt, /href="\/wiki\/community-alice-1-gallery\.html"/);
  assert.equal(rebuilt.match(/<h3>@alice<\/h3>/gu)?.length, 1);
});
