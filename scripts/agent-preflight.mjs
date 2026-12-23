#!/usr/bin/env node
/**
 * agent-preflight.mjs — mechanical fresh-context enforcement (EarthToJake).
 *
 * Run BEFORE any work in a session, and again after every `git fetch`,
 * pull or merge that touches your line:
 *
 *     npm run agent:preflight -- --agent <domain> [--branch <name>]
 *
 * Hard-fails (never warns past) the states that let parallel agents undo
 * each other's work:
 *   exit 1  stale or dirty clone  — behind origin, unshared local commits,
 *           diverged (the stale-clone rewind pattern), or a dirty worktree
 *   exit 2  coordination failure  — branch is merged/superseded/dormant in
 *           the registry, or owned by a different agent
 *   exit 3  environment failure   — no git/origin, fetch unreachable,
 *           commit identity misconfigured, agent:context broken
 *
 * Motivating incidents (docs/build/DEPLOYMENTS.md): the 2026-12-22
 * stale-agent sandbox rewind and the production clobber race. Both were
 * agents acting on stale context. This script makes stale context
 * unworkable instead of merely discouraged.
 *
 * Design doc: docs/agents/FRESH-SESSION.md
 */
import { execSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const EXIT = { OK: 0, STALE: 1, COORD: 2, ENV: 3 };
const REGISTRY = resolve(ROOT, 'docs/agents/REGISTRY.md');
const STAMP = resolve(ROOT, '.git/etj-session.json');
const WANT_NAME = 'nawaf-al-hussain';
const WANT_EMAIL = 'nawaf-al-hussain@users.noreply.github.com';

const argv = process.argv.slice(2);
const arg = (name) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && i + 1 < argv.length ? argv[i + 1] : undefined;
};
const has = (name) => argv.includes(`--${name}`);

const AGENT = arg('agent') || process.env.ETJ_AGENT || null;
const BRANCH_ARG = arg('branch') || null;
const ALLOW_DIRTY = has('allow-dirty');
const OFFLINE = has('offline');
const NEW_BRANCH = has('new');
const SKIP_CONTEXT = has('skip-context');

const note = (m) => console.log(`  ${m}`);
const warn = (m) => console.log(`  WARN: ${m}`);
const fail = (code, lines) => {
  console.error('');
  for (const l of lines) console.error(`  ${l}`);
  console.error(`\nPREFLIGHT FAILED — exit ${code}. Fix the state named above; do not work around it.`);
  process.exit(code);
};

