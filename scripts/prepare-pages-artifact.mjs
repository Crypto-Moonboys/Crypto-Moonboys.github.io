#!/usr/bin/env node
import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { isEditorialOnlyPath, checkPublicDisclosure } from './public-canon-disclosure.mjs';
import { ensurePublishedCanonicals } from './seo-publish-canonicals.mjs';

import { publishDirectWikiLinks, publishWikiRelatedData } from './publish-direct-wiki-links.mjs';
import { publishWikiSearchIndex } from './publish-wiki-search-index.mjs';
import { publishBrainFeed } from './publish-brain-feed.mjs';
import { publishCommunityWikiDirectory } from './publish-community-wiki-directory.mjs';

const artifactDir = process.argv[2] || 'public-site';
const repoRoot = path.resolve('.');
const resolvedArtifactDir = path.resolve(artifactDir);
const filesystemRoot = path.parse(resolvedArtifactDir).root;
const PROTECTED_REPO_PATHS = ['.git', '.github'];

function isPathInside(parent, child) {
  const relative = path.relative(parent, child);
  return relative === '' || (!!relative && !relative.startsWith('..') && !path.isAbsolute(relative));
}

if (resolvedArtifactDir === repoRoot || resolvedArtifactDir === filesystemRoot) {
  throw new Error(`Refusing to use unsafe Pages artifact path: ${artifactDir}`);
}

if (!resolvedArtifactDir.startsWith(repoRoot + path.sep)) {
  throw new Error(`Refusing to use Pages artifact path outside repository: ${artifactDir}`);
}

for (const protectedPath of PROTECTED_REPO_PATHS) {
  const resolvedProtectedPath = path.join(repoRoot, protectedPath);
  if (isPathInside(resolvedProtectedPath, resolvedArtifactDir)) {
    throw new Error(`Refusing to use unsafe Pages artifact path: ${artifactDir}`);
  }
}

const ROOT_FILES = [
  '.nojekyll',
  'CNAME',
  'favicon.png',
  'robots.txt',
  'sitemap.xml',
  'index_stats.json',
  'sam-memory.json',
  'moonboy-canon-index.json',
];

const ROOT_PUBLIC_EXTENSIONS = new Set([
  '.html',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.svg',
  '.xml',
  '.txt',
]);

const PUBLIC_DIRECTORIES = [
  'SWARMSY-Ai',
  'about',
  'api',
  'art',
  'assets',
  'battle-chamber',
  'brand-canon',
  'categories',
  'css',
  'creator-studio',
  'data',
  'docs',
  'game',
  'games',
  'guides',
  'img',
  'js',
  'lib',
  'og-templates',
  'shared',
  'snapshots',
  'wiki',
];

// Original avatar layers are build inputs. The site reads the generated
// layers and thumbnails under img/avatar-builder.
const AVATAR_SOURCE_PATH = path.join('img', 'CRYPTO-MOONBOYS-OG-TRAITS');

const FORBIDDEN_ARTIFACT_PATHS = [
  AVATAR_SOURCE_PATH,
  'workers',
  'server',
  'scripts',
  'patches',
  '.github',
  'node_modules',
];

// Failed conditional writes can deliberately retain a detached inode beside
// its target for manual recovery. These private transaction directories must
// never become public merely because Pages recursively copies wiki/js/etc.
const PRIVATE_PUBLISH_RECOVERY_DIRECTORY_PATTERN =
  /^\..+\.(?:(?:forward|rollback)-[A-Za-z0-9]{6}|publish-\d+-\d+-[A-Za-z0-9]{6})$/u;

async function exists(filePath) {
  try {
    await stat(filePath);
    return true;
  } catch (error) {
    if (error && error.code === 'ENOENT') return false;
    throw error;
  }
}

function shouldCopyIntoArtifact(sourcePath) {
  const relativeSourcePath = path.relative(repoRoot, sourcePath);
  // This is the authoring scaffold used by the importer, not a public article.
  // Keep its indexable robots default in source for generated real pages.
  if (relativeSourcePath === '_article-template.html') return false;
  if (isEditorialOnlyPath(relativeSourcePath)) return false;
  if (isPathInside(AVATAR_SOURCE_PATH, relativeSourcePath)) return false;
  if (relativeSourcePath.startsWith('..') || path.isAbsolute(relativeSourcePath)) {
    return false;
  }

  const pathSegments = relativeSourcePath.split(path.sep);
  if (pathSegments.some((segment) =>
    PRIVATE_PUBLISH_RECOVERY_DIRECTORY_PATTERN.test(segment)
  )) {
    return false;
  }
  if (pathSegments.includes('test') || pathSegments.includes('tests')) {
    return false;
  }

  const lowerName = path.basename(sourcePath).toLowerCase();
  if (lowerName.includes('.test.') || lowerName.includes('.spec.')) {
    return false;
  }

  return true;
}

async function copyIfExists(source, target) {
  if (!(await exists(source))) return false;
  await mkdir(path.dirname(target), { recursive: true });
  await cp(source, target, {
    recursive: true,
    filter: shouldCopyIntoArtifact,
  });
  return true;
}

