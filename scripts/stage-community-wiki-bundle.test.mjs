import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { publishCommunityWikiDirectory } from './publish-community-wiki-directory.mjs';
import { communityWikiReportHref, renderCommunityMarkdown, stageCommunityWikiBundle } from './stage-community-wiki-bundle.mjs';

const hash = value => createHash('sha256').update(value).digest('hex');

test('renders safe Markdown and escapes raw controls', () => {
  const html = renderCommunityMarkdown('# Title\n\n## Story\n\nHello **Moonboy** [site](https://example.com).');
  assert.doesNotMatch(html, /<h1/);
  assert.match(html, /<h2 id="story">Story<\/h2>/);
  assert.match(html, /<strong>Moonboy<\/strong>/);
  assert.throws(() => renderCommunityMarkdown('# Bad\n\n<script>alert(1)</script>'), /raw HTML/);
});

test('routes page-aware reports into the single verified My Moonboy form', () => {
  const href = communityWikiReportHref('alice-timeline');
  const url = new URL(href, 'https://cryptomoonboys.com');
  assert.equal(url.pathname, '/my-moonboy.html');
  assert.equal(url.searchParams.get('bug_page'), '/wiki/alice-timeline.html');
  assert.equal(url.hash, '#mm-bug-report');
  assert.throws(() => communityWikiReportHref('../admin'), /report slug/);
});