function sh(cmd) {
  try {
    return execSync(cmd, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  } catch {
    return null;
  }
}

console.log(`agent:preflight — ${new Date().toISOString()}`);

// --- 1. git repo ------------------------------------------------------------
if (!sh('git rev-parse --is-inside-work-tree')) {
  fail(EXIT.ENV, ['not a git work tree — run this inside a clone of earthtojake']);
}
const branch = BRANCH_ARG || sh('git rev-parse --abbrev-ref HEAD');
if (!branch || branch === 'HEAD') {
  fail(EXIT.ENV, ['detached HEAD — checkout your assigned branch first']);
}
const head = sh('git rev-parse HEAD');
console.log(`branch: ${branch}   head: ${head.slice(0, 8)}   agent: ${AGENT || '<none>'}`);

// --- 2. commit identity (AGENTS.md "Committing" rule) -----------------------
const identName = (sh('git config user.name') || '').trim();
const identEmail = (sh('git config user.email') || '').trim();
if (identName !== WANT_NAME || identEmail !== WANT_EMAIL) {
  fail(EXIT.ENV, [
    `commit identity is misconfigured: user.name=${identName || '<unset>'} user.email=${identEmail || '<unset>'}`,
    `AGENTS.md requires author and committer to be "${WANT_NAME} <${WANT_EMAIL}>" on every branch.`,
    'Fix:',
    `    git config user.name "${WANT_NAME}"`,
    `    git config user.email "${WANT_EMAIL}"`,
    'then re-run preflight. Never override the identity with -c or env vars.',
  ]);
}

// --- 3. origin + fetch ------------------------------------------------------
const originUrl = sh('git remote get-url origin');
if (!originUrl) {
  fail(EXIT.ENV, ['no "origin" remote — every session clone must carry origin']);
}
if (OFFLINE) {
  warn('--offline: skipping git fetch; freshness judged against the LAST fetched origin state');
} else {
  const fetched = sh('git fetch origin --prune');
  if (fetched === null) {
    fail(EXIT.ENV, [
      'git fetch origin failed (network or credential problem).',
      'Preflight will not guess freshness against an origin it cannot see.',
      'Fix the remote access, or run with --offline for a read-only state check.',
    ]);
  }
}

// --- 4. freshness matrix ----------------------------------------------------
const originTip = sh(`git rev-parse --verify origin/${branch}`);
if (!originTip) {
  if (NEW_BRANCH) {
    note(`branch "${branch}" is not on origin yet (--new): freshness uncheckable — push early`);
  } else {
    fail(EXIT.STALE, [
      `branch "${branch}" does not exist on origin.`,
      'That means a stale clone, an unpushed branch, or a wrong name.',
      'Check: git ls-remote --heads origin | grep -F "' + branch + '"',
      'A genuinely new branch may re-run with --new (and must push early).',
    ]);
  }
}

if (originTip) {
  if (originTip === head) {
    note(`fresh: HEAD == origin/${branch} tip`);
  } else {
    const base = sh(`git merge-base HEAD origin/${branch}`);
    const isBehind = base !== null && base === head;
    const isAhead = base !== null && base === originTip;
    if (isBehind) {
      const n = sh(`git rev-list --count HEAD..origin/${branch}`);
      fail(EXIT.STALE, [
        `STALE CLONE: ${n} commit(s) behind origin/${branch}.`,
        'Working from a stale snapshot is how agents undo each other.',
        'Fix (pick one):',
        `    npm run agent:fresh-session -- --branch ${branch}${AGENT ? ` --agent ${AGENT}` : ''}`,
        `    git pull --ff-only origin ${branch}   # then re-run preflight`,
      ]);
    }
    if (isAhead) {
      const n = sh(`git rev-list --count origin/${branch}..HEAD`);
      const list = (sh(`git log --oneline origin/${branch}..HEAD`) || '').split('\n').slice(0, 5);
      fail(EXIT.STALE, [
        `UNSHARED HISTORY: ${n} local commit(s) exist only in this clone:`,
        ...list.map((l) => `    ${l}`),
        'Push them to origin/' + branch + ' or rebase — never build on unshared history.',
      ]);
    }
    if (!isBehind && !isAhead) {
      const counts = sh(`git rev-list --left-right --count HEAD...origin/${branch}`) || '?/?';
      fail(EXIT.STALE, [
        `DIVERGED: local HEAD and origin/${branch} share no clean line (ahead/behind: ${counts}).`,
        'This is the stale-clone rewind pattern — see docs/build/DEPLOYMENTS.md,',
        '2026-12-22: an old session reset its clone by replaying its own commits.',
        'NEVER replay old commits over new work. Fix:',
        `    npm run agent:fresh-session -- --branch ${branch}${AGENT ? ` --agent ${AGENT}` : ''}`,
      ]);
    }
  }
}

// --- 5. clean worktree ------------------------------------------------------
const status = sh('git status --porcelain') || '';
const lines = status ? status.split('\n').filter(Boolean) : [];
const trackedDirty = lines.filter((l) => !l.startsWith('??'));
const untracked = lines.filter((l) => l.startsWith('??'));
if (trackedDirty.length) {
  if (ALLOW_DIRTY) {
    warn(`--allow-dirty OVERRIDE: ${trackedDirty.length} modified/staged tracked file(s) — recorded in the session stamp`);
  } else {
    fail(EXIT.STALE, [
      `WORKTREE NOT CLEAN: ${trackedDirty.length} tracked file(s) modified or staged.`,
      'Uncommitted work is invisible to every other agent and is exactly what',
      'rebases and deploys clobber. Commit+push to YOUR branch, stash, or start',
      'a fresh session. First few:',
      ...trackedDirty.slice(0, 5).map((l) => `    ${l}`),
      'Explicit override (discouraged, logged): --allow-dirty',
    ]);
  }
}
if (untracked.length) {
  warn(`${untracked.length} untracked file(s) — harmless leftovers, but commit nothing outside your scope`);
}

// --- 6. registry: branch status + ownership ---------------------------------
let registryParsed = false;
if (existsSync(REGISTRY)) {
  const text = readFileSync(REGISTRY, 'utf8');
  const block = text.match(/```registry\s*([\s\S]*?)```/);
  if (!block) {
    warn(`${REGISTRY} has no \`\`\`registry block — ownership checks skipped on this branch`);
  } else {
    try {
      const data = JSON.parse(block[1]);
      registryParsed = true;
      const entry = (data.branches || []).find((b) => b.name === branch);
      if (!entry) {
        warn(`branch "${branch}" is not in the registry — check in docs/agents/REGISTRY.md BEFORE your first commit`);
      } else {
        const statusText = String(entry.status || '');
        const owner = String(entry.owner || '');
        if (/merged|superseded|dormant|frozen|archiv/i.test(statusText)) {
          fail(EXIT.COORD, [
            `branch "${branch}" has registry status "${statusText}" — it is not a working branch.`,
            'Start or claim a fresh branch and register it (AGENTS.md → Live coordination).',
          ]);
        }
        if (!AGENT) {
          warn('no --agent / ETJ_AGENT identity given — ownership cannot be enforced for this run');
        } else if (owner && owner !== AGENT && owner !== 'unassigned' && owner !== '-') {
          fail(EXIT.COORD, [
            `SCOPE CONFLICT: "${branch}" is owned by "${owner}"; you claim "${AGENT}".`,
            'Stop and coordinate per docs/agents/PARALLEL-WORK.md — the owner arbitrates.',
            'If ownership legitimately moved, the registry is updated FIRST (append, never rewrite).',
          ]);
        } else if (!owner || owner === 'unassigned' || owner === '-') {
          warn(`branch "${branch}" is unowned — claim it with a registry check-in before committing`);
        } else {
          note(`registry: owner=${owner}  status=${statusText}`);
        }
        if (/open pr/i.test(statusText)) {
          warn('branch carries an open PR — keep it rebased on its base and merge promptly');
        }
      }
    } catch (e) {
      warn(`registry block failed to parse (${e.message}) — fix the JSON in docs/agents/REGISTRY.md`);
    }
  }
} else {
  warn('docs/agents/REGISTRY.md missing on this branch — registry checks skipped here');
}

// --- 7. agent:context -------------------------------------------------------
if (SKIP_CONTEXT) {
  warn('--skip-context: agent:context not run (state checks only)');
} else {
  const ctx = spawnSync('npm', ['run', 'agent:context'], { cwd: ROOT, stdio: 'inherit' });
  if (ctx.status !== 0) {
    const hint = existsSync(resolve(ROOT, 'node_modules'))
      ? 'agent:context failed — fix the environment before working.'
      : 'agent:context failed — node_modules is missing: run `npm ci`, then re-run preflight.';
    fail(EXIT.ENV, [hint]);
  }
}

// --- 8. session stamp (forensics, not policy) -------------------------------
let prev = null;
try {
  prev = JSON.parse(readFileSync(STAMP, 'utf8'));
} catch {
  /* first preflight in this clone */
}
if (prev && prev.originTip && originTip && prev.originTip !== originTip.slice(0, 12)) {
  note(`origin moved since your last preflight in this clone (${prev.originTip} → ${originTip.slice(0, 12)})`);
}
const stamp = {
  time: new Date().toISOString(),
  agent: AGENT,
  branch,
  head: head.slice(0, 12),
  originTip: originTip ? originTip.slice(0, 12) : null,
  registryParsed,
  overrides: {
    allowDirty: ALLOW_DIRTY,
    offline: OFFLINE,
    newBranch: NEW_BRANCH,
    skipContext: SKIP_CONTEXT,
  },
};
try {
  writeFileSync(STAMP, JSON.stringify(stamp, null, 2) + '\n');
} catch {
  /* stamp is best-effort forensics */
}

console.log('');
console.log('PREFLIGHT PASSED — fresh context confirmed. Work only within your');
console.log('registered scope; re-run preflight after every fetch, pull or merge.');
process.exit(EXIT.OK);
