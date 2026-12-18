# Contributing improvements upstream

Some EarthToJake work is generic and valuable to the original swingverse.
When that happens, keep it **out** of EarthToJake-specific branches and
submit it upstream as a clean, focused PR.

## What belongs upstream

- Bug fixes in code EarthToJake shares unchanged with upstream
  (`src/render/`, `src/world/`, `src/island/`, `worker/` telemetry, tools).
- Performance or memory improvements of the same generic kind as #113/#114.
- Test coverage that would have caught a bug either project hit.

## What does NOT belong upstream

- EarthToJake branding, product UI, roadmap features.
- Multiplayer divergence: the foundation's 20 Hz room, adaptive delay,
  budget tiers and rendering stack are fork decisions — do not submit them
  as if they were generic fixes without discussing with the owner first.
- Engineering scaffolding: `AGENTS.md`, `docs/`, `scripts/agent-context.mjs`,
  migration documents.

## Procedure

1. Branch from **upstream's** `main` (fetch `upstream`, branch off
   `upstream/main`), not from the EarthToJake foundation — the PR must not
   carry fork history or the fork's multiplayer integration commit.
2. Keep the change small; one purpose per PR.
3. Add or extend tests in the upstream suite (`test/*.test.mjs` style).
4. Run the covering tests and record honest results in the PR description.
5. Match upstream's code and prose style (their comments are a distinctive
   part of the codebase; mirror the surrounding file).
6. Reference the upstream issue/pattern if one exists.

## Tracking

Note the branch, PR URL and outcome at the bottom of this file so the
project remembers which improvements were given back and can rebase on them
after merge.

| Date | Branch | PR | Outcome |
| --- | --- | --- | --- |
| — | none yet | — | — |