async function main() {
  await rm(resolvedArtifactDir, { recursive: true, force: true });
  await mkdir(resolvedArtifactDir, { recursive: true });

  const rootEntries = await readdir('.', { withFileTypes: true });
  for (const entry of rootEntries) {
    if (!entry.isFile()) continue;
    const extension = path.extname(entry.name).toLowerCase();
    if (ROOT_PUBLIC_EXTENSIONS.has(extension)) {
      await copyIfExists(entry.name, path.join(resolvedArtifactDir, entry.name));
    }
  }

  for (const file of ROOT_FILES) {
    await copyIfExists(file, path.join(resolvedArtifactDir, file));
  }

  for (const directory of PUBLIC_DIRECTORIES) {
    await copyIfExists(directory, path.join(resolvedArtifactDir, directory));
  }

  for (const forbiddenPath of FORBIDDEN_ARTIFACT_PATHS) {
    if (await exists(path.join(resolvedArtifactDir, forbiddenPath))) {
      throw new Error(`Forbidden path copied into Pages artifact: ${forbiddenPath}`);
    }
  }

  const requiredPaths = ['index.html', 'js', 'css', 'games', 'sam-memory.json'];
  for (const requiredPath of requiredPaths) {
    if (!(await exists(path.join(resolvedArtifactDir, requiredPath)))) {
      throw new Error(`Required Pages artifact path missing: ${requiredPath}`);
    }
  }

  // Repair sitemap-listed pages only in the deploy artifact. Do not mutate
  // protected wiki source files or conceal conflicting canonical/noindex rules.
  const seo = await ensurePublishedCanonicals(resolvedArtifactDir);
  console.log(`Pages SEO: ${seo.checked} sitemap URLs checked; ${seo.added} missing canonicals added; ${seo.present} already matched; ${seo.nftTitlesUpdated} duplicate NFT titles disambiguated.`);
  if (seo.warnings.length) {
    console.warn(`Pages SEO: ${seo.warnings.length} pages need editorial metadata review (nonblocking).`);
    for (const warning of seo.warnings.slice(0, 10)) {
      console.warn(warning.url + ': ' + warning.issues.join('; '));
    }
  }
  await publishDirectWikiLinks(resolvedArtifactDir);
  await publishWikiRelatedData(resolvedArtifactDir);
  await publishWikiSearchIndex(resolvedArtifactDir);
  await publishDashboardSummary(resolvedArtifactDir);
  await publishCommunityWikiDirectory(repoRoot, resolvedArtifactDir);
  await publishLeaderLoreSources(resolvedArtifactDir);
  const brain = await publishBrainFeed(resolvedArtifactDir);
  console.log(`Brain feed: ${brain.records.length} published records for ${brain.revision}.`);
  await verifyPublicDisclosure(resolvedArtifactDir);
  console.log(`Prepared GitHub Pages artifact: ${path.relative(repoRoot, resolvedArtifactDir)}`);
}

async function publishLeaderLoreSources(root) {
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  const routes = entries.filter(entry => entry.isFile()).map(entry =>
    '/' + path.relative(root, path.join(entry.parentPath, entry.name)).split(path.sep).join('/')
  ).filter(route => /^\/(?:[\w~-][\w.~-]*\/)*[\w~-][\w.~-]*\.(?:html|md)$/u.test(route)).sort();
  await writeFile(path.join(root, 'js', 'leader-lore-sources.json'), JSON.stringify(routes) + '\n');
}

async function publishDashboardSummary(root) {
  const filename = path.join(root, 'dashboard.html');
  if (!await exists(filename)) return;
  const html = await readFile(filename, 'utf8');
  const summaryPlaceholder = '<div id="dash-summary" aria-label="Summary metrics"></div>';
  if (!html.includes(summaryPlaceholder)) return;

  const [stats, gaps, drift] = await Promise.all(['site-stats', 'content-gaps', 'authority-drift']
    .map(async name => JSON.parse(await readFile(path.join(root, 'js', `${name}.json`), 'utf8'))));
  const payload = JSON.stringify({
    stats: {
      published_pages: stats.published_pages,
      indexed_pages: stats.indexed_pages,
      total_articles: stats.total_articles,
      nft_template_pages: stats.nft_template_pages,
      totalCategories: stats.totalCategories || stats.category_count,
    },
    gaps: { summary: {
      isolated_pages: gaps.summary?.isolated_pages,
      underlinked_targets: gaps.summary?.underlinked_targets,
    } },
    drift: { summary: { high_drift_count: drift.summary?.high_drift_count } },
  }).replace(/</gu, '\\u003c');
  const markup = `<script type="application/json" id="dashboard-summary-data">${payload}</script>`;
  await writeFile(filename, html.replace(summaryPlaceholder, () => summaryPlaceholder + '\n      ' + markup));
}

async function verifyPublicDisclosure(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const filename = path.join(directory, entry.name);
    if (entry.isDirectory()) await verifyPublicDisclosure(filename);
    else if (/\.(?:html|json|md|txt|js|xml)$/iu.test(entry.name)) {
      const relative = path.relative(resolvedArtifactDir, filename);
      const failures = checkPublicDisclosure(await readFile(filename, 'utf8'), relative);
      if (failures.length) throw new Error(failures.join('\n'));
    }
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
