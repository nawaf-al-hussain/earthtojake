# Deployments — what serves what, and why the Vercel checks fail on this branch

Written 2026-12-18 after investigating the failed status contexts on
`foundation/agent-onboarding` @ `22710d1` (`Vercel – prototype`,
`Vercel – output`, both `failure`). Evidence is from the GitHub commits
API (statuses + check-runs) and the trees of both lines; the Vercel
dashboard itself was not accessible without an owner login.

## The three deployment paths, distinguished

| Path | What it is | Where it lives | State on 2026-12-18 |
| --- | --- | --- | --- |
| **Legacy prototype deployment** | Two Vercel projects, `prototype` and `output` (account `nawaf-al-hussains-projects`), built for the legacy prototype line: `prototype/vercel.json` on `main` declares framework `vite`, `buildCommand: npm run build && node scripts/stamp_bundle_version.mjs`, `outputDirectory: dist`, headers for `/scene.glb` — a world with a prebuilt scene committed to the repo, no asset gate | `main` (`.vercelignore`, `prototype/vercel.json`, `scripts/wait_vercel.py`) | **Green on `main`** (`6993a8a`: both contexts `success`); **red on every foundation push** (preview deployments fire on all branches and the build cannot succeed there) |
| **Source-foundation build** | The foundation branch's own build chain: `npm ci` → `npm run sound` → `npm run pack` → `vite build` (modes production/test/capture/edge), gated on `out/pack.bin` + audio; validated where assets allow | `foundation/agent-onboarding` | Sound green; pack blocked on the licensed rig; Node suite 1058/1058; details in `PRODUCTION-BUILD.md` |
| **Actual production deployment (foundation intent)** | Cloudflare Worker + assets: `npm run edge` → `npx wrangler@4.173.1 deploy` per `wrangler.jsonc` (`CROWD_ROOM` DO, `PLAY` D1, `CROWD` kill switch). Vercel is **not** part of this path | `wrangler.jsonc`, `worker/`, README "Deploy" | **Deployed 2026-12-18 (update):** <https://swing.ghostcity-mp.workers.dev> — owner-supplied Cloudflare API token, owner's account (`swing-play` D1 as committed). Build inputs: `Carla.glb` = legacy `main`'s committed `extracted/scene-uncompressed.glb`; Tam/Nia = `scripts/person.py` + MPFB 2 CC0 data; Spider-Man = the owner's archive (as always, never committed). Live checks green: `/` 200, `/crowd` "on", `/scene/*` POST handshake (400 on a bad key, as designed); Spider-Man and Tam each verified rendering in headless Chromium against the URL. Two WebGL pages at once outlast the sandbox GPU (context loss), so the both-in-one-view screenshot awaits a real GPU; the crowd wire itself was verified from a script (welcome/frames/census correct) |

## Why the checks fail on foundation pushes (mechanism)

The two Vercel projects auto-build every branch push. On foundation
branches they cannot succeed for two independent reasons, either of which
is fatal:

1. The legacy layout they were configured for does not exist here —
   foundation has no `prototype/` directory and no root `vercel.json`
   (`git ls-tree` over the branch: only `.github/FUNDING.yml` and
   `wrangler.jsonc` outside source/docs).
2. Whatever Vite build they trigger hits the foundation's config-load
   gate: `Error: Run npm run pack to prepare the scene.` — the same wall
   documented in `PRODUCTION-BUILD.md` (and Vercel has no licensed
   character assets either).

So the red X's are **obsolete legacy pipelines firing on a branch they
were never designed to gate — not a defect in the foundation code.**
Per the Phase 3.1 brief, no production deployment configuration was
changed to make them green.

## What only the owner can do (optional, when convenient)

- Read the exact build logs (need a Vercel login):
  prototype: `https://vercel.com/nawaf-al-hussains-projects/prototype/CrAcWJjSbY7Q6nbRPKTFRMzek3Hb`
  output: `https://vercel.com/nawaf-al-hussains-projects/output/6hkio5JVUsk84tz3pRuiva4ttkkx`
- If the noise is unwanted: in the Vercel dashboard, either disconnect the
  two projects from the GitHub repo or restrict their Git branches to
  `main` — dashboard-side, no repo change.
- The real release gate remains the Cloudflare path; Phase 4 of
  `docs/migration/MIGRATION-PLAN.md` covers the pre-cutover checklist.

## Security note (act on this one)

The legacy `main` tree commits a **plaintext Vercel API token** inside
`scripts/wait_vercel.py` (a commit-time helper; value deliberately not
reproduced here). The foundation branch contains no such file and its
source was verified secret-free. Recommendation: revoke that token in the
Vercel account settings, then — if the legacy line is still wanted —
replace it with an environment variable. Do this before any other
deployment work; a leaked dashboard token outranks a red status badge.
