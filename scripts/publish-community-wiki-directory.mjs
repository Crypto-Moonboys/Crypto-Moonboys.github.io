import { readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

const SIGNED_IN_DIRECTORY = /(<!-- COMMUNITY_WIKI_DIRECTORY:START -->)[\s\S]*?(<!-- COMMUNITY_WIKI_DIRECTORY:END -->)/u;
const CREATOR_LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/u;
const PAGE_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;
const PAGE_LABELS = ['Profile', 'Timeline', 'World', 'Gallery', 'Sources'];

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
    typeof member?.github_login === 'string' && CREATOR_LOGIN.test(member.github_login) &&
    typeof member.slug === 'string' && PAGE_SLUG.test(member.slug) && Array.isArray(member.pages)
  ).sort((left, right) => left.github_login.localeCompare(right.github_login, 'en', { sensitivity: 'base' }));
}

async function renderMember(member, artifactRoot) {
  const links = await Promise.all(PAGE_LABELS.map(async label => {
    const slug = label === 'Profile' ? member.slug : `${member.slug}-${label.toLowerCase()}`;
    if (!member.pages.includes(slug)) return '';
    const file = await stat(path.join(artifactRoot, 'wiki', `${slug}.html`), { throwIfNoEntry: false });
    return file?.isFile() ? `<a href="/wiki/${slug}.html" aria-label="${label} by @${member.github_login}">${label}</a>` : '';
  }));
  if (!links.some(Boolean)) return '';
  return [
    '<article class="mm-task">',
    `  <h3>@${member.github_login}</h3>`,
    `  <div class="mm-entry-more">${links.join('')}</div>`,
    '</article>',
  ].join('\n');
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
  const cards = (await Promise.all(members.map(member => renderMember(member, artifactRoot)))).filter(Boolean);
  const markup = (cards.length ? cards.join('\n') : '<p class="mm-muted">Community Wiki pages will appear here once they’re published.</p>')
    .split('\n').map(line => '            ' + line).join('\n');
  await writeFile(filename, html.replace(SIGNED_IN_DIRECTORY, (_match, start, end) =>
    `${start}\n${markup}\n            ${end}`));
}
