#!/usr/bin/env node
/**
 * agent-preflight.mjs — mechanical fresh-context enforcement (EarthToJake).
 *
 * Run BEFORE any work in a session, and again after every `git fetch`,
 * pull, merge or rebase that touches your line:
 *
 *     npm run agent:preflight -- --agent <domain> [--branch <name>]
 *
 * And again right before landing, with the stricter landing mode:
 *
 *     npm run agent:preflight -- --agent <domain> --pre-land
 *
 * Hard-fails (never warns past) the states that let parallel agents undo
 * each other's work:
 *   exit 1  stale or dirty clone  — behind origin, unshared local commits,
 *           diverged (the stale-clone rewind pattern), a dirty worktree,
 *           or (with --pre-land) a task branch that stopped following the
 *           mainline
 *   exit 2  coordination failure  — another live session in the registry
 *           claims overlapping file scope, or your branch is owned by a
 *           different agent
 *   exit 3  environment failure   — no git/origin, fetch unreachable,
 *           commit identity misconfigured, agent:context broken
 *
 * Motivating incidents (docs/build/DEPLOYMENTS.md + docs/agents/FRESH-SESSION.md):
 * the 2026-12-22 stale-agent rewind and production clobber race; the
 * 2026-12-24/25 wall-run and TASM2 regressions (fixes lived on a line the
 * deploys never carried); the 2026-12-25 sandbox rewind that rolled the
 * clone back to a days-old tip hours after the owner called the
 * consolidation — rebuilt from origin in one command because the mainline
 * is always pushed. This script makes stale context unworkable instead of
 * merely discouraged.
 *
 * Design doc: docs/agents/FRESH-SESSION.md. Live ledger: docs/agents/REGISTRY.md.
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
const CLAIM_HOURS = 24;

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
const PRE_LAND = has('pre-land');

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

console.log(`agent:preflight — ${new Date().toISOString()}${PRE_LAND ? '  (pre-land mode)' : ''}`);

// --- 1. git repo ------------------------------------------------------------
if (!sh('git rev-parse --is-inside-work-tree')) {
  fail(EXIT.ENV, ['not a git work tree — run this inside a clone of earthtojake']);
}
const branch = BRANCH_ARG || sh('git rev-parse --abbrev-ref HEAD');
if (!branch || branch === 'HEAD') {
  fail(EXIT.ENV, ['detached HEAD — checkout main or your task branch first']);
}
const head = sh('git rev-parse HEAD');
console.log(`branch: ${branch}   head: ${head.slice(0, 8)}   agent: ${AGENT || '<none>'}`);

// Branch naming (docs/agents/PARALLEL-WORK.md): main, task/<topic>,
// upstream/<topic>, exp/<topic> — nothing else, no resurrected line names.
if (branch !== 'main' && !/^(task|upstream|exp)\//.test(branch)) {
  fail(EXIT.STALE, [
    `branch "${branch}" does not follow the branch policy (main | task/<topic> |`,
    'upstream/<topic> | exp/<topic> — ADR-002). Every long-lived line (mp-port,',
    'foundation/*, best, anim/*, …) was archived as a tag on 2026-12-25; never',
    'restart one. Cut a fresh task branch from main\'s tip.',
  ]);
}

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
  const fetched = sh('git fetch origin --prune --tags');
  if (fetched === null) {
    fail(EXIT.ENV, [
      'git fetch origin failed (network or credential problem).',
      'Preflight will not guess freshness against an origin it cannot see.',
      'Fix the remote access, or run with --offline for a read-only state check.',
    ]);
  }
}
const mainTip = sh('git rev-parse --verify origin/main');
if (!mainTip) {
  fail(EXIT.ENV, ['origin/main missing — the mainline must always exist on origin (ADR-002)']);
}

// --- 4. freshness matrix ----------------------------------------------------
if (branch === 'main') {
  if (head === mainTip) {
    note('fresh: HEAD == origin/main tip (the mainline)');
  } else {
    const base = sh('git merge-base HEAD origin/main');
    const isBehind = base !== null && base === head;
    const isAhead = base !== null && base === mainTip;
    if (isBehind) {
      const n = sh('git rev-list --count HEAD..origin/main');
      fail(EXIT.STALE, [
        `STALE CLONE: ${n} commit(s) behind origin/main.`,
        'Working from a stale snapshot is how agents undo each other.',
        'Fix:',
        '    git merge --ff-only origin/main',
        'then re-run preflight.',
      ]);
    }
    if (isAhead) {
      const n = sh('git rev-list --count origin/main..HEAD');
      const list = (sh('git log --oneline origin/main..HEAD') || '').split('\n').slice(0, 5);
      fail(EXIT.STALE, [
        `UNSHARED HISTORY: ${n} local commit(s) exist only in this clone:`,
        ...list.map((l) => `    ${l}`),
        'Push them to origin/main (only from the tip, preflighted) or move them to a',
        'task branch — never build on unshared history.',
      ]);
    }
    if (!isBehind && !isAhead) {
      const counts = sh('git rev-list --left-right --count HEAD...origin/main') || '?/?';
      fail(EXIT.STALE, [
        'DIVERGED: local main and origin/main share no clean line (ahead/behind: ' + counts + ').',
        'This is the stale-clone rewind pattern (it happened again on 2026-12-25).',
        'NEVER replay old commits over new work. Fix:',
        '    git fetch origin && git checkout -B main origin/main',
        '(your local-only commits, if any, were unshared history — re-land them properly).',
      ]);
    }
  }
} else {
  // task / upstream / exp branch: must be stacked on the mainline tip, and
  // (when it exists on origin) fresh against its own origin tip.
  const ownTip = sh(`git rev-parse --verify origin/${branch}`);
  if (ownTip) {
    if (ownTip === head) {
      note(`fresh: HEAD == origin/${branch} tip`);
    } else {
      const base = sh(`git merge-base HEAD origin/${branch}`);
      if (base === head) {
        const n = sh(`git rev-list --count HEAD..origin/${branch}`);
        fail(EXIT.STALE, [
          `STALE TASK BRANCH: ${n} commit(s) on origin/${branch} you do not have.`,
          'Fix: git merge --ff-only origin/' + branch + '  (or rebase), then re-run preflight.',
        ]);
      }
      if (base !== ownTip) {
        fail(EXIT.STALE, [
          `DIVERGED from origin/${branch} — never replay history over pushed work.`,
          'Recover: git fetch origin && git checkout -B ' + branch + ' origin/' + branch,
        ]);
      }
      if (base === ownTip && ownTip !== head) {
        note(`${sh(`git rev-list --count origin/${branch}..HEAD`)} unpushed commit(s) on ${branch} — push early`);
        if (PRE_LAND) {
          fail(EXIT.STALE, [`--pre-land: ${branch} has unpushed commits — push before landing on main.`]);
        }
      }
    }
  } else if (NEW_BRANCH) {
    note(`branch "${branch}" is not on origin yet (--new): push early`);
  } else if (PRE_LAND) {
    fail(EXIT.STALE, [
      `branch "${branch}" does not exist on origin at --pre-land time.`,
      'Push your task branch before landing it on main — unshared work cannot be reviewed or recovered.',
      'A genuinely new branch may re-run earlier checks with --new.',
    ]);
  } else {
    warn(`branch "${branch}" is not on origin yet — push early (--new silences the check at session start)`);
  }
  const baseMain = sh('git merge-base HEAD origin/main');
  if (baseMain !== mainTip) {
    const behind = sh('git rev-list --count HEAD..origin/main');
    const msg = [
      `NOT ON THE MAINLINE TIP: this branch is based ${behind} commit(s) behind origin/main.`,
      'Fixes landing on one line and missing another are the December-2025 failure mode (ADR-002).',
      'Fix: git fetch origin && git rebase origin/main   # then re-run covering tests',
    ];
    if (PRE_LAND) fail(EXIT.STALE, msg);
    else warn(msg.join('\n') + '\n  (warn only now; --pre-land hard-fails on this)');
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
      'rebases and deploys clobber. Commit to YOUR task branch, stash, or start',
      'a fresh session. First few:',
      ...trackedDirty.slice(0, 5).map((l) => `    ${l}`),
      'Explicit override (discouraged, logged): --allow-dirty',
    ]);
  }
}
if (untracked.length) {
  warn(`${untracked.length} untracked file(s) — harmless leftovers, but commit nothing outside your scope`);
}

// --- 6. registry: live sessions, scope conflicts ----------------------------
let registryParsed = false;
if (existsSync(REGISTRY)) {
  const text = readFileSync(REGISTRY, 'utf8');
  const block = text.match(/```registry\s*([\s\S]*?)```/);
  if (!block) {
    warn(`${REGISTRY} has no \`\`\`registry block — coordination checks skipped`);
  } else {
    try {
      const data = JSON.parse(block[1]);
      registryParsed = true;
      if (String(data.schema || '') !== 'etj.registry/2') {
        warn(`registry schema is "${data.schema}" — expected etj.registry/2`);
      }
      const sessions = Array.isArray(data.sessions) ? data.sessions : [];
      const mine = sessions.find((s) => s.branch === branch && (!AGENT || s.agent === AGENT));
      if (AGENT && !mine) {
        const msg = `no session entry for agent "${AGENT}" on "${branch}" — check in docs/agents/REGISTRY.md BEFORE your first commit`;
        if (PRE_LAND) fail(EXIT.COORD, [msg + ' (required at --pre-land).']);
        else warn(msg);
      }
      const now = Date.now();
      const norm = (p) => String(p || '').replace(/\/+$/, '');
      const overlaps = (a, b) => {
        const x = norm(a); const y = norm(b);
        return x === y || x.startsWith(y + '/') || y.startsWith(x + '/');
      };
      for (const s of sessions) {
        if (mine && s === mine) continue;
        if (AGENT && s.agent === AGENT) continue;
        const since = Date.parse(String(s.since || ''));
        const expired = Number.isFinite(since) && now - since > CLAIM_HOURS * 3600 * 1000;
        const theirScope = Array.isArray(s.scope) ? s.scope : [];
        const myScope = mine && Array.isArray(mine.scope) ? mine.scope : [];
        const clash = myScope.filter((p) => theirScope.some((q) => overlaps(p, q)));
        if (clash.length) {
          if (expired) {
            warn(`"${s.agent}" claims overlapping scope (${clash.join(', ')}) but the claim expired ` +
              `> ${CLAIM_HOURS}h ago — take it over with an append line in REGISTRY.md`);
          } else {
            fail(EXIT.COORD, [
              `SCOPE CONFLICT: "${s.agent}" (${s.branch || '?'}, since ${s.since || '?'}) claims`,
              `    ${(theirScope.slice(0, 6).join(', '))}`,
              `and you claim overlapping paths: ${clash.join(', ')}`,
              'Stop and coordinate per docs/agents/PARALLEL-WORK.md — the owner arbitrates.',
              'Never edit the same files as another live session; wait, split the scope,',
              'or take over an expired claim with an append line in REGISTRY.md.',
            ]);
          }
        }
        if (AGENT && s.branch === branch && s.agent !== AGENT && !expired) {
          fail(EXIT.COORD, [
            `BRANCH OWNED: "${branch}" is claimed by "${s.agent}" (since ${s.since || '?'}).`,
            'If ownership legitimately moved, the registry is updated FIRST (append, never rewrite).',
          ]);
        }
      }
      if (mine) note(`registry: session for ${AGENT || '?'} on ${branch} since ${mine.since || '?'}, scope ${((mine.scope || []).join(', ') || '<none>')}`);
      const ld = data.lastDeploy;
      if (ld && ld.bundle) note(`last deploy: ${ld.bundle} (${ld.when || '?'})`);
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
if (prev && prev.mainTip && prev.mainTip !== mainTip.slice(0, 12)) {
  note(`mainline moved since your last preflight in this clone (${prev.mainTip} → ${mainTip.slice(0, 12)})`);
}
const stamp = {
  time: new Date().toISOString(),
  agent: AGENT,
  branch,
  head: head.slice(0, 12),
  mainTip: mainTip.slice(0, 12),
  preLand: PRE_LAND,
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
console.log(PRE_LAND
  ? 'PRE-LAND CHECK PASSED — on the mainline tip, scope clear. Land it.'
  : 'PREFLIGHT PASSED — fresh context confirmed. Work only within your');
if (!PRE_LAND) console.log('registered scope; re-run preflight after every fetch, merge or rebase.');
process.exit(EXIT.OK);
