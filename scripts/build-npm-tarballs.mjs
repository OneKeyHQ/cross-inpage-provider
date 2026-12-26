// Builds, tests and lints every package as the release always has, then packs
// each public package into <out-dir> with npm pack, which runs the same
// prepack, prepare and postpack scripts as npm publish. Run after yarn install
// and yarn bootstrap; the publish-npm-package build job and the /verify
// rehearsal both run it.
//
//   node scripts/build-npm-tarballs.mjs <out-dir>
//
// It writes the checked-out commit into each package.json as gitHead, because
// the tarballs may be published from a run of another commit, and copies the
// root LICENSE.md into packages without a license, as lerna publish did. Run it
// in a throwaway checkout.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import config from './npm-publish/config.mjs';

const root = resolve(fileURLToPath(import.meta.url), '../..');
const { positionals } = parseArgs({ allowPositionals: true });
if (positionals.length !== 1) throw new Error('Usage: build-npm-tarballs.mjs <out-dir>');
const out = resolve(positionals[0]);
mkdirSync(out, { recursive: true });

const run = (command, args, options = {}) =>
  execFileSync(command, args, { cwd: root, stdio: 'inherit', ...options });
// Only the build runs with NODE_ENV=production: yarn would skip devDependencies.
run('yarn', ['build'], { env: { ...process.env, NODE_ENV: 'production' } });
run('yarn', ['test']);
run('yarn', ['lint']);
run('yarn', ['lint:dist'], { cwd: join(root, 'packages/injected') });

const gitHead = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
for (const { name, manifestPath } of await config.workflows['publish-npm-package.yml'].packages(root)) {
  const path = join(root, manifestPath);
  const directory = dirname(path);
  const manifest = JSON.parse(readFileSync(path, 'utf8'));
  writeFileSync(path, `${JSON.stringify({ ...manifest, gitHead }, null, 2)}\n`);
  if (!readdirSync(directory).some((file) => /^licen[cs]e(\.|$)/i.test(file))) {
    copyFileSync(join(root, 'LICENSE.md'), join(directory, 'LICENSE.md'));
  }
  console.log(`Packing ${name}`);
  run('npm', ['pack', '--pack-destination', out], { cwd: directory });
}
