#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { renderPageFromTemplate } from './import-website-publish-payloads.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC_SOURCE_REPOSITORY = 'Crypto-Moonboys/Crypto-Moonboys.github.io';
const SOURCE_REPOSITORIES = new Set([
  'HODLKONG64/HAY-MUM-IM-BUILDING-AGENTS-OF-CHANGE',
  PUBLIC_SOURCE_REPOSITORY,
]);
const KINDS = ['profile', 'timeline', 'world', 'gallery', 'sources'];
const SAFE_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SAFE_ASSET = /^[A-Za-z0-9][A-Za-z0-9._-]*\.(?:png|jpe?g|webp)$/i;
const HASH = /^[a-f0-9]{64}$/;
const COMMUNITY_REGISTRY = 'community-wikis/registry.json';
const ASSISTANT_DIRECTIVE = /^(#[^\r\n]+\r?\n(?:[\t ]*\r?\n)*)Wiki assistant: (on|swarmsy|sparky)[\t ]*(?:\r?\n|$)/iu;
const MASCOT_DIRECTIVE = /^(?:[\t ]*\r?\n)*Wiki mascot: ([^\r\n]+)(?:\r?\n|$)/iu;

export class CommunityWikiStageError extends Error {}

const escapeHtml = value => String(value)
  .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
const sha256 = value => createHash('sha256').update(value).digest('hex');

function safeHref(value) {
  const href = String(value || '').trim();
  return /^(?:https?:\/\/|\/|#)/i.test(href) ? href : '';
}

function headingId(value) {
  return String(value).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80) || 'section';
}

export function communityWikiReportHref(pageSlug) {
  if (!SAFE_SLUG.test(pageSlug || '')) throw new CommunityWikiStageError('Invalid Community Wiki report slug.');
  const pagePath = `/wiki/${pageSlug}.html`;
  return `/my-moonboy.html?bug_page=${encodeURIComponent(pagePath)}#mm-bug-report`;
}

function assistantPanel(memberSlug, assistant, mascot) {
  const name = assistant.toUpperCase();
  return `<details class="community-wiki-assistant" data-community-wiki-assistant="${memberSlug}" hidden>
  <summary>Ask ${name} about this world</summary>
  ${mascot ? `<img class="community-wiki-mascot" src="${escapeHtml(mascot)}" alt="" loading="lazy" decoding="async">` : ''}
  <form>
    <label for="community-wiki-assistant-question">Question about the published pages</label>
    <textarea name="question" id="community-wiki-assistant-question" rows="2" minlength="2" maxlength="600" required></textarea>
    <button type="submit">Ask</button>
  </form>
  <div role="status" aria-live="polite"></div>
  <ul aria-label="Wiki sources"></ul>
</details>`;
}

function assistantSettings(profile, assetUrls) {
  const directive = ASSISTANT_DIRECTIVE.exec(profile);
  if (!directive) return { profile };
  const assistant = directive[2].toLowerCase() === 'sparky' ? 'sparky' : 'swarmsy';
  const remaining = profile.slice(directive[0].length);
  const mascotDirective = MASCOT_DIRECTIVE.exec(remaining);
  const mascot = mascotDirective ? assetUrls.get(mascotDirective[1].trim()) : '';
  if (mascotDirective && !mascot) {
    throw new CommunityWikiStageError('Wiki mascot must match an approved runtime WebP in the member assets folder.');
  }
  return { assistant, mascot, profile: directive[1] + remaining.slice(mascotDirective?.[0].length ?? 0) };
}

function renderInline(value, assetUrls) {
  const source = String(value || '');
  const token = /!\[([^\]\r\n]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)|\[([^\]\r\n]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)|`([^`\r\n]+)`|\*\*([^*\r\n]+)\*\*|\*([^*\r\n]+)\*/g;
  let html = '';
  let cursor = 0;
  for (const match of source.matchAll(token)) {
    html += escapeHtml(source.slice(cursor, match.index));
    if (match[1] !== undefined) {
      const src = assetUrls.get(match[2]);
      html += src ? `<img src="${escapeHtml(src)}" alt="${escapeHtml(match[1])}" loading="lazy" decoding="async">`
        : escapeHtml(match[1]);
    } else if (match[3] !== undefined) {
      const href = safeHref(match[4]);
      html += href ? `<a href="${escapeHtml(href)}">${escapeHtml(match[3])}</a>` : escapeHtml(match[3]);
    } else if (match[5] !== undefined) html += `<code>${escapeHtml(match[5])}</code>`;
    else if (match[6] !== undefined) html += `<strong>${escapeHtml(match[6])}</strong>`;
    else html += `<em>${escapeHtml(match[7])}</em>`;
    cursor = match.index + match[0].length;
  }
  return html + escapeHtml(source.slice(cursor));
}

export function renderCommunityMarkdown(markdown, assetUrls = new Map()) {
  if (typeof markdown !== 'string' || markdown.length < 1 || markdown.length > 65_536 || /<[^>]*>/.test(markdown)) {
    throw new CommunityWikiStageError('Community Markdown is empty, too large, or contains raw HTML.');
  }
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const html = [];
  let index = 0;
  let skippedTitle = false;
  while (index < lines.length) {
    const line = lines[index];
    if (!line.trim()) { index += 1; continue; }
    const heading = /^(#{1,6})\s+(.+)$/.exec(line);
    if (heading) {
      if (heading[1].length === 1 && !skippedTitle) skippedTitle = true;
      else {
        const level = Math.max(2, Math.min(6, heading[1].length));
        html.push(`<h${level} id="${headingId(heading[2])}">${renderInline(heading[2], assetUrls)}</h${level}>`);
      }
      index += 1;
      continue;
    }
    const image = /^!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)\s*$/.exec(line.trim());
    if (image) {
      const src = assetUrls.get(image[2]);
      if (!src) throw new CommunityWikiStageError(`Markdown references an unapproved asset: ${image[2]}`);
      html.push(`<figure class="community-wiki-media"><img src="${escapeHtml(src)}" alt="${escapeHtml(image[1])}" loading="lazy" decoding="async"><figcaption>${escapeHtml(image[1] || 'Community artwork')}</figcaption></figure>`);
      index += 1;
      continue;
    }
    if (/^```/.test(line)) {
      const language = line.slice(3).trim();
      const code = [];
      index += 1;
      while (index < lines.length && !/^```\s*$/.test(lines[index])) code.push(lines[index++]);
      if (index >= lines.length) throw new CommunityWikiStageError('Unclosed Markdown code fence.');
      index += 1;
      html.push(`<pre><code${language ? ` class="language-${escapeHtml(language.replace(/[^a-z0-9_-]/gi, ''))}"` : ''}>${escapeHtml(code.join('\n'))}</code></pre>`);
      continue;
    }
    if (/^\s*[-*+]\s+/.test(line)) {
      const items = [];
      while (index < lines.length && /^\s*[-*+]\s+/.test(lines[index])) {
        items.push(lines[index++].replace(/^\s*[-*+]\s+/, ''));
      }
      html.push(`<ul>${items.map(item => `<li>${renderInline(item, assetUrls)}</li>`).join('')}</ul>`);
      continue;
    }
    if (/^\s*\d+[.)]\s+/.test(line)) {
      const items = [];
      while (index < lines.length && /^\s*\d+[.)]\s+/.test(lines[index])) {
        items.push(lines[index++].replace(/^\s*\d+[.)]\s+/, ''));
      }
      html.push(`<ol>${items.map(item => `<li>${renderInline(item, assetUrls)}</li>`).join('')}</ol>`);
      continue;
    }
    if (/^>\s?/.test(line)) {
      const quote = [];
      while (index < lines.length && /^>\s?/.test(lines[index])) quote.push(lines[index++].replace(/^>\s?/, ''));
      html.push(`<blockquote><p>${renderInline(quote.join(' '), assetUrls)}</p></blockquote>`);
      continue;
    }
    const paragraph = [];
    while (index < lines.length && lines[index].trim()
      && !/^(?:#{1,6}\s+|```|\s*[-*+]\s+|\s*\d+[.)]\s+|>\s?)/.test(lines[index])) {
      paragraph.push(lines[index++].trim());
    }
    html.push(`<p>${renderInline(paragraph.join(' '), assetUrls)}</p>`);
  }
  return html.join('\n');
}

