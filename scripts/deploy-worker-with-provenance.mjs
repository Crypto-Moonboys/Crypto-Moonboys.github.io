#!/usr/bin/env node

import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { normalizeD1StatementResult } from './verify-d1-production-migrations.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHA_RE = /^[0-9a-f]{40}$/i;
const PET_HOUSE_MIGRATION = '092_moonpet_house_layouts.sql';
const PET_FURNITURE_MIGRATION = '094_moonpet_home_furniture.sql';
const PET_GARDEN_MIGRATION = '095_moonpet_home_garden.sql';
const PET_ROOM_MIGRATION = '096_moonpet_home_rooms.sql';
const PET_ROOM_FURNITURE_MIGRATION = '097_moonpet_room_furniture.sql';

export const SUPPORTED_WORKERS = Object.freeze({
  'moonboys-api': 'workers/moonboys-api',
  leaderboard: 'workers/leaderboard',
  'anti-cheat': 'workers/anti-cheat',
});

export function buildWranglerDeployArgs(service, commitSha, { keepVars = false } = {}) {
  if (!SUPPORTED_WORKERS[service]) throw new Error(`Unsupported Worker: ${service}`);
  if (!SHA_RE.test(String(commitSha || ''))) throw new Error('Deployment commit must be a 40-character Git SHA');
  return [
    'wrangler',
    'deploy',
    ...(keepVars ? ['--keep-vars'] : []),
    '--tag',
    String(commitSha).toLowerCase(),
    '--message',
    `Deploy ${service} from ${String(commitSha).slice(0, 12)}`,
  ];
}

function quoteWindowsCommandArg(value) {
  const text = String(value);
  if (/["&|<>^]/.test(text)) {
    throw new Error(`Unsafe Windows command argument: ${text}`);
  }
  return /\s/.test(text) ? `"${text}"` : text;
}

/**
 * Build the cmd.exe invocation used for Windows batch shims such as npx.cmd.
 *
 * cmd.exe /s /c requires the complete command to be enclosed in one outer
 * quote pair. windowsVerbatimArguments prevents Node from rewriting the inner
 * quotes around arguments containing spaces into backslash-escaped quotes,
 * which cmd.exe does not understand.
 */
export function buildWindowsCmdInvocation(executable, args, options = {}) {
  const command = options.comspec || process.env.ComSpec || 'cmd.exe';
  const commandLine = [executable, ...args]
    .map(quoteWindowsCommandArg)
    .join(' ');

  return {
    command,
    args: ['/d', '/s', '/c', `"${commandLine}"`],
    windowsVerbatimArguments: true,
  };
}

export function buildWranglerProcessInvocation(service, commitSha, options = {}) {
  const platform = options.platform || process.platform;
  const deployArgs = buildWranglerDeployArgs(service, commitSha, options);

  if (platform === 'win32') {
    return buildWindowsCmdInvocation('npx', deployArgs, options);
  }

  return {
    command: 'npx',
    args: deployArgs,
    windowsVerbatimArguments: false,
  };
}

export function buildWebhookSecretListInvocation(options = {}) {
  const args = ['wrangler', 'secret', 'list', '--format', 'json'];
  return (options.platform || process.platform) === 'win32'
    ? buildWindowsCmdInvocation('npx', args, options)
    : { command: 'npx', args, windowsVerbatimArguments: false };
}

export function requireTelegramWebhookSecret(secretListJson) {
  let secrets;
  try { secrets = JSON.parse(secretListJson); } catch { /* Fail closed below. */ }
  if (!Array.isArray(secrets) || !secrets.some((entry) => entry?.name === 'TELEGRAM_WEBHOOK_SECRET' && entry.type === 'secret_text')) {
    throw new Error('Production moonboys-api requires Cloudflare secret TELEGRAM_WEBHOOK_SECRET. Complete docs/telegram-webhook-security.md before deployment.');
  }
}

export function buildPetHouseMigrationCheckInvocation(options = {}) {
  const args = [
    'wrangler', 'd1', 'execute', 'wikicoms', '--remote',
    '--command', `SELECT name FROM d1_migrations WHERE name IN ('${PET_HOUSE_MIGRATION}','${PET_FURNITURE_MIGRATION}','${PET_GARDEN_MIGRATION}','${PET_ROOM_MIGRATION}','${PET_ROOM_FURNITURE_MIGRATION}')`,
    '--json',
  ];
  return (options.platform || process.platform) === 'win32'
    ? buildWindowsCmdInvocation('npx', args, options)
    : { command: 'npx', args, windowsVerbatimArguments: false };
}

export function requirePetHouseMigrationApplied(migrationQueryJson) {
  let payload;
  try {
    payload = JSON.parse(migrationQueryJson);
  } catch {
    throw new Error(`Could not verify production D1 migration ${PET_HOUSE_MIGRATION}`);
  }
  let statement;
  try {
    statement = normalizeD1StatementResult(payload);
  } catch {
    throw new Error(`Could not verify production D1 migration ${PET_HOUSE_MIGRATION}`);
  }
  for (const required of [PET_HOUSE_MIGRATION, PET_FURNITURE_MIGRATION, PET_GARDEN_MIGRATION, PET_ROOM_MIGRATION, PET_ROOM_FURNITURE_MIGRATION]) {
    if (!statement.results.some((row) => row?.name === required))
      throw new Error(`Production moonboys-api requires applied D1 migration ${required}. Apply it to remote wikicoms before deploying.`);
  }
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: options.cwd || ROOT,
    encoding: options.encoding || 'utf8',
    stdio: options.stdio || ['ignore', 'pipe', 'pipe'],
    windowsVerbatimArguments: options.windowsVerbatimArguments === true,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const detail = `${result.stdout || ''}${result.stderr || ''}`.trim();
    throw new Error(detail || `${command} exited with ${result.status}`);
  }
  return String(result.stdout || '').trim();
}

