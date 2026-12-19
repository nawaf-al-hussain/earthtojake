# PROMPT — 1:1 Browser Game Recreation (verbatim hosting, GitHub + Vercel)

> **How to use:** paste everything from **"THE PROMPT"** down into a fresh session,
> fill the three placeholders at the top, and attach/mention the game URL.
> The lessons and mistakes inside are from a completed, verified 1:1 recreation
> (earthtojake / a dusk city-swinging WebGL game) — treat them as field-tested.

---

## THE PROMPT

You will recreate the browser game at **{GAME_URL}** 1:1, host it as a new
repository **{REPO_NAME}** on GitHub (private), and deploy it on Vercel
(project name **{VERCEL_PROJECT}**). Work follows the playbook below — it is
the distilled method of a previous successful run, including its mistakes.
Push every completed batch to the repo. Do not stop until all gates pass.

### Definition of "1:1" (non-negotiable)

1:1 means **byte-level parity**, verified at three gates:

1. **Byte gate** — every shipped file is byte-identical to the original's,
   except documented surgical patches whose total diff you can print in one
   table (ideally: one patch).
2. **Boot gate** — the deployed build boots headless with 0 console errors
   and 0 failed network requests, reaching the game's own "ready" signal.
3. **Visual gate** — a headless screenshot at the spawn state matches the
   original site's capture in a side-by-side sheet.

"Looks like the original" is NOT 1:1. Never re-implement what you can host.

### Phase 0 — Ground rules (read before touching anything)

- **Verbatim-first. The single most important decision.** Do NOT hand-port
  the game (re-implementation of a real WebGL game took weeks and never
  reached parity; hosting the original module verbatim reached parity in
  days). The workflow is: capture → decode → patch minimally → host → verify.
  Custom features come LATER, through a mod layer — never by forking game code.
- **Capture before you analyze.** Save every network response byte-for-byte
  with metadata (URL, request body, response headers) into `reference/`.
  These files are the permanent ground truth you will hash against. Never
  modify anything in `reference/` after creation.
- **Security hygiene.** Credentials must never be pasted into the chat, echoed,
  or stored in the repo. If a token is ever exposed, rotate it immediately.
  Store nothing on disk; prefer git credential helpers. Remember: pushing via
  `git push https://TOKEN@github.com/...` works but does NOT update
  `refs/remotes/origin/*` — after a sandbox recycle, don't trust local
  tracking refs to tell you what's deployed.
- **Push discipline.** `git commit` + `git push` after every completed batch.
  Pushes to `main` auto-redeploy production on Vercel (git integration).
- **IP caution.** Keep the repo private and Vercel Deployment Protection ON
  (Vercel Authentication, all deployments). Treat extracted game assets like
  the repo itself: private, shared only with collaborators.
- **Sandbox reality.** Files under the project root persist; running processes
  don't. Long scripts go to `scripts/*.py`, never inline. After any session
  gap, re-verify repo/deploy state before continuing.

### Phase 1 — Recon and capture

1. Open the game in a real browser with devtools → Network. Identify:
   - the build system (Vite produces `index-<hash>.js` bundle names — hashed
     filenames double as content-addressed integrity checks);
   - every static asset (bundle, CSS, fonts, audio, models);
   - any dynamic endpoints (scene/model containers, key exchanges, beacons).
2. Capture programmatically (Playwright `page.on("response")` → save bytes),
   or a proxy, into:
   ```
   reference/captures/res-<endpoint-hash>-0.bin   (+ meta.json: url, req/res len, headers)
   reference/assets/<original-name>               (static files, pristine)
   reference/index.html                           (the original page markup, verbatim)
   ```
3. Write down the boot sequence: what the loader fetches, in what order,
   what "ready" looks like in the DOM (this game: loader overlay `#dawn`
   gains a `ready` class). You will reuse that signal as your boot gate.
4. Note silent-failure paths (e.g. analytics beacons with `.catch(()=>{})`)
   — they 404 harmlessly on your clone; that's fine, document them.

### Phase 2 — Asset decoding (only if assets are encrypted/containers)

- If the game fetches encrypted containers (this one: ECDH P-256 handshake +
  AES-256-GCM, container filename = sha256 prefix of plaintext), replicate
  the handshake/decryption in Python (`scripts/capture_decrypt.py` style),
  decrypt offline, and **verify the output against content-addressing**
  (decrypted plaintext sha256 must match the requested filename — it did:
  `36a0d105…` hashes to itself).
- Keep the decrypted payload under `prototype/public/<same path the game
  fetches>` so the loader's URL never changes.
- If assets are plain, skip to Phase 3. The patch strategy in Phase 4 only
  exists to bypass client-side decryption of locally-hosted assets.