function validateBundleShape(bundle) {
  const member = bundle?.member;
  const source = bundle?.source;
  if (bundle?.type !== 'community_wiki_bundle_v1' || !SOURCE_REPOSITORIES.has(source?.repository)
      || !/^[a-f0-9]{40}$/.test(source?.commit_sha || '') || !SAFE_SLUG.test(member?.slug || '')
      || source.member_dir !== `community-wikis/${member.slug}` || !Array.isArray(bundle.pages)
      || bundle.pages.length !== 5 || !Array.isArray(bundle.asset_manifest) || bundle.asset_manifest.length > 30) {
    throw new CommunityWikiStageError('Invalid Community Wiki bundle envelope.');
  }
  for (const [index, kind] of KINDS.entries()) {
    const page = bundle.pages[index];
    const slug = kind === 'profile' ? member.slug : `${member.slug}-${kind}`;
    const expectedLinks = new Set(KINDS.map(linkKind =>
      `/wiki/${linkKind === 'profile' ? member.slug : `${member.slug}-${linkKind}`}.html`));
    if (page?.page_kind !== kind || page.slug !== slug || page.source_path !== `${source.member_dir}/${kind}.md`
        || !HASH.test(page.source_sha256 || '') || page.community_authored !== true
        || page.canonical_status !== 'community_authored_non_canon'
        || !Array.isArray(page.links) || page.links.length !== 5
        || new Set(page.links.map(link => link?.url)).size !== 5
        || page.links.some(link => !expectedLinks.has(link?.url))) {
      throw new CommunityWikiStageError(`Invalid Community Wiki page at index ${index}.`);
    }
  }
}

