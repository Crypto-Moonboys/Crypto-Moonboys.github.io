import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { EDITORIAL_REFERENCE, publishedLoreText, UNPUBLISHED_OUTCOME } from '../workers/moonboys-api/shared/published-lore-text.mjs';

const SIGNED_IN_DIRECTORY = /(<!-- COMMUNITY_WIKI_DIRECTORY:START -->)[\s\S]*?(<!-- COMMUNITY_WIKI_DIRECTORY:END -->)/u;
const CREATOR_LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/u;
const PAGE_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;
const PAGE_LABELS = ['Profile', 'Timeline', 'World', 'Gallery', 'Sources'];
const PUBLIC_SOURCE = 'Crypto-Moonboys/Crypto-Moonboys.github.io';

async function readMembers(repositoryRoot) {
  const registryPath = path.join(repositoryRoot, 'community-wikis', 'registry.json');
  let registry;
  try {
    registry = JSON.parse(await readFile(registryPath, 'utf8'));
  } catch (error) {
    if (error?.code === 'ENOENT') return [];
    throw error;
  }
  if (registry?.version !== 1 || !Array.isArray(registry.members)) {
    throw new Error('Community Wiki publication registry is malformed');
  }
  return registry.members.filter(member =>
    member?.active !== false && typeof member?.github_login === 'string' && CREATOR_LOGIN.test(member.github_login) &&
    typeof member.slug === 'string' && PAGE_SLUG.test(member.slug) && Array.isArray(member.pages)
  ).sort((left, right) => left.github_login.localeCompare(right.github_login, 'en', { sensitivity: 'base' }));
}

async function readPublishedPages(member, artifactRoot) {
  const pages = await Promise.all(PAGE_LABELS.map(async label => {
    const kind = label.toLowerCase();
    const slug = kind === 'profile' ? member.slug : `${member.slug}-${kind}`;
    if (!member.pages.includes(slug)) return null;
    const url = `/wiki/${slug}.html`;
    try {
      const html = await readFile(path.join(artifactRoot, 'wiki', `${slug}.html`), 'utf8');
      return { kind, label, url, html };
    } catch (error) {
      if (error?.code === 'ENOENT' || error?.code === 'EISDIR') return null;
      throw error;
    }
  }));
  return pages.filter(Boolean);
}

function renderMember(member, pages) {
  if (pages.length === 0) return '';
  const links = pages.map(({ label, url }) =>
    `<a href="${url}" aria-label="${label} by @${member.github_login}">${label}</a>`);
  return [
    '<article class="mm-task">',
    `  <h3>@${member.github_login}</h3>`,
    `  <div class="mm-entry-more">${links.join('')}</div>`,
    '</article>',
  ].join('\n');
}

function publicPage({ kind, label, url, html }, creator) {
  const content = /<section class="community-wiki-body" data-community-wiki-owner="([^"]+)">([\s\S]*?)<\/section>/u.exec(html);
  if (content?.[1].toLowerCase() !== creator.toLowerCase()) return null;
  const titleMarkup = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/iu)?.[1] || '';
  const titleText = publishedLoreText(url, `<main>${titleMarkup}</main>`).trim().slice(0, 120);
  const title = titleText && !EDITORIAL_REFERENCE.test(titleText) && !UNPUBLISHED_OUTCOME.test(titleText) ? titleText : label;
  const excerpt = publishedLoreText(url, `<main>${content[2]}</main>`).split('\n')
    .filter(line => !EDITORIAL_REFERENCE.test(line) && !UNPUBLISHED_OUTCOME.test(line))
    .join(' ').replace(/\s+/gu, ' ').trim().slice(0, 2800);
  return { kind, title, url, excerpt };
}

async function publishDeviceProjection(artifactRoot, entries) {
  const directory = path.join(artifactRoot, 'community-wikis');
  const answersDirectory = path.join(directory, 'answers');
  const currentAnswers = new Set();
  const worlds = [];
  await mkdir(answersDirectory, { recursive: true });

  for (const { member, pages } of entries) {
    if (member.source_repository !== PUBLIC_SOURCE || !/^[a-f0-9]{40}$/u.test(member.source_commit_sha || '') ||
        member.canonical_status !== 'community_authored_non_canon' || pages.length !== PAGE_LABELS.length ||
        member.slug.length > 100) continue;
    const published = pages.map(page => publicPage(page, member.github_login));
    if (published.some(page => page === null)) continue;
    const assistant = ['swarmsy', 'sparky'].includes(member.assistant) ? member.assistant : null;
    worlds.push({
      slug: member.slug, creator: member.github_login, revision: member.source_commit_sha,
      assistant_enabled: Boolean(assistant), assistant,
      pages: published.map(page => ({ ...page, excerpt: page.excerpt.slice(0, 260) })),
    });
    if (assistant) {
      const filename = `${member.slug}.json`;
      currentAnswers.add(filename);
      await writeFile(path.join(answersDirectory, filename),
        JSON.stringify({ version: 1, slug: member.slug, revision: member.source_commit_sha, assistant, pages: published }) + '\n');
    }
  }
  for (const existing of await readdir(answersDirectory, { withFileTypes: true })) {
    if (existing.isFile() && /^[a-z0-9]+(?:-[a-z0-9]+)*\.json$/u.test(existing.name) && !currentAnswers.has(existing.name)) {
      await rm(path.join(answersDirectory, existing.name));
    }
  }
  await writeFile(path.join(directory, 'device-index.json'), JSON.stringify({ version: 1, worlds }) + '\n');
}

// Only the website publishing registry and the actual Pages artifact are used.
export async function publishCommunityWikiDirectory(repositoryRoot, artifactRoot) {
  const filename = path.join(artifactRoot, 'my-moonboy.html');
  let html;
  try {
    html = await readFile(filename, 'utf8');
  } catch (error) {
    if (error?.code === 'ENOENT') return;
    throw error;
  }
  if (!SIGNED_IN_DIRECTORY.test(html)) {
    throw new Error('My Moonboy Community Wiki directory marker is missing');
  }
  const members = await readMembers(repositoryRoot);
  const entries = await Promise.all(members.map(async member => ({ member, pages: await readPublishedPages(member, artifactRoot) })));
  const cards = entries.map(({ member, pages }) => renderMember(member, pages)).filter(Boolean);
  const markup = (cards.length ? cards.join('\n') : '<p class="mm-muted">Community Wiki pages will appear here once they’re published.</p>')
    .split('\n').map(line => '            ' + line).join('\n');
  await writeFile(filename, html.replace(SIGNED_IN_DIRECTORY, (_match, start, end) =>
    `${start}\n${markup}\n            ${end}`));
  await publishDeviceProjection(artifactRoot, entries);
}
