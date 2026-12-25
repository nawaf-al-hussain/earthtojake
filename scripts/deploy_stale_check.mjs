#!/usr/bin/env node
/**
 * deploy_stale_check.mjs — the live Worker must serve what the records say.
 *
 *     npm run deploy:check [-- --base https://swing.ghostcity-mp.workers.dev]
 *
 * Reads `lastDeploy` from the ```registry block in docs/agents/REGISTRY.md,
 * fetches the live page, and compares the served bundle name — and, when a
 * full sha256 is recorded, the bundle's actual bytes. Any mismatch exits 1:
 *
 *   STOP. Production is not what the last recorded deploy says it is —
 *   someone rolled back, hand-deployed, or deployed outside the process.
 *   Deploying now would clobber that state blind (the stale-pack and
 *   rollback regressions of December 2025). Investigate first, then
 *   re-land what the live change lost (ADR-002: a rollback re-lands what
 *   it loses), then deploy.
 *
 * `npm run deploy` chains this check BEFORE building, so a deploy from a
 * stale picture of production cannot start. After a deploy, update the
 * lastDeploy block (bundle name, sha256, worker version, date) and the
 * deploy record in docs/build/DEPLOYMENTS.md — the next check reads it.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REGISTRY = resolve(ROOT, 'docs/agents/REGISTRY.md');
const BASE = process.env.BASE || 'https://swing.ghostcity-mp.workers.dev';

const die = (code, lines) => {
  console.error('');
  for (const l of lines) console.error(`  ${l}`);
  console.error(`\nDEPLOY CHECK FAILED — exit ${code}. Do not deploy past this.`);
  process.exit(code);
};

const text = readFileSync(REGISTRY, 'utf8');
const block = text.match(/```registry\s*([\s\S]*?)```/);
if (!block) die(2, ['docs/agents/REGISTRY.md has no ```registry block — nothing to check against.']);
let data;
try {
  data = JSON.parse(block[1]);
} catch (e) {
  die(2, [`docs/agents/REGISTRY.md registry block does not parse: ${e.message}`]);
}
const ld = data.lastDeploy;
if (!ld || !ld.bundle) {
  die(2, [
    'the registry block has no lastDeploy entry.',
    'Record the current production state there first (bundle name, sha256, worker version, date) —',
    'copy it from the newest record in docs/build/DEPLOYMENTS.md.',
  ]);
}

console.log(`deploy:check — recorded: ${ld.bundle} (${ld.when || '?'}, worker ${ld.worker || '?'})`);
let page;
try {
  page = await (await fetch(BASE + '/', { headers: { 'cache-control': 'no-store' } })).text();
} catch (e) {
  die(2, [`could not reach ${BASE} (${e.message}) — the check never guesses.`]);
}
const served = page.match(/assets\/(index-[A-Za-z0-9_-]+\.js)/);
if (!served) die(2, [`the served page names no entry bundle — unexpected page at ${BASE}`]);

if (served[1] !== ld.bundle) {
  die(1, [
    `LIVE MISMATCH: production serves ${served[1]}, the records say ${ld.bundle}.`,
    'Someone changed production outside the recorded process (a rollback, a hand deploy).',
    'Investigate, re-land whatever that change lost onto main (ADR-002), record it,',
    'and only then deploy. Never clobber unknown production state.',
  ]);
}
console.log(`  bundle name matches: ${served[1]}`);

if (ld.sha256) {
  const bytes = Buffer.from(await (await fetch(`${BASE}/assets/${served[1]}`, { headers: { 'cache-control': 'no-store' } })).arrayBuffer());
  const sha = createHash('sha256').update(bytes).digest('hex');
  if (sha !== String(ld.sha256).toLowerCase()) {
    die(1, [
      `BYTE MISMATCH: ${served[1]} on production hashes ${sha.slice(0, 16)}…,`,
      `the registry recorded ${String(ld.sha256).toLowerCase().slice(0, 16)}….`,
      'Same name, different bytes — investigate before deploying.',
    ]);
  }
  console.log(`  bundle bytes match: sha256 ${sha.slice(0, 16)}… (${bytes.length.toLocaleString('en-US')} B)`);
} else {
  console.log('  (no sha256 recorded — name-only check; record the full hash next deploy)');
}
console.log('DEPLOY CHECK PASSED — production is what the records say. Safe to build and deploy.');
