#!/usr/bin/env node
/**
 * agent-fresh-session.mjs — start every session from a brand-new clone.
 *
 *     npm run agent:fresh-session -- --agent <domain> [--dir <path>]
 *
 * A fresh clone is the only context that cannot carry a previous session's
 * stale state (uncommitted leftovers, replayed history, drifted branches,
 * a rewind like the 2026-12-25 one that rolled a clone back to a days-old
 * tip). The command:
 *
 *   1. refuses to reuse an existing directory — every session gets a new one
 *   2. clones `main` fresh from origin (the one mainline, ADR-002;
 *      task branches are cut inside the fresh clone from main's tip)
 *   3. writes the AGENTS.md commit identity into the new clone's repo config
 *   4. runs agent:preflight in the fresh clone; you work there only if it exits 0
 *
 * Run it from your workspace root, NOT from inside another clone (a clone
 * made inside a worktree shows up as untracked noise). Keep the fresh clone
 * on persistent storage — container /tmp does not survive the session, and
 * a recycled sandbox is exactly when you want to start fresh again.
 */
import { spawnSync, execSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';

const THIS_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_URL = 'https://github.com/nawaf-al-hussain/earthtojake.git';
const WANT_NAME = 'nawaf-al-hussain';
const WANT_EMAIL = 'nawaf-al-hussain@users.noreply.github.com';

const argv = process.argv.slice(2);
const arg = (name) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && i + 1 < argv.length ? argv[i + 1] : undefined;
};
const fail = (msg) => {
  console.error(`fresh-session FAILED: ${msg}`);
  process.exit(3);
};

const agent = arg('agent') || process.env.ETJ_AGENT || '';
const branch = arg('branch') || 'main';
if (branch !== 'main') {
  console.log(`note: cloning "${branch}" — under the one-mainline policy most sessions clone main and cut a task/<topic> branch inside the fresh clone (ADR-002).`);
}

function sh(cmd, cwd = process.cwd()) {
  try {
    return execSync(cmd, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  } catch {
    return null;
  }
}

// origin URL: --repo flag > this clone's origin (if run inside one) > default
let url = arg('repo') || null;
if (!url) {
  const inside = sh('git rev-parse --is-inside-work-tree');
  if (inside === 'true' && existsSync(resolve(process.cwd(), '.git'))) {
    // only trust origin when run from the repo root, not a subdir of a clone
    url = sh('git remote get-url origin');
  }
  if (!url) url = DEFAULT_URL;
}
if (process.cwd() === THIS_ROOT) {
  fail(
    'refusing to clone inside the package directory — run from your workspace root ' +
      '(a nested clone shows up as untracked noise and confuses the next preflight)',
  );
}

const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
const dir = resolve(arg('dir') || `etj-fresh-${branch.replace(/\//g, '-')}-${stamp}`);
if (existsSync(dir)) {
  fail(`${dir} already exists — fresh sessions never reuse a directory. Remove it or pass --dir.`);
}

// the branch must exist on origin before we clone it
const heads = sh(`git ls-remote --heads ${url} refs/heads/${branch}`);
if (!heads) {
  const all = (sh(`git ls-remote --heads ${url}`) || '')
    .split('\n')
    .map((l) => l.split('\t')[1])
    .filter(Boolean)
    .slice(0, 12);
  fail(
    `branch "${branch}" not found on ${url}` +
      (all.length ? `\n  available branches:\n    ${all.join('\n    ')}` : ''),
  );
}

console.log(`fresh session: cloning ${branch} from ${url}`);
console.log(`  into ${dir}`);
const clone = spawnSync('git', ['clone', '--branch', branch, url, dir], { stdio: 'inherit' });
if (clone.status !== 0) fail('git clone failed — see output above');

// AGENTS.md identity, repo-locally, so preflight's identity gate passes in
// bare containers where global git config was never set.
spawnSync('git', ['config', 'user.name', WANT_NAME], { cwd: dir });
spawnSync('git', ['config', 'user.email', WANT_EMAIL], { cwd: dir });
console.log(`  identity set: ${WANT_NAME} <${WANT_EMAIL}>`);

console.log('running agent:preflight in the fresh clone …\n');
const preArgs = ['run', 'agent:preflight', '--', '--branch', branch];
if (agent) preArgs.push('--agent', agent);
const pre = spawnSync('npm', preArgs, { cwd: dir, stdio: 'inherit' });

if (pre.status === 0) {
  console.log(`\nFresh session ready: ${dir}`);
  console.log('Work ONLY in that directory. Re-run preflight there after every fetch, merge or rebase.');
} else {
  console.error('\nFresh clone created, but preflight FAILED — resolve it above before working.');
}
process.exit(pre.status ?? 1);