async function sourceBytes(bundle, sourcePath, sourceRoot) {
  if (sourceRoot) return fs.readFileSync(path.join(sourceRoot, sourcePath));
  const url = `https://raw.githubusercontent.com/${bundle.source.repository}/${bundle.source.commit_sha}/${sourcePath}`;
  const response = await fetch(url, { redirect: 'error' });
  if (!response.ok) throw new CommunityWikiStageError(`Could not fetch commit-pinned source: ${sourcePath}`);
  return Buffer.from(await response.arrayBuffer());
}

export async function stageCommunityWikiBundle(bundle, { rootDir = ROOT, sourceRoot = '' } = {}) {
  validateBundleShape(bundle);
  const memberSlug = bundle.member.slug;
  let sourceRegistry;
  try {
    sourceRegistry = JSON.parse((await sourceBytes(bundle, 'community-wikis/registry.json', sourceRoot)).toString('utf8'));
  } catch (error) {
    throw new CommunityWikiStageError(`Could not verify the commit-pinned Community Wiki registry: ${error.message}`);
  }
  const registered = Array.isArray(sourceRegistry?.members) && sourceRegistry.members.find(item =>
    item?.slug === memberSlug && item?.active === true
    && item?.source_dir === bundle.source.member_dir
    && String(item?.github_login || '').toLowerCase() === String(bundle.member.github_login || '').toLowerCase());
  if (!registered) throw new CommunityWikiStageError('The bundle member is not active in its commit-pinned source registry.');

  const registryPath = path.join(rootDir, COMMUNITY_REGISTRY);
  let websiteRegistry = { version: 1, members: [] };
  if (fs.existsSync(registryPath)) websiteRegistry = JSON.parse(fs.readFileSync(registryPath, 'utf8'));
  if (websiteRegistry?.version !== 1 || !Array.isArray(websiteRegistry.members)) {
    throw new CommunityWikiStageError('The website Community Wiki registry is malformed.');
  }
  const existingMember = websiteRegistry.members.find(item => item?.slug === memberSlug);
  if (existingMember && String(existingMember.github_login || '').toLowerCase()
      !== String(bundle.member.github_login || '').toLowerCase()) {
    throw new CommunityWikiStageError('The website member slug already belongs to another GitHub login.');
  }
  const ownedPages = new Set(existingMember?.pages || []);
  for (const page of bundle.pages) {
    const target = path.join(rootDir, 'wiki', `${page.slug}.html`);
    const otherOwner = websiteRegistry.members.find(item => item?.slug !== memberSlug
      && Array.isArray(item?.pages) && item.pages.includes(page.slug));
    if (otherOwner || (fs.existsSync(target) && !ownedPages.has(page.slug))) {
      throw new CommunityWikiStageError(`Community Wiki route collides with an existing website page: ${page.slug}`);
    }
  }

  const totalAssetBytes = bundle.asset_manifest.reduce((total, asset) => total + Number(asset?.bytes || 0), 0);
  if (totalAssetBytes > 40 * 1024 * 1024) throw new CommunityWikiStageError('Community asset manifest exceeds 40 MiB.');
  const publicSource = bundle.source.repository === PUBLIC_SOURCE_REPOSITORY;
  const assetDirectory = publicSource ? null : path.join(rootDir, 'images', 'community-wikis', memberSlug);
  if (assetDirectory) fs.mkdirSync(assetDirectory, { recursive: true });
  const assetUrls = new Map();
  const expectedAssetNames = new Set();

  for (const asset of bundle.asset_manifest) {
    const name = path.posix.basename(asset.source_path);
    if (!SAFE_ASSET.test(name) || asset.source_path !== `${bundle.source.member_dir}/assets/${name}`
        || !HASH.test(asset.sha256 || '')
        || (publicSource && (!name.endsWith('-runtime.webp') || asset.mime_type !== 'image/webp'))) throw new CommunityWikiStageError(`Invalid asset path: ${asset.source_path}`);
    const bytes = await sourceBytes(bundle, asset.source_path, sourceRoot);
    if (bytes.length !== asset.bytes || sha256(bytes) !== asset.sha256) {
      throw new CommunityWikiStageError(`Asset does not match its commit-pinned manifest: ${asset.source_path}`);
    }
    if (assetDirectory) {
      fs.writeFileSync(path.join(assetDirectory, name), bytes);
      expectedAssetNames.add(name);
      assetUrls.set(`assets/${name}`, `/images/community-wikis/${memberSlug}/${name}`);
    } else {
      assetUrls.set(`assets/${name}`, `https://raw.githubusercontent.com/${PUBLIC_SOURCE_REPOSITORY}/${bundle.source.commit_sha}/${asset.source_path}`);
    }
  }
  if (assetDirectory) {
    for (const name of fs.readdirSync(assetDirectory)) {
      const target = path.join(assetDirectory, name);
      if (!expectedAssetNames.has(name) && fs.statSync(target).isFile()) fs.unlinkSync(target);
    }
  }

  const settings = publicSource && existingMember?.active !== false
    ? assistantSettings(bundle.pages[0].content_md, assetUrls) : { profile: bundle.pages[0].content_md };
  const { assistant } = settings;
  const written = [];
  for (const page of bundle.pages) {
    const source = await sourceBytes(bundle, page.source_path, sourceRoot);
    if (sha256(source) !== page.source_sha256 || source.toString('utf8') !== page.content_md) {
      throw new CommunityWikiStageError(`Page does not match its commit-pinned source: ${page.source_path}`);
    }
    const nav = `<nav class="community-wiki-nav" aria-label="Community Wiki pages">${page.links
      .map(link => `<a href="${escapeHtml(link.url)}">${escapeHtml(link.label)}</a>`).join('')}</nav>`;
    const report = publicSource
      ? '<aside class="community-wiki-report">Flag problems with this Community Wiki page in the <a href="https://t.me/gkniftyheads">main GKniftyHEADS Telegram chat</a>.</aside>'
      : `<aside class="community-wiki-report"><strong>Problem with this page?</strong> <a href="${escapeHtml(communityWikiReportHref(page.slug))}">Open the verified bug form</a>. My Moonboy identifies this page and sends the report through the existing Brain case system.</aside>`;
    const articleHtml = [
      '<aside class="community-wiki-notice"><strong>Community-authored page.</strong> This member page is non-canon and belongs to its GitHub creator.</aside>',
      nav,
      `<section class="community-wiki-body" data-community-wiki-owner="${escapeHtml(bundle.member.github_login)}">${renderCommunityMarkdown(
        page.page_kind === 'profile' ? settings.profile : page.content_md, assetUrls
      )}</section>`,
      nav,
      assistant ? assistantPanel(memberSlug, assistant, settings.mascot) : '',
      report,
    ].join('\n');
    const target = path.join(rootDir, 'wiki', `${page.slug}.html`);
    const existing = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : '';
    let html = renderPageFromTemplate({
      slug: page.slug, title: page.title, description: page.description, category: 'Community',
      publish_mode: 'middle_content_only', article_html: articleHtml,
      citations: [`Community source: ${bundle.source.repository}@${bundle.source.commit_sha}`],
      source_refs: [], see_also: page.links,
    }, rootDir, existing);
    if (assistant) {
      html = html.replace('</head>', '  <link rel="stylesheet" href="/css/community-wiki-assistant.css">\n</head>')
        .replace('</body>', '<script data-cfasync="false" src="/js/community-wiki-assistant.js" defer></script>\n</body>');
    }
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, html);
    written.push(path.relative(rootDir, target).split(path.sep).join('/'));
  }
  const entry = {
    github_login: bundle.member.github_login,
    slug: memberSlug,
    source_repository: bundle.source.repository,
    source_commit_sha: bundle.source.commit_sha,
    pages: bundle.pages.map(page => page.slug),
    canonical_status: 'community_authored_non_canon',
    ...(assistant ? { assistant } : {}),
    ...(existingMember?.active === false ? { active: false } : {}),
  };
  websiteRegistry.members = websiteRegistry.members.filter(item => item?.slug !== memberSlug);
  websiteRegistry.members.push(entry);
  websiteRegistry.members.sort((left, right) => left.slug.localeCompare(right.slug));
  fs.mkdirSync(path.dirname(registryPath), { recursive: true });
  fs.writeFileSync(registryPath, JSON.stringify(websiteRegistry, null, 2) + '\n');
  return { pages: written, assetDirectory: assetDirectory ? path.relative(rootDir, assetDirectory).split(path.sep).join('/') : null };
}

async function main(argv) {
  const args = [...argv];
  const bundlePath = args.shift();
  let sourceRoot = '';
  if (args[0] === '--source-root' && args[1]) sourceRoot = path.resolve(args[1]);
  if (!bundlePath || args.length > (sourceRoot ? 2 : 0)) {
    throw new CommunityWikiStageError('Usage: stage-community-wiki-bundle.mjs <bundle.json> [--source-root <repo>]');
  }
  const bundle = JSON.parse(fs.readFileSync(path.resolve(bundlePath), 'utf8'));
  const result = await stageCommunityWikiBundle(bundle, { rootDir: process.cwd(), sourceRoot });
  console.log(`Staged ${result.pages.length} Community Wiki pages from ${bundle.bundle_id}.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
