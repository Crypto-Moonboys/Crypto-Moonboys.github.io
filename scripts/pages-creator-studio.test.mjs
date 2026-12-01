import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
test('GitHub Pages artifact includes the browser-first Creator Studio', async () => {
  const source = await readFile(path.join(root, 'scripts/prepare-pages-artifact.mjs'), 'utf8');
  const allowlist = source.match(/const PUBLIC_DIRECTORIES = \[([\s\S]*?)\];/);
  assert.ok(allowlist, 'Pages artifact directory allowlist must exist');
  assert.match(allowlist[1], /['"]creator-studio['"]/, 'Creator Studio must be included in Pages deploy artifact');
  for (const filename of ['index.html', 'studio-core.js', 'studio-app.js', 'creator-memory.js']) {
    const p = path.join(root, 'creator-studio', filename);
    assert.ok((await stat(p)).isFile(), filename + ' must exist for publishing');
  }
});