for (const repository of ['HODLKONG64/HAY-MUM-IM-BUILDING-AGENTS-OF-CHANGE', 'Crypto-Moonboys/Crypto-Moonboys.github.io']) {
  test(`stages exactly five non-canon pages with verified artwork from ${repository}`, async t => {
    const publicSource = repository.startsWith('Crypto-Moonboys/');
    const root = mkdtempSync(join(tmpdir(), 'community-wiki-site-'));
    const source = mkdtempSync(join(tmpdir(), 'community-wiki-source-'));
    t.after(() => { rmSync(root, { recursive: true, force: true }); rmSync(source, { recursive: true, force: true }); });
    cpSync(new URL('../_article-template.html', import.meta.url), join(root, '_article-template.html'));
    cpSync(new URL('../my-moonboy.html', import.meta.url), join(root, 'my-moonboy.html'));
    mkdirSync(join(source, 'community-wikis/alice/assets'), { recursive: true });
    writeFileSync(join(source, 'community-wikis/registry.json'), JSON.stringify({ version: 1, members: [
      { github_login: 'Alice-Builder', slug: 'alice', source_dir: 'community-wikis/alice', active: true },
    ] }));
    const kinds = ['profile', 'timeline', 'world', 'gallery', 'sources'];
    const artwork = Buffer.from('community-art');
    const imageName = publicSource ? 'art-runtime.webp' : 'art.webp';
    writeFileSync(join(source, `community-wikis/alice/assets/${imageName}`), artwork);
    const links = kinds.map(kind => ({ label: kind, url: `/wiki/${kind === 'profile' ? 'alice' : `alice-${kind}`}.html` }));
    const pages = kinds.map(kind => {
      const directive = publicSource && kind === 'profile' ? `Wiki assistant: sparky\nWiki mascot: assets/${imageName}\n\n` : '';
      const content = `# Alice ${kind}\n\n${directive}${kind === 'gallery' ? `![Art](assets/${imageName})` : `This is Alice ${kind}.`}\n`;
      writeFileSync(join(source, `community-wikis/alice/${kind}.md`), content);
      return { page_kind: kind, slug: kind === 'profile' ? 'alice' : `alice-${kind}`,
        source_path: `community-wikis/alice/${kind}.md`, source_sha256: hash(content), content_md: content,
        title: `Alice ${kind}`, description: `Alice ${kind}.`, links, community_authored: true,
        canonical_status: 'community_authored_non_canon' };
    });
    const bundle = { type: 'community_wiki_bundle_v1', bundle_id: 'alice@aaaaaaaaaaaa',
      source: { repository,
        commit_sha: 'a'.repeat(40), member_dir: 'community-wikis/alice' },
      member: { slug: 'alice', github_login: 'Alice-Builder' }, pages,
      asset_manifest: [{ source_path: `community-wikis/alice/assets/${imageName}`, source_url: 'unused',
        sha256: hash(artwork), bytes: artwork.length, mime_type: 'image/webp' }] };
    const result = await stageCommunityWikiBundle(bundle, { rootDir: root, sourceRoot: source });
    assert.equal(result.pages.length, 5);
    const gallery = readFileSync(join(root, 'wiki/alice-gallery.html'), 'utf8');
    assert.match(gallery, /Community-authored page/);
    if (publicSource) {
      const expectedUrl = `https://raw.githubusercontent.com/${repository}/${bundle.source.commit_sha}/community-wikis/alice/assets/${imageName}`;
      assert.ok(gallery.includes(`src="${expectedUrl}"`));
      assert.equal(existsSync(join(root, 'images')), false);
      bundle.asset_manifest[0].source_path = 'community-wikis/alice/assets/art-master.webp';
      await assert.rejects(stageCommunityWikiBundle(bundle, { rootDir: root, sourceRoot: source }), /Invalid asset path/);
      bundle.asset_manifest[0].source_path = `community-wikis/alice/assets/${imageName}`;
    } else {
      assert.match(gallery, /\/images\/community-wikis\/alice\/art.webp/);
    }
    assert.match(gallery, /data-community-wiki-owner="Alice-Builder"/);
    for (const page of pages) {
      const html = readFileSync(join(root, `wiki/${page.slug}.html`), 'utf8');
      if (publicSource) {
        assert.match(html, /href="https:\/\/t\.me\/gkniftyheads">main GKniftyHEADS Telegram chat<\/a>/);
        assert.match(html, /<details class="community-wiki-assistant" data-community-wiki-assistant="alice" hidden>/);
        assert.match(html, /<summary>Ask SPARKY about this world<\/summary>/);
        assert.match(html, /class="community-wiki-mascot" src="https:\/\/raw\.githubusercontent\.com\/[^"]+\/art-runtime\.webp"/);
        assert.match(html, /src="\/js\/community-wiki-assistant\.js" defer/);
        assert.doesNotMatch(html, /Wiki assistant: sparky|Wiki mascot: /);
        continue;
      }
      const reportHref = /href="(\/my-moonboy\.html\?bug_page=[^"]+#mm-bug-report)"/.exec(html)?.[1];
      assert.ok(reportHref, `${page.slug} routes into the verified My Moonboy bug form`);
      const reportUrl = new URL(reportHref.replaceAll('&amp;', '&'), 'https://cryptomoonboys.com');
      assert.equal(reportUrl.searchParams.get('bug_page'), `/wiki/${page.slug}.html`);
      assert.match(html, /existing Brain case system/);
      assert.doesNotMatch(html, /t\.me\/WIKICOMSBOT|Telegram opens/);
    }
    const registry = JSON.parse(readFileSync(join(root, 'community-wikis/registry.json'), 'utf8'));
    assert.deepEqual(registry.members[0].pages, ['alice', 'alice-timeline', 'alice-world', 'alice-gallery', 'alice-sources']);
    assert.equal(registry.members[0].canonical_status, 'community_authored_non_canon');

    await publishCommunityWikiDirectory(root, root);
    const readIndex = () => JSON.parse(readFileSync(join(root, 'community-wikis/device-index.json'), 'utf8'));
    const answers = join(root, 'community-wikis/answers/alice.json');
    if (!publicSource) {
      assert.deepEqual(readIndex().worlds, []);
      assert.equal(existsSync(answers), false);
      return;
    }
    const world = readIndex().worlds[0];
    assert.equal(world.assistant_enabled, true);
    assert.equal(world.assistant, 'sparky');
    assert.equal(world.revision, bundle.source.commit_sha);
    assert.deepEqual(world.pages.map(page => page.kind), kinds);
    assert.equal(world.pages[0].excerpt, 'This is Alice profile.');
    assert.equal(world.pages[0].title, 'Alice profile');
    const corpus = JSON.parse(readFileSync(answers, 'utf8'));
    assert.equal(corpus.assistant, 'sparky');
    assert.equal(corpus.pages[2].excerpt, 'This is Alice world.');
    assert.doesNotMatch(JSON.stringify(corpus), /Flag problems|Community-authored page|Wiki assistant: sparky|<form/);

    const profile = pages[0];
    const originalProfile = profile.content_md;
    profile.content_md = profile.content_md.replace(`assets/${imageName}`, 'https://example.net/art.webp');
    profile.source_sha256 = hash(profile.content_md);
    writeFileSync(join(source, profile.source_path), profile.content_md);
    await assert.rejects(stageCommunityWikiBundle(bundle, { rootDir: root, sourceRoot: source }), /Wiki mascot must match an approved runtime WebP/);

    profile.content_md = originalProfile.replace(`Wiki assistant: sparky\nWiki mascot: assets/${imageName}\n\n`, '');
    profile.source_sha256 = hash(profile.content_md);
    writeFileSync(join(source, profile.source_path), profile.content_md);
    await stageCommunityWikiBundle(bundle, { rootDir: root, sourceRoot: source });
    await publishCommunityWikiDirectory(root, root);
    assert.equal(readIndex().worlds[0].assistant_enabled, false);
    assert.equal(existsSync(answers), false);
    assert.doesNotMatch(readFileSync(join(root, 'wiki/alice.html'), 'utf8'), /data-community-wiki-assistant/);

    rmSync(join(root, 'wiki/alice-gallery.html'));
    await publishCommunityWikiDirectory(root, root);
    assert.deepEqual(readIndex().worlds, []);
  });
}