function git(args) {
  return run('git', args);
}

function assertDeployableCheckout(verifyAdvancedMain) {
  const branch = git(['branch', '--show-current']);
  if (branch !== 'main') {
    throw new Error(`Production Worker deploys must run from branch main; current branch is ${branch || 'detached HEAD'}`);
  }

  const dirty = git(['status', '--porcelain']);
  if (dirty) throw new Error('Production Worker deploys require a clean working tree');

  // Refresh the remote-tracking ref immediately before approval. Comparing
  // against a cached origin/main can otherwise certify and deploy stale code.
  git(['fetch', '--no-tags', 'origin', 'main:refs/remotes/origin/main']);

  const head = git(['rev-parse', 'HEAD']).toLowerCase();
  const originMain = git(['rev-parse', 'origin/main']).toLowerCase();
  if (head !== originMain) {
    if (!verifyAdvancedMain) {
      throw new Error('HEAD must exactly match the freshly fetched origin/main. Update the local main checkout before deploying.');
    }
    verifyAdvancedMain(head, originMain);
  }
  if (!SHA_RE.test(head)) throw new Error('Could not resolve a full deployment commit SHA');
  return head;
}

export function deployWorker(service, options = {}) {
  const workerPath = SUPPORTED_WORKERS[service];
  if (!workerPath) {
    throw new Error(`Usage: node scripts/deploy-worker-with-provenance.mjs <${Object.keys(SUPPORTED_WORKERS).join('|')}>`);
  }

  const commitSha = assertDeployableCheckout(service === 'moonboys-api' ? options.verifyAdvancedMain : undefined);
  if (service === 'moonboys-api') {
    // The Profile projection reads this table, so fail closed until production
    // D1 confirms that its migration has been applied.
    const migrationCheck = buildPetHouseMigrationCheckInvocation();
    requirePetHouseMigrationApplied(run(migrationCheck.command, migrationCheck.args, {
      cwd: path.join(ROOT, workerPath),
      windowsVerbatimArguments: migrationCheck.windowsVerbatimArguments,
    }));
    // Read names/types only; Cloudflare never returns secret values. A missing
    // binding or unavailable lookup must block deployment of the closed gate.
    const secretList = buildWebhookSecretListInvocation();
    requireTelegramWebhookSecret(run(secretList.command, secretList.args, {
      cwd: path.join(ROOT, workerPath),
      windowsVerbatimArguments: secretList.windowsVerbatimArguments,
    }));
  }
  const invocation = buildWranglerProcessInvocation(service, commitSha, options);

  console.log(`[worker-deploy] service=${service}`);
  console.log(`[worker-deploy] commit=${commitSha}`);
  console.log('[worker-deploy] Cloudflare version tag will equal the repository commit.');

  run(invocation.command, invocation.args, {
    cwd: path.join(ROOT, workerPath),
    stdio: 'inherit',
    windowsVerbatimArguments: invocation.windowsVerbatimArguments,
  });
}

const isCli = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isCli) {
  try {
    deployWorker(String(process.argv[2] || '').trim());
  } catch (error) {
    console.error(`[worker-deploy] ${error.message}`);
    process.exit(1);
  }
}
