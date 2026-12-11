import assert from 'node:assert/strict';
import test from 'node:test';
import { validCommunityBundle } from '../workers/moonboys-api/telegram/sam-wiki-drafts.js';

const commit = 'a'.repeat(40);
const sourceDir = 'community-wikis/alice-moonboy';
const kinds = ['profile', 'timeline', 'world', 'gallery', 'sources'];
const pageSlug = kind => kind === 'profile' ? 'alice-moonboy' : `alice-moonboy-${kind}`;
const links = kinds.map(kind => ({ label: kind, url: `/wiki/${pageSlug(kind)}.html` }));

function bundle() {
  return {
    base_sha: 'b'.repeat(40),
    payload: {
      type: 'community_wiki_bundle_v1',
      bundle_id: `alice-moonboy@${commit.slice(0, 12)}`,
      source: {
        repository: 'HODLKONG64/HAY-MUM-IM-BUILDING-AGENTS-OF-CHANGE',
        commit_sha: commit,
        member_dir: sourceDir,
      },
      member: { github_login: 'Alice-Builder', slug: 'alice-moonboy' },
      review: {
        status: 'pending_brain_review', queue: 'existing_private_sam_wiki_queue',
        publisher: 'the-brain', repair_owner: 'doctor',
      },
      pages: kinds.map(kind => ({
        type: 'wiki_payload_v1', title: `Alice ${kind}`, slug: pageSlug(kind),
        description: `Alice ${kind}.`, category: 'community', content_md: `# Alice ${kind}\n`,
        blocks: [{ type: 'paragraph', data: { text: `Community ${kind} page` } }],
        media_refs: [], links, seo_meta: { description: `Alice ${kind}.`, tags: ['community'] },
        publish_mode: 'full_width_only', community_authored: true,
        canonical_status: 'community_authored_non_canon', owner_github_login: 'Alice-Builder',
        page_kind: kind, source_path: `${sourceDir}/${kind}.md`, source_sha256: 'c'.repeat(64),
      })),
      asset_manifest: [],
    },
  };
}

test('accepts one commit-pinned five-page Community Wiki bundle', () => {
  assert.equal(validCommunityBundle(bundle()), true);
});

test('rejects a sixth page and a path outside the member folder', () => {
  const six = bundle();
  six.payload.pages.push(structuredClone(six.payload.pages[0]));
  assert.equal(validCommunityBundle(six), false);
  const escaped = bundle();
  escaped.payload.pages[2].source_path = 'community-wikis/someone-else/world.md';
  assert.equal(validCommunityBundle(escaped), false);
});

test('rejects media that is not bound to the commit-pinned asset manifest', () => {
  const draft = bundle();
  draft.payload.pages[3].media_refs.push({
    type: 'image', src: 'https://example.com/foreign.png', source_path: `${sourceDir}/assets/art.png`,
    sha256: 'd'.repeat(64), caption: 'Foreign art',
  });
  assert.equal(validCommunityBundle(draft), false);
});

test('accepts only the configured public source for member-created bundles', () => {
  const candidate = bundle();
  const website = 'Crypto-Moonboys/Crypto-Moonboys.github.io';
  candidate.payload.source.repository = website;
  assert.equal(validCommunityBundle(candidate, website), true);
  assert.equal(validCommunityBundle(candidate), false);
  candidate.payload.source.repository = 'Untrusted/community-wiki';
  assert.equal(validCommunityBundle(candidate, website), false);
});

test('public Community Wiki accepts generated WebP derivatives and rejects masters', () => {
  const draft = bundle();
  const website = 'Crypto-Moonboys/Crypto-Moonboys.github.io';
  draft.payload.source.repository = website;
  const image = {
    source_path: `${sourceDir}/assets/art-runtime.webp`,
    source_url: `https://raw.githubusercontent.com/${website}/${commit}/${sourceDir}/assets/art-runtime.webp`,
    bytes: 100, sha256: 'd'.repeat(64), mime_type: 'image/webp',
  };
  draft.payload.asset_manifest.push(image);
  assert.equal(validCommunityBundle(draft, website), true);
  image.source_path = image.source_path.replace('-runtime', '-master');
  image.source_url = image.source_url.replace('-runtime', '-master');
  assert.equal(validCommunityBundle(draft, website), false);
});