### Phase 3 — Repo scaffold

```
{REPO_NAME}/
├── reference/          # pristine captures + originals. READ-ONLY forever.
├── prototype/          # what ships (Vercel Root Directory = prototype)
│   ├── public/         # ship surface: original page + assets, byte-verbatim
│   │   ├── index.html  # copy of reference/index.html, unmodified
│   │   ├── assets/     # bundle/css/fonts/audio, byte-verbatim
│   │   └── <containers>/
│   ├── legacy.html     # your own study build, separate entry (optional)
│   ├── vite.config.js  # rollupOptions.input = { legacy } so dist/index.html
│   │                   # stays the verbatim original page from public/
│   └── vercel.json     # deploy config MUST live here (see Mistakes #1)
├── scripts/            # patch/build/verify scripts (committed)
├── tools/              # one-off probes
├── report/             # verification evidence (diff tables, screenshots)
└── .vercelignore       # reference, extracted, tools, report, scripts
```

`prototype/vercel.json`:
```json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "framework": "vite",
  "installCommand": "npm ci --no-audit --no-fund",
  "buildCommand": "npm run build",
  "outputDirectory": "dist",
  "headers": [
    { "source": "/assets/(.+)",
      "headers": [{ "key": "Cache-Control", "value": "public, max-age=31536000, immutable" }] },
    { "source": "/<big-containers>",
      "headers": [{ "key": "Cache-Control", "value": "public, max-age=86400" }] }
  ]
}
```

### Phase 4 — Surgical patching (the only edits to game code)

- **Never hand-edit the minified bundle.** All changes go through a
  regenerate-from-pristine script (`scripts/build_original.py`) that reads
  `reference/assets/`, applies string patches, writes `prototype/public/`.
- Every patch is an `(old, new)` pair with a uniqueness assert:
  ```python
  count = js.count(old)
  assert count == 1, f"patch '{name}': expected exactly one site, found {count}"
  js = js.replace(old, new)
  ```
- Keep patch count minimal. The whole previous project needed exactly ONE
  functional patch: the key-exchange function body → `return null`, so the
  loader plain-GETs the pre-decrypted container. Everything else — rendering,
  city generation, physics, gameplay, audio — stayed byte-identical.
- Minified identifiers are build-specific (`Hnt`, `gp0`, …). Re-derive them
  for the new game from the fresh bundle; never copy from the old project.
- After patching, run the semantic diff (below) and require the output to
  show exactly the intended patches — nothing else.

**Semantic diff — naive byte-diff lies.** A length-changing patch shifts
every downstream byte and a naive scan reports ~186,000 "diff regions" where
only 1 exists. Always trim common prefix and suffix first:
```python
# trim common prefix (chunked scan), then common suffix,
# then report the changed middle of both files with sizes
```

### Phase 5 — Deploy (Vercel)

1. Private GitHub repo → Vercel **Add New → Project → Import**.
2. **Root Directory = `prototype`** (or wherever `public/` lives). All build
   config lives inside that dir's `vercel.json`; accept defaults on import.
3. Project → Settings → **Deployment Protection: Vercel Authentication ON,
   scope all deployments.** The deployment URL is then login-only — correct
   for extracted assets.
4. Push to `main` = production redeploy; other branches get preview URLs.
5. Verify the latest deployment reaches **READY** and is **PROMOTED** before
   claiming anything works.

### Phase 6 — Verification gates (exact working recipe)

**Local first:** `python3 -m http.server` from `prototype/public/` — you test
exactly what ships, with all URLs resolving identically.

**Byte gate:** hash every shipped file vs `reference/`. Table format:
file · status (IDENTICAL/DIFFERS) · sizes · changed-middle excerpt.

**Boot gate (headless):** Playwright Chromium, software GL:
```python
browser = await p.chromium.launch(headless=True, args=[
    "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
    "--disable-frame-rate-limit",
    "--enable-begin-frame-control", "--run-all-compositor-stages-before-draw",
])
```
- Inject an rAF throttle BEFORE page scripts run — the game's render loop
  saturates the CPU under swiftshader and **every naive screenshot path
  hangs** (Playwright `page.screenshot`, CDP `Page.captureScreenshot` both
  stall without it; this cost real debugging time):
  ```python
  await ctx.add_init_script(
      "window.requestAnimationFrame = (function(orig){"
      "  return function(cb){ return orig(function(t){ setTimeout(function(){ cb(t); }, 450); }); };"
      "})(window.requestAnimationFrame.bind(window));")
  ```
- Wait for the game's own ready signal (`#dawn.ready`; up to 120 s on
  software GL — slow ≠ broken).
