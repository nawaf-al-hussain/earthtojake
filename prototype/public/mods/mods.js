// Mod loader — waits for the verbatim game to boot, then runs each mod.
// Mods live in this directory as ES modules exporting default run(ctx).
// Any mod failure is contained: the game itself is never touched.
const loader = window.__2d5ModLoader = { mods: [], loaded: false };

async function waitFor(fn, timeoutMs = 300000) {
  const t0 = performance.now();
  for (;;) {
    let v;
    try { v = fn(); } catch { v = null; }
    if (v) return v;
    if (performance.now() - t0 > timeoutMs) throw new Error("timeout");
    await new Promise((r) => requestAnimationFrame(r));
  }
}

async function boot() {
  try {
    await waitFor(() => {
      const ready = document.getElementById("dawn")?.classList.contains("ready");
      return ready && window.__2d5?.engine && window.__2d5?.game ? window.__2d5 : null;
    });
  } catch {
    console.warn("[mods] game never signalled ready; mods disabled");
    return;
  }
  if (new URLSearchParams(location.search).has("nomods")) {
    console.info("[mods] disabled by ?nomods");
    return;
  }
  const ctx = {
    engine: window.__2d5.engine,
    game: window.__2d5.game,
    three: window.__2d5.three,
    cityShapes: window.__2d5.cityShapes || [],
    version: "city-pack-1",
  };
  for (const name of ["city-pack", "mp"]) {
    try {
      const mod = await import(`./${name}.js`);
      await mod.default(ctx);
      console.info(`[mods] ${name} loaded`);
    } catch (err) {
      console.warn(`[mods] ${name} failed:`, err?.message || err);
    }
  }
  loader.loaded = true;
}

boot();
