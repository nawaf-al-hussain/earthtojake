#!/usr/bin/env node
// agent-context — offline onboarding report for coding agents.
//
// Prints live repository facts (branch, commit, tree status, remotes,
// scripts, adoption-registry counts, status) plus pointers into docs/.
// Every live fact is derived at run time; recorded facts (upstream
// baseline) come from docs/upstream/baseline.json and are labeled with
// their verified date. Network is optional: a short upstream ls-remote is
// attempted and its failure is reported, never fatal.
import {execFileSync} from 'node:child_process'
import {readFileSync, existsSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {dirname, join} from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
let out = []
const say = s => out.push(s)
const hr = (t = '') => say((t ? `── ${t} ` : '──') + '─'.repeat(Math.max(2, 62 - t.length)))

const git = (args, fallback = '') => {
  try {
    return execFileSync('git', args, {cwd: root, encoding: 'utf8', timeout: 5000}).trim()
  } catch { return fallback }
}
const read = (rel, fallback = null) => {
  try { return readFileSync(join(root, rel), 'utf8') } catch { return fallback }
}

hr('EarthToJake — agent context')
const now = new Date().toISOString().slice(0, 10)
say(`date: ${now}`)

hr('repository (live)')
const branch = git(['rev-parse', '--abbrev-ref', 'HEAD'], '(unknown)')
const commit = git(['rev-parse', 'HEAD'], '(unknown)')
const subject = git(['log', '-1', '--format=%s'], '')
say(`branch: ${branch}`)
say(`commit: ${commit.slice(0, 12)} ${subject.slice(0, 90)}`)
const status = git(['status', '--porcelain'])
if (status === '') say('working tree: clean')
else {
  say('working tree: DIRTY')
  say(status.split('\n').slice(0, 20).map(l => '  ' + l).join('\n'))
  if (status.split('\n').length > 20) say('  … (truncated)')
}
for (const line of git(['remote', '-v']).split('\n').filter(Boolean)) say(`remote: ${line}`)
const mainTipC = git(['rev-parse', 'origin/main'], '')
if (mainTipC) {
  const ab = git(['rev-list', '--left-right', '--count', 'HEAD...origin/main'], '?\t?')
  const parts = ab.split(/\s+/)
  const behind = parts[0] || '?'
  const ahead = parts[1] || '?'
  say(`mainline: origin/main @ ${mainTipC.slice(0, 12)} — this HEAD is ${ahead} ahead / ${behind} behind it`)
  if (branch !== 'main' && behind !== '0') say('  NOTE: behind the mainline — rebase onto origin/main before landing (ADR-002)')
} else say('origin/main unknown — run agent:preflight (it fetches)')

hr('live coordination (docs/agents/REGISTRY.md)')
const reg = read('docs/agents/REGISTRY.md', '')
const regBlock = reg.match(/```registry\s*([\s\S]*?)```/)
if (regBlock) {
  try {
    const r = JSON.parse(regBlock[1])
    const sessions = Array.isArray(r.sessions) ? r.sessions : []
    say(`schema: ${r.schema || '?'}   active sessions: ${sessions.length}`)
    for (const s of sessions) say(`  • ${s.agent} on ${s.branch} (${s.worktree || '?'}) since ${s.since || '?'} — scope: ${(s.scope || []).join(', ') || '<none>'}`)
    const ld = r.lastDeploy
    if (ld) say(`last deploy: ${ld.bundle} (${ld.when || '?'}, worker ${ld.worker || '?'}) — verify with npm run deploy:check`)
  } catch (e) { say(`registry block unreadable (${e.message}) — fix the JSON in docs/agents/REGISTRY.md`) }
} else say('no ```registry block in docs/agents/REGISTRY.md — coordination checks skipped')

hr('upstream baseline')
const baselineFile = read('docs/upstream/baseline.json')
if (baselineFile) {
  try {
    const b = JSON.parse(baselineFile)
    let fresh = ''
    try {
      execFileSync('git', ['ls-remote', 'https://github.com/earthtojake/swingverse.git', 'refs/heads/main'],
        {cwd: root, encoding: 'utf8', timeout: 4000})
      fresh = 'upstream reachable — re-check git log upstream/main for anything newer'
    } catch { fresh = 'NETWORK UNAVAILABLE — the recorded baseline may be stale' }
    say(`foundation sits on upstream: ${b.baseline.slice(0, 12)} (#112 line)`)
    say(`last known upstream head: ${b.lastKnownUpstreamHead.slice(0, 12)} (verified ${b.verifiedAt})`)
    say(fresh)
  } catch { say('baseline.json unreadable — see docs/upstream/UPSTREAM-POLICY.md') }
} else say('no docs/upstream/baseline.json recorded yet')

hr('package scripts (from package.json)')
const pkg = JSON.parse(read('package.json', '{}'))
for (const [k, v] of Object.entries(pkg.scripts ?? {})) say(`${k.padEnd(14)} ${v}`)
say(`engines: node ${pkg.engines?.node ?? '?'} (running ${process.version})`)

hr('architecture in one screen')
say(`bootstrap  src/main.js → render/ + game/play.js loop + crowd/ + sound/ + map/`)
say(`gameplay   src/game/ (motor modes: ground air swing wall vault swim jump land)`)
say(`multiplayer src/crowd/ — wire.js 21–29 B states @ RATE=20; room.js pure logic run by`)
say(`           worker/crowd.js (CrowdRoom DO) AND tools/crowd/server.mjs; trace.js`)
say(`           Hermite + event-exact replay + gravity/hold extrapolation; index.js`)
say(`           per-player delay 130–1400 ms; budget tiers; actors/figure/strands render`)
say(`backend    worker/index.js → /crowd*, /race/*, /courses/*, /play*, /vitals, /scene`)
say(`           D1 (PLAY/STATS), R2 archive (optional), Tally DO, CROWD=on/off kill switch`)

hr('constraints (short form — full: AGENTS.md, docs/agents/PARALLEL-WORK.md)')
say(`• shared contracts, do not change silently: wire.js, room.js, motor.js,`)
say(`  play.js, worker/index.js + *.sql, wrangler.jsonc, render lifecycle`)
say(`• one mainline (ADR-002): main is the only branch — stack on its fetched tip,`)
say(`  task/<topic> branches live only while their task runs; no side lines ever again`)
say(`• upstream = candidates, never wholesale: evaluate → registry → selective port`)
say(`• no force-push / branch deletion / history rewrite / default-branch change`)
say(`• generated outputs (out/, data/island/*.bin, share/) are tool-produced`)
say(`• never claim a test passed unless you ran it this session (docs/agents/TESTING.md)`)

hr('feature adoption (docs/upstream/FEATURE-ADOPTION.md)')
const registry = read('docs/upstream/FEATURE-ADOPTION.md', '')
if (registry) {
  const count = re => (registry.match(re) ?? []).length
  const rows = {
    'Adopted': count(/\bAdopted\b/g),
    'Modified': count(/\bModified\b/g),
    'Deferred': count(/\bDeferred\b/g),
    'Rejected': count(/\bRejected\b/g),
    'Not evaluated': count(/\bNot evaluated\b/g),
    'Partial': count(/\bPartial(?:ly)?\b/g),
  }
  for (const [k, n] of Object.entries(rows)) say(`${k.padEnd(14)} ${n} decision${n === 1 ? '' : 's'} recorded`)
} else say('registry not found')

hr('status & blockers (docs/STATUS.md, verbatim)')
const statusDoc = read('docs/STATUS.md')
if (statusDoc) {
  const body = statusDoc.replace(/^#.*$/m, '').trim()
  say(body.slice(0, 1400) + (body.length > 1400 ? '\n… (read docs/STATUS.md for the rest)' : ''))
} else say('docs/STATUS.md not found')

hr('onboarding documents')
for (const p of ['AGENTS.md', 'docs/START-HERE.md', 'docs/ARCHITECTURE.md', 'docs/DEVELOPMENT.md',
  'docs/agents/WORKFLOW.md', 'docs/agents/PARALLEL-WORK.md', 'docs/agents/TESTING.md',
  'docs/upstream/UPSTREAM-POLICY.md', 'docs/upstream/FEATURE-ADOPTION.md', 'docs/upstream/SYNC-LOG.md',
  'docs/migration/BRANCH-AUDIT.md', 'docs/migration/LEGACY-FEATURE-PARITY.md',
  'docs/migration/MIGRATION-PLAN.md', 'docs/decisions/ADR-001-source-foundation.md']) {
  say(`${existsSync(join(root, p)) ? '  ✓' : '  ✗ MISSING'} ${p}`)
}

say('')
console.log(out.join('\n'))