- Assert **0 console errors / pageerrors** and **0 failed requests**.
- Capture frames via raw CDP, which works only with the throttle + flags
  above: `HeadlessExperimental.beginFrame` with an embedded `screenshot`
  → decode base64 → save. Fallbacks if it stalls: CDP
  `Page.captureScreenshot` with `fromSurface:false`, then default.

**Visual gate:** side-by-side sheet — original site capture | fresh boot
capture (PIL, labeled) — saved to `report/` and `download/`. Account for
timing-only differences (e.g. the controls HUD auto-hides after seconds).

**Never claim success from scripts alone.** Reopen and look at the images.
Re-run the gates after every change; keep every evidence file in `report/`.

### Phase 7 — Customization later (mod layer, not forks)

When the user asks for "more models, better animations":
- Expose read-only hooks via the same patch script (e.g.
  `window.__2d5.engine`, `window.__2d5.game`, class references) — additive
  bytes only, still asserted single-site.
- Mods live in `public/mods/`, load after the boot signal, fail contained,
  and opt out via `?nomods`. Build content through the game's own factories
  (its material system, its RNG, its fog/bloom) so additions look native.
- Remember engine-side constraints discovered last time: the physics/motor
  snapshots collision shapes at boot — purely decorative props are safe;
  new colliders need a deeper hook.

### Acceptance checklist (all must be green)

- [ ] `reference/` captures complete with meta.json; never modified since
- [ ] every shipped file byte-verified vs reference (table in report/)
- [ ] patch count printed and minimal; assert-guarded regen script committed
- [ ] semantic diff shows exactly the intended patches
- [ ] headless boot: ready signal + 0 errors + 0 failed requests
- [ ] side-by-side screenshot evidence in report/ and download/
- [ ] Vercel deployment READY + PROMOTED on the current commit
- [ ] Deployment Protection ON; repo private; no tokens anywhere in the repo
- [ ] every batch committed AND pushed

---

## MISTAKES CATALOG — so you don't repeat them

1. **vercel.json in the wrong place.** With Root Directory = `prototype`, a
   repo-root `vercel.json` whose build command was `cd prototype && …` ran
   from INSIDE `prototype/` already → build failed. Fix: deploy config moves
   into `prototype/vercel.json`, commands cwd-correct.
2. **`.vercelignore` self-wipe.** Root-level ignore patterns written as
   `prototype/subdir/…` caused the ignore step to exclude `prototype/` itself
   → install step failed with "cd prototype: no such directory". Fix: only
   top-level entries in `.vercelignore` (`reference`, `extracted`, `tools`,
   `report`, `scripts`).
3. **Hand-porting first.** Weeks went into a procedural city, swing physics,
   facades, murals, bloom — good learning, zero parity. The verbatim strategy
   superseded all of it. Sequence matters: verbatim FIRST, custom later.
4. **Tokens in chat.** GitHub PAT and Vercel token were exposed in
   conversation → had to be treated as compromised (rotate). Also: pushes via
   inline-URL don't update remote-tracking refs, so after a session recycle
   `origin/main` looked stale and the deployed commit was uncertain — verify
   remote state explicitly instead of trusting local refs.
5. **Screenshot hangs.** The rAF-saturated loop made every standard capture
   path hang. Wasted cycles on Playwright retries. Fix (validated): rAF
   throttle init script + `--enable-begin-frame-control`
   `--run-all-compositor-stages-before-draw` + `HeadlessExperimental.beginFrame`
   screenshot.
6. **Naive byte-diff panic.** A -137 B patch reported 185,978 differing
   regions and 4.87 MB "changed" — pure shift noise. Prefix/suffix trimming
   showed the truth: 148 B → 11 B, one region. Always semantic-diff.
7. **Trusting scripts over pixels.** Multiple times a build "validated"
   programmatically while something was visually wrong (double canvases,
   missing assets, empty tables of evidence). The gates exist to be LOOKED at:
   render pages/screenshots and read them before reporting done.
8. **Boot-time assumptions.** Software-GL boot takes 30–55 s; a 45 s timeout
   reads as "broken" when it's just slow. Use the DOM ready signal with a
   generous timeout instead of fixed sleeps.

## WHY VERBATIM WON (the one-paragraph summary)

A browser game's bundle already contains the engine, the assets' loading
logic, and every tuned constant. Re-implementing any of it re-introduces
every possible divergence; hosting it byte-for-byte re-introduces none.
The entire 1:1 came down to: capture everything, decode what's encrypted,
make ONE asserted patch so the loader accepts locally-hosted assets, serve
the rest untouched behind immutable cache headers, and prove parity with
three gates (bytes / boot / pixels). Customization then happens *around*
the game — hooks, additive mods, opt-out flags — never *inside* it.
