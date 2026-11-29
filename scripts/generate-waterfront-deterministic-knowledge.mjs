import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { publicDocument, publishedLoreText } from '../workers/moonboys-api/shared/published-lore-text.mjs';

const DEFAULT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUTPUT = 'js/waterfront-deterministic-knowledge.json';
const SITE = 'https://cryptomoonboys.com';

function entities(text) {
  const named = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', ndash: '–', mdash: '—' };
  return text.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (whole, code) => {
    if (!code.startsWith('#')) return named[code.toLowerCase()] ?? whole;
    const point = /^#x/i.test(code) ? Number.parseInt(code.slice(2), 16) : Number(code.slice(1));
    return point >= 32 && point <= 0x10ffff ? String.fromCodePoint(point) : ' ';
  });
}

function textOnly(value) {
  return entities(String(value ?? '').replace(/<!--[^]*?-->/g, '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function attribute(attributes, name) {
  return attributes.match(new RegExp(`\\b${name}=["']([^"']*)["']`, 'i'))?.[1] ?? '';
}

function pageContent(html) {
  return html.match(/<article\b[^>]*class=["'][^"']*\bwiki-content\b[^"']*["'][^>]*>([^]*?)<\/article>/i)?.[1]
    ?? html.match(/<main\b[^>]*>([^]*?)<\/main>/i)?.[1]
    ?? html.match(/<body\b[^>]*>([^]*?)<\/body>/i)?.[1]
    ?? '';
}

function pageTitle(html, fallback) {
  const h1 = html.match(/<h1\b[^>]*>([^]*?)<\/h1>/i)?.[1];
  const title = html.match(/<title\b[^>]*>([^]*?)<\/title>/i)?.[1];
  return textOnly(h1 || title || fallback).replace(/\s*[—|]\s*Crypto Moonboys(?: Wiki)?.*$/i, '').slice(0, 180);
}

function description(html) {
  const head = html.match(/<head\b[^>]*>([^]*?)<\/head>/i)?.[1] ?? '';
  for (const match of head.matchAll(/<meta\b([^>]*)>/gi)) {
    const name = attribute(match[1], 'name').toLowerCase();
    const property = attribute(match[1], 'property').toLowerCase();
    if (name === 'description' || property === 'og:description') return textOnly(attribute(match[1], 'content')).slice(0, 900);
  }
  return '';
}

function sections(html) {
  const result = [];
  const seen = new Set();
  for (const match of pageContent(html).matchAll(/<h([1-3])\b([^>]*)>([^]*?)<\/h\1>/gi)) {
    const title = textOnly(match[3]).slice(0, 180);
    if (!title || seen.has(title.toLowerCase())) continue;
    seen.add(title.toLowerCase());
    result.push({ id: textOnly(attribute(match[2], 'id')).slice(0, 180), title });
    if (result.length >= 100) break;
  }
  return result;
}

function routeFile(root, route) {
  const clean = route.split(/[?#]/, 1)[0];
  const relative = clean === '/' ? 'index.html' : clean.endsWith('/') ? clean.slice(1) + 'index.html' : clean.slice(1);
  if (!relative.endsWith('.html') || relative.includes('..')) return null;
  const file = resolve(root, relative);
  return file.startsWith(resolve(root) + '/') ? file : null;
}

function sitemapRoutes(xml) {
  const routes = [];
  for (const match of xml.matchAll(/<loc>([^<]+)<\/loc>/g)) {
    let url;
    try { url = new URL(entities(match[1])); } catch { continue; }
    if (url.origin !== SITE || !publicDocument(url.pathname)) continue;
    routes.push(url.pathname);
  }
  return routes;
}

function strings(values, limit, maxLength) {
  const result = [];
  const seen = new Set();
  for (const value of values ?? []) {
    const clean = textOnly(typeof value === 'string' ? value : value?.title).slice(0, maxLength);
    const key = clean.toLowerCase();
    if (!clean || seen.has(key)) continue;
    seen.add(key);
    result.push(clean);
    if (result.length >= limit) break;
  }
  return result;
}

export function buildWaterfrontKnowledgePack(root = DEFAULT_ROOT) {
  if (root instanceof URL) root = fileURLToPath(root);
  const index = JSON.parse(readFileSync(join(root, 'js/wiki-index.json'), 'utf8'));
  const indexByPath = new Map(index.map(record => [record.url, record]));
  const sitemap = readFileSync(join(root, 'sitemap.xml'), 'utf8');
  const routes = new Set([...sitemapRoutes(sitemap), ...indexByPath.keys()].filter(publicDocument));
  const records = [];

  for (const route of [...routes].sort()) {
    const file = routeFile(root, route);
    if (!file) continue;
    let html;
    try {
      html = readFileSync(file, 'utf8');
    } catch (error) {
      if (error?.code === 'ENOENT') {
        throw new Error(`Cannot generate deterministic knowledge: public route ${route} is missing ${file}`);
      }
      throw error;
    }
    if (!publishedLoreText(route, html).trim()) continue;
    const indexed = indexByPath.get(route);
    const title = String(indexed?.title || pageTitle(html, route)).slice(0, 180);
    if (!title) continue;
    const wiki = route.startsWith('/wiki/');
    records.push({
      path: route,
      title,
      description: String(indexed?.desc || description(html)).slice(0, 900),
      category: String(indexed?.category || (wiki ? 'wiki' : route.startsWith('/games/') ? 'game' : 'site')).slice(0, 80),
      authority: indexed?.rank_signals?.is_canonical ? 4 : wiki ? 2 : 1,
      aliases: strings(indexed?.aliases, 40, 160),
      tags: strings(indexed?.tags, 100, 120),
      sections: sections(html),
    });
  }

  const wikiRecords = records.filter(record => record.path.startsWith('/wiki/')).length;
  return {
    schema_version: 1,
    source: 'approved public sitemap, generated Wiki index and rendered public sections',
    record_count: records.length,
    wiki_record_count: wikiRecords,
    records,
  };
}

export function serializedWaterfrontKnowledgePack(root = DEFAULT_ROOT) {
  // Keep the generated asset compact: Workers read it as data and the
  // unminified form roughly doubles both Pages storage and transfer size.
  return JSON.stringify(buildWaterfrontKnowledgePack(root)) + '\n';
}

function main() {
  const check = process.argv.includes('--check');
  const output = join(DEFAULT_ROOT, OUTPUT);
  const generated = serializedWaterfrontKnowledgePack();
  if (check) {
    let current = '';
    try { current = readFileSync(output, 'utf8'); } catch { /* Report below. */ }
    if (current !== generated) {
      console.error(`${OUTPUT} is stale. Run node scripts/generate-waterfront-deterministic-knowledge.mjs.`);
      process.exitCode = 1;
      return;
    }
    console.log(`${OUTPUT} is current.`);
    return;
  }
  writeFileSync(output, generated);
  const pack = JSON.parse(generated);
  console.log(`Wrote ${OUTPUT}: ${pack.record_count} public pages (${pack.wiki_record_count} Wiki pages).`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
