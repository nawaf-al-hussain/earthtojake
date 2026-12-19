// mp — ghost-city multiplayer for the verbatim game.
//
// Adds other players to the world WITHOUT touching one byte of game logic:
//   • ghost bodies are REAL game actors. window.__2d5.makeActor (published by
//     a one-line additive hook next to the game's own wh0 call) builds each
//     ghost through the game's own character factory — fresh skeleton, fresh
//     build (denim, jacket, painted panels, hair), fresh per-actor animation
//     state, lit by the same shared dusk uniforms. Every frame mp drives
//     actor.update(t, dt, runSpeed, false, ghostAction) with the synced
//     state, so the pose math that animates the local player animates every
//     ghost too: walk, sprint, breath, lean, leap, dive, vault, wall-cling,
//     landings (impact-scaled absorb), rope CATCH flourishes and the full
//     SWING arc — arms to the synced anchor, body leaning through the swing,
//     tautness carried by the synced tension. No lookalike hand-rolled
//     poses: what you see on a ghost is computed by the game's own code.
//   • the swing state rides the presence row (anchor/hand/tension/
//     touchdown/clearance/dive) and swinging ghosts draw their web with the
//     GAME'S OWN renderer (window.__2d5.makeWeb, an additive hook next to
//     the game's own ip0): a fresh Silverpoint ink instance per ghost — the
//     exact code that draws YOUR web: wrist-to-anchor ink ribbons, cast/
//     catch/release flicks, wrist & feet spark trails, sag from the synced
//     tension. mp feeds it the ghost's synced action and the actor's real
//     world-space wrists each frame; instances are pooled, never leaked.
//     If the hook is missing (a browser that cached the fixed-name bundle
//     before the hook shipped) or the ink renderer throws mid-swing, a
//     mod-owned camera-facing cream rope (the game's Batch pipeline,
//     pixel-verified close and far) draws instead — a ghost swing is never
//     invisible;
//   • the whole ambient city runs on a SHARED room clock: traffic,
//     pedestrians, traffic lights, sky drift and water are pure functions of
//     the game's sim time, which used to start at 0 on every boot — two
//     clients saw two different cities. The server anchors a per-room epoch
//     (age), and mp rewrites the engine render time to that clock (snapped
//     on join/resume, slewed ≤12%/s through everyday drift). Player
//     animation and netcode interpolation are untouched;
//   • ghost motion: cubic Hermite arcs between snapshots (reported
//     velocities as tangents — swings stay arcs instead of 150 ms chords),
//     angular-velocity yaw extrapolation, decaying-velocity extrapolation
//     (glides to a stop; SWINGS extrapolate as a rotation on the rope sphere
//     instead of a straight line — a swinging ghost never drifts off its arc
//     and snaps back when a snapshot lands), light render dampers on
//     position AND yaw;
//   • swing state interpolation: the anchor/hand/tension/touchdown/clearance
//     channel rides the presence row; while interpolating, the continuous
//     fields lerp across the snapshot bracket (an anchor that teleported
//     between quantized points made the ghost web's sag pop at snapshot
//     edges), and FIXED-STEP ANIMATION marches every ghost pose on the game's
//     own 1/60 sim clock via an accumulator — ghosts used to take one pose
//     step per RENDERED frame, so a 120 Hz display played them 2× fast and a
//     throttled laptop half speed (the residual "choppy swing-away");
//   • friend locator: a screen-space chip over every ghost (accent diamond +
//     name + live distance), projected each frame and NEVER depth-tested — it
//     reads through the whole city; off-screen or behind the camera it clamps
//     to the viewport edge as a chevron pointing their way. A swing game loses
//     people fast; now nobody stays lost;
//   • the room chip shows live ping and colors its dot by link quality;
//   • syncs through POST /api/mp (one round trip per tick: send self,
//     receive the room); strictly ONE request in flight (ping-pong cadence —
//     out-of-order responses can't scramble the snapshot buffers), adaptive
//     interpolation buffer ≈1.6× the observed snapshot interval;
//   • actor builds are staggered (the factory paints two 1024² canvas
//     textures per body): a joining crowd materializes one ghost per beat
//     instead of one multi-second hitch;
//   • the emote bar & panel buttons never steal keyboard focus: Space keeps
//     jumping after a click (the game ignores Space while a button owns it,
//     and the browser re-fires the focused button on Space keyup);
//   • nametags & chat bubbles: canvas-painted Barlow cards using the
//     city-pack card material, billboarded against the ghost's yawed root;
//   • roster panel: the join panel lists everyone in the room (accent dot +
//     name + YOU marker), rebuilt only when membership/names actually change;
//   • chat & emotes: quick emotes (keys 1-6 or the bottom bar) and free text
//     (T opens the input) ride along in the presence blob — receivers pop a
//     canvas bubble over the speaker's head (and over your own) for ~4 s;
//   • ghost bodies are solid to YOU: the local player is pushed out of
//     overlapping ghosts each frame (swings exempt — never fight the rope);
//   • join/leave polish: ghosts POP in (ease-out-back scale) and SHRINK out
//     on their way to despawn — scale only, the body material would be
//     shared otherwise;
//   • rooms cap at 12: an overflowing joiner spectates the room with a FULL
//     chip and slow-polls until a spot frees — it never takes a presence row;
//   • identity (name + accent color) in localStorage, room in the URL (?room=).
//
// Failure containment: every stage is guarded — if the actor factory is
// missing the ghost spawns as a static bind-pose body; if the API is
// unreachable the chip reports SOLO and retries with backoff; the game itself
// is never at risk.

const TAU = Math.PI * 2;
const TICK_MS = 120;       // netcode send cadence when the link allows it
const TICK_WS_MS = 50;     // edge-relay send cadence (20 Hz) — snapshots are PUSHED ~33×/s,
                           // so cadence no longer equals round-trip time
const WS_DELAY_MIN = 90;   // jitter-buffer floor on the edge link — the pushed stream is
                           // steady (~30 ms intervals, tiny σ), so the ghost can render
                           // closer to now than the HTTP floor below
const RENDER_FACTOR = 1.6; // render buffer ≈ 1.6 × observed snapshot interval
const JITTER_K = 1.9;      // + 1.9 × interval deviation — headroom for RTT spikes (HTTP:
                           // the interval IS the RTT, so σ carries the whole network)
const WS_JITTER_K = 1.0;   // edge stream: the interval rides the relay's own stamps, so
                           // σ only sees the coalescing window (±30 ms, bounded server-
                           // side) — the network jitter is NOT in that σ, and 1.9× it
                           // would double-reserve and park the buffer ~60 ms too deep
const DELAY_MIN = 130;     // render-buffer floor (ms)
const DELAY_MAX = 460;     // render-buffer ceiling (ms)
const SLEW_GROW = 110;     // render-delay FILL rate (ms/s) — grows invisibly
const SLEW_SHRINK = 45;    // render-delay DRAIN rate (ms/s) — never snaps forward
const RT_WARP = 0.16;      // ±16% ghost render-time warp — reads as momentum
let RENDER_DELAY = 200;    // SLEWED render delay; delayTarget is what it chases
const GHOST_TTL = 12000;   // kept for parity with the server TTL
const MISS_TTL = 4000;     // peer absent from the roster this long -> shrink out
                           // (absent already means their row expired server-side:
                           //  they haven't POSTed for ≥12 s — don't wait 12 more)
const MAX_GHOSTS = 12;
const SNAP_DIST = 6;       // snapshot jump larger than this teleports, not blends
const EX_TAU = 0.7;        // extrapolation velocity decay constant (s)
const SPAWN_MS = 450;      // ghost pop-in duration (ease-out-back scale)
const LEAVE_MS = 320;      // ghost shrink-out duration before despawn
const FULL_BACKOFF = 2800;  // room-full waiters slow-poll at this cadence
const BUBBLE_MS = 4200;    // chat/emote bubble lifetime over a speaker's head
const OUTGOING_MS = 6000;  // how long your last emote/chat keeps riding the tick
const EMOTES = ["HI!", "NICE!", "HA HA", "WOO!", "FOLLOW ME", "BYE!"];
const COLLIDE_R = 0.62;    // combined body radius: local player vs a ghost
const COLLIDE_DY = 1.9;     // height window — players on different floors don't collide
const COLLIDE_MAX = 0.45;  // per-frame push cap (units)
const ACCENTS = ["e85d4a", "ffb547", "6fd08c", "5aa2e8", "b07fe8", "e85d9e"];
const ZV = [0, 0, 0];      // snapshot missing a velocity falls back to still
const ACTOR_DT = 1 / 60;   // the game steps its animation a fixed 1/60 per
                           // callback (h8) — ghosts march on the exact same
                           // clock so they blend with the local player's pace
const SPAWN_STAGGER = 260; // ms between actor builds — see header
const ROPE_SEGS = 10;      // fallback-rope ribbon segments, wrist -> anchor

export default async function run({ engine, game, three }) {
  const { V3, V4, M4 } = three;

  // ---------- shared room world clock ----------
  // Traffic, pedestrians, traffic lights, sky drift and water are all PURE
  // functions of the game's sim time — which starts at 0 on every page boot
  // and freezes whenever the tab is hidden. Two clients that booted minutes
  // apart were literally simulating two different cities (the "traffic/npc
  // of both players are different" report). The server anchors a per-room
  // epoch (age = seconds since the room was created); we rewrite the engine
  // render time to that shared clock so every client simulates the SAME
  // ambient world. Player animation is untouched: it rides the synced poses,
  // not this clock, and the engine render wrap is a pure time rewrite.
  let roomAge = null, roomAgeAt = 0; // last server-anchored (age, performance.now)
  let clockOff = null;               // renderTime = localSim + clockOff
  let clockPrevM = null;
  const wrapDbg = { n: 0, lastM: null, lastOut: null, lastAge: null };
  const roomClock = () =>
    roomAge == null ? null : roomAge + (performance.now() - roomAgeAt) / 1000;
  if (typeof engine.render === "function") {
    const origRender = engine.render;
    engine.render = (M, v, y, L) => {
      const age = roomClock();
      wrapDbg.n++; wrapDbg.lastM = M; wrapDbg.lastAge = age;
      if (age == null) { wrapDbg.lastOut = M; return origRender(M, v, y, L); }
      // sim dt for the slew (capped: a reset/stall makes M jump, never slew)
      const dtM = Math.min(0.5, clockPrevM == null ? 1 / 60 : Math.max(0.001, M - clockPrevM));
      clockPrevM = M;
      const target = age - M; // offset that puts this frame on the room clock
      if (clockOff == null || Math.abs(target - clockOff) > 1.5)
        clockOff = target; // fresh join / resume after pause: snap the phase
      else
        // everyday drift: chase with a ~3 s time constant, capped at a 12%/s
        // time rate so the correction itself is never visible
        clockOff += Math.max(-0.12, Math.min(0.12, (target - clockOff) * 0.35)) * dtM;
      wrapDbg.lastOut = M + clockOff;
      return origRender(M + clockOff, v, y, L);
    };
  }

  // ---------- identity & room ----------
  const qs = new URLSearchParams(location.search);
  const room = (qs.get("room") || "plaza").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 24) || "plaza";
  // edge relay (Cloudflare Worker + Durable Object): the low-latency transport.
  // ?mpws=<url> points it elsewhere, ?mpnows forces the HTTP ping-pong path.
  const MP_WS_URL = qs.get("mpws") || "wss://mp-relay.ghostcity-mp.workers.dev/ws";
  const store = (k) => {
    try { return window.localStorage.getItem(k); } catch { return null; }
  };
  const save = (k, v) => { try { window.localStorage.setItem(k, v); } catch {} };

  let pid = store("mp-pid");
  if (!pid) { pid = Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4); save("mp-pid", pid); }
  // every browser TAB is its own player: sessionStorage is scoped per tab,
  // so two tabs (or windows) of the same browser join as two pids instead of
  // upserting one shared row and filtering each other out of the room
  let tab = null;
  try { tab = window.sessionStorage.getItem("mp-tab"); } catch {}
  if (!tab) {
    tab = Math.random().toString(36).slice(2, 6);
    try { window.sessionStorage.setItem("mp-tab", tab); } catch {}
  }
  pid = (pid + "-" + tab).slice(0, 32);
  let me = { name: store("mp-name") || "", color: store("mp-color") || ACCENTS[0] };
  if (!/^[0-9a-f]{6}$/i.test(me.color)) me.color = ACCENTS[0];

  // ---------- UI: chip + join/editor panel ----------
  const chip = document.createElement("div");
  chip.id = "mp-chip";
  chip.style.cssText = `position:fixed;top:14px;left:14px;z-index:60;display:flex;align-items:center;gap:8px;
    padding:7px 12px;border-radius:4px;background:rgba(16,13,28,.82);border:1px solid rgba(255,255,255,.14);
    color:#ffe6b8;font:500 13px/1 "Barlow",sans-serif;letter-spacing:.06em;cursor:pointer;user-select:none;
    box-shadow:0 2px 10px rgba(0,0,0,.45);pointer-events:auto;opacity:0;transition:opacity .6s`;
  chip.innerHTML = `<span id="mp-dot" style="width:8px;height:8px;border-radius:50%;background:#8a8494;display:inline-block"></span>
    <span id="mp-chiptext">LINKING…</span>`;
  document.body.appendChild(chip);

  const panel = document.createElement("div");
  panel.id = "mp-panel";
  panel.style.cssText = `position:fixed;top:52px;left:14px;z-index:61;width:236px;padding:14px;border-radius:6px;
    background:rgba(16,13,28,.92);border:1px solid rgba(255,255,255,.14);color:#efe6d8;
    font:500 13px/1.4 "Barlow",sans-serif;display:none;box-shadow:0 4px 24px rgba(0,0,0,.55);pointer-events:auto`;
  panel.innerHTML = `
    <div style="font:italic 800 17px "Barlow Condensed",sans-serif;letter-spacing:.04em;color:#ffe6b8;margin-bottom:8px">ROOFTOPS · GHOST CITY</div>
    <div style="margin-bottom:10px">ROOM <b id="mp-room" style="color:#ffb547">${room}</b>
      <button id="mp-copy" style="float:right;background:#2a2438;color:#ffe6b8;border:1px solid rgba(255,255,255,.2);border-radius:3px;padding:3px 8px;font:600 11px "Barlow";cursor:pointer">COPY LINK</button></div>
    <div style="margin-bottom:6px;color:#b8b0c4">NAME</div>
    <input id="mp-name" maxlength="16" value="${me.name.replace(/"/g, "")}" placeholder="Runner"
      style="width:100%;box-sizing:border-box;background:#241f33;border:1px solid rgba(255,255,255,.18);border-radius:3px;
      padding:6px 8px;color:#efe6d8;font:500 13px "Barlow";outline:none">
    <div style="margin:10px 0 6px;color:#b8b0c4">ACCENT</div>
    <div id="mp-colors" style="display:flex;gap:6px">${ACCENTS.map((c) =>
      `<span data-c="${c}" style="width:22px;height:22px;border-radius:50%;background:#${c};cursor:pointer;
        border:2px solid ${c.toLowerCase() === me.color.toLowerCase() ? "#fff" : "transparent"}"></span>`).join("")}</div>
    <div style="margin:12px 0 4px;color:#b8b0c4">ROOFMATES <b id="mp-rostern" style="float:right;color:#ffe6b8">1/12</b></div>
    <div id="mp-roster" style="display:flex;flex-direction:column;gap:4px;max-height:118px;overflow-y:auto"></div>
    <button id="mp-join" style="margin-top:12px;width:100%;background:#e85d4a;color:#1a1420;border:0;border-radius:3px;
      padding:8px 0;font:italic 800 15px "Barlow Condensed";letter-spacing:.08em;cursor:pointer">ROOF IT</button>
    <div id="mp-status" style="margin-top:8px;color:#8a8494;font-size:11px">connecting…</div>`;
  document.body.appendChild(panel);

  const dot = chip.querySelector("#mp-dot");
  const chiptext = chip.querySelector("#mp-chiptext");
  const statusEl = panel.querySelector("#mp-status");
  const nameEl = panel.querySelector("#mp-name");
  const joined = () => !!me.name;
  const setStatus = (s, color) => { statusEl.textContent = s; if (color) statusEl.style.color = color; };

  chip.addEventListener("click", () => {
    panel.style.display = panel.style.display === "block" ? "none" : "block";
  });
  panel.addEventListener("keydown", (e) => e.stopPropagation()); // keep WASD out of the game while typing
  // clicking a button must never leave it focused: the game ignores Space
  // while a <button> owns it, and the browser re-fires the focused button on
  // Space keyup (your last emote instead of your jump). preventDefault on
  // pointerdown stops the focus transfer; blur() covers keyboard activation.
  const copyBtn = panel.querySelector("#mp-copy");
  copyBtn.addEventListener("pointerdown", (e) => e.preventDefault());
  copyBtn.addEventListener("click", async () => {
    const u = new URL(location.href); u.searchParams.set("room", room);
    try { await navigator.clipboard.writeText(u.href); } catch {}
    setStatus("invite link copied", "#6fd08c");
    copyBtn.blur();
  });
  panel.querySelector("#mp-colors").addEventListener("click", (e) => {
    const t = e.target.closest("[data-c]");
    if (!t) return;
    me.color = t.dataset.c;
    for (const el of panel.querySelectorAll("[data-c]"))
      el.style.border = `2px solid ${el.dataset.c.toLowerCase() === me.color.toLowerCase() ? "#fff" : "transparent"}`;
    save("mp-color", me.color);
    wsReconnect(); // the WS handshake carries the accent color too
  });
  const joinBtn = panel.querySelector("#mp-join");
  joinBtn.addEventListener("pointerdown", (e) => e.preventDefault());
  joinBtn.addEventListener("click", () => { joinFromPanel(); joinBtn.blur(); });
  nameEl.addEventListener("keydown", (e) => { if (e.key === "Enter") joinFromPanel(); });

  // ---------- roster panel ----------
  const rosterEl = panel.querySelector("#mp-roster");
  const rosterN = panel.querySelector("#mp-rostern");
  let rosterSig = "\u0000"; // force the first paint
  function renderRoster(list) {
    const sig = list.map((r) => `${r.name}|${r.color}${r.you ? "|y" : ""}`).join(",");
    rosterN.textContent = `${list.length}/12`;
    if (sig === rosterSig) return; // membership/names unchanged — don't churn the DOM
    rosterSig = sig;
    rosterEl.textContent = "";
    for (const r of list) {
      const row = document.createElement("div");
      row.style.cssText = "display:flex;align-items:center;gap:7px;min-width:0";
      const dot = document.createElement("span");
      dot.style.cssText = `width:9px;height:9px;border-radius:50%;flex:0 0 auto;background:#${
        /^[0-9a-f]{6}$/i.test(r.color) ? r.color : ACCENTS[0]}`;
      const nm = document.createElement("span");
      nm.textContent = r.name || "Runner"; // textContent — remote names never touch innerHTML
      nm.style.cssText = "flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" +
        (r.you ? ";color:#ffe6b8" : "");
      row.append(dot, nm);
      if (r.you) {
        const y = document.createElement("span");
        y.textContent = "YOU";
        y.style.cssText = "color:#8a8494;font-size:10px;letter-spacing:.08em";
        row.append(y);
      }
      rosterEl.append(row);
    }
  }

  // ---------- emote bar + quick chat ----------
  const bar = document.createElement("div");
  bar.id = "mp-bar";
  bar.style.cssText = `position:fixed;bottom:14px;left:50%;transform:translateX(-50%);z-index:60;display:flex;gap:6px;
    align-items:center;pointer-events:auto;opacity:0;transition:opacity .6s;user-select:none`;
  bar.innerHTML = `
    <input id="mp-chatin" maxlength="48" placeholder="say something — T" autocomplete="off" spellcheck="false"
      style="width:186px;box-sizing:border-box;background:rgba(16,13,28,.82);border:1px solid rgba(255,255,255,.14);
      border-radius:4px;padding:7px 10px;color:#ffe6b8;font:500 12px 'Barlow',sans-serif;outline:none">
    ${EMOTES.map((t, i) => `<button data-i="${i}" style="background:rgba(16,13,28,.82);border:1px solid rgba(255,255,255,.18);
      border-radius:4px;color:#ffe6b8;padding:7px 10px;font:600 11px 'Barlow',sans-serif;cursor:pointer;
      letter-spacing:.05em;white-space:nowrap">${t}</button>`).join("")}`;
  document.body.appendChild(bar);
  const chatIn = bar.querySelector("#mp-chatin");
  // emote buttons: same focus discipline — click sends, keyboard keeps the game
  bar.addEventListener("pointerdown", (e) => {
    if (e.target.closest("[data-i]")) e.preventDefault();
  });
  bar.addEventListener("click", (e) => {
    const b = e.target.closest("[data-i]");
    if (b) { sendEmote(+b.dataset.i); b.blur(); }
  });
  chatIn.addEventListener("keydown", (e) => {
    e.stopPropagation(); // keep WASD out of the game while typing (panel pattern)
    if (e.key === "Enter") sendChat(chatIn.value);
    else if (e.key === "Escape") { chatIn.value = ""; chatIn.blur(); }
  });
  // hotkeys in CAPTURE phase so the game never sees T / 1-6; typing into any
  // input keeps its keys (digits must type into the field, not emote)
  window.addEventListener("keydown", (e) => {
    const tgt = e.target;
    if (tgt && (tgt.tagName === "INPUT" || tgt.tagName === "TEXTAREA")) return;
    if (e.key === "t" || e.key === "T") {
      e.preventDefault(); e.stopPropagation();
      chatIn.focus();
      return;
    }
    const n = Number(e.key);
    if (n >= 1 && n <= EMOTES.length) { e.stopPropagation(); sendEmote(n - 1); }
  }, true);
  setTimeout(() => { bar.style.opacity = "1"; }, 800);

  function joinFromPanel() {
    const prevName = me.name;
    me.name = nameEl.value.replace(/[^\x20-\x7e]/g, "").trim().slice(0, 16) || "Runner";
    save("mp-name", me.name);
    panel.style.display = "none";
    // the WS handshake carries the display name — rehandshake on a rename
    if (me.name !== prevName) wsReconnect();
  }
  setTimeout(() => { chip.style.opacity = "1"; }, 800);
  if (!joined()) setTimeout(() => { panel.style.display = "block"; }, 1200);

  // ---------- the game's own character, as a reusable build template ----------
  let srcMesh = null, srcRoot = null;
  srcRoot = engine.scene.getObjectByName("Rook");
  srcRoot?.traverse((o) => { if (!srcMesh && o.isSkinnedMesh) srcMesh = o; });
  if (!srcMesh) throw new Error("player mesh not found");

  const BoneC = srcMesh.skeleton.bones[0].constructor;
  const SkelC = srcMesh.skeleton.constructor;
  const MeshC = srcMesh.constructor;

  // The game's actor factory rebuilds the whole character from a template
  // skinned mesh, then REUSES the template's bone objects as the live
  // skeleton of the body it just built. The live Rook is mid-animation, so a
  // plain clone would hand the factory a snapshot pose as "bind" — every
  // ghost would be built crooked. Instead rebuild each bone's local BIND
  // transform from the skeleton's boneInverses (worldBind = inverse(inverse),
  // local = parentWorldBind⁻¹ · worldBind): the exact pose the character was
  // bound in at boot.
  function makeBindTemplate() {
    const srcBones = srcMesh.skeleton.bones;
    const invs = srcMesh.skeleton.boneInverses;
    const world = invs.map((m) => m.clone().invert());
    const indexOf = new Map(srcBones.map((b, i) => [b, i]));
    const map = new Map();
    const bones = [];
    for (let i = 0; i < srcBones.length; i++) {
      const src = srcBones[i];
      const c = new BoneC();
      c.name = src.name;
      const pi = src.parent && indexOf.has(src.parent) ? indexOf.get(src.parent) : -1;
      const local = pi >= 0 ? world[pi].clone().invert().multiply(world[i]) : world[i].clone();
      local.decompose(c.position, c.quaternion, c.scale);
      map.set(src, c);
      bones.push(c);
    }
    for (let i = 0; i < srcBones.length; i++) {
      const parentClone = srcBones[i].parent && map.get(srcBones[i].parent);
      if (parentClone) parentClone.add(bones[i]);
    }
    const roots = bones.filter((b) => !b.parent);
    const skel = new SkelC(bones, invs);
    const mesh = new MeshC(srcMesh.geometry, srcMesh.material);
    mesh.name = "mp-template";
    mesh.position.copy(srcMesh.position);
    mesh.quaternion.copy(srcMesh.quaternion);
    mesh.scale.copy(srcMesh.scale);
    mesh.bind(skel, srcMesh.bindMatrix);
    mesh.bindMode = srcMesh.bindMode;
    return { mesh, roots, bones };
  }

  // ---------- nametag card (reuses the city-pack card material if present) ----------
  let cardMat = null;
  engine.scene.traverse((o) => {
    if (cardMat || !o.isMesh || !o.material || !o.name.startsWith("city-pack • sign")) return;
    cardMat = o.material.clone();
    cardMat.side = 1; // DoubleSide
    if ("depthWrite" in cardMat) cardMat.depthWrite = false;
  });

  const tagCanvas = document.createElement("canvas");
  tagCanvas.width = 512; tagCanvas.height = 128;
  function makeTagTexture(name, colorHex) {
    const cv = document.createElement("canvas");
    cv.width = 512; cv.height = 128;
    const g = cv.getContext("2d");
    g.fillStyle = "rgba(14,11,24,0.82)";
    const w = Math.max(200, Math.min(470, 44 + (name || "Runner").length * 30));
    g.beginPath();
    if (g.roundRect) g.roundRect((512 - w) / 2, 26, w, 66, 10); else g.rect((512 - w) / 2, 26, w, 66);
    g.fill();
    g.fillStyle = "#ffffff";
    g.font = 'italic 800 52px "Barlow Condensed", "Arial Narrow", sans-serif';
    g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText(name || "Runner", 256, 58, 430);
    g.fillStyle = "#" + colorHex;
    g.fillRect(256 - 70, 76, 140, 6);
    const tex = new three.Tex();
    tex.image = cv;
    tex.colorSpace = three.SRGB;
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    return tex;
  }

  let tagUniq = 0;
  function makeCardPlane(parent, tex, yb, yt, xw, label) {
    // build the card through the game's own Batch/card pipeline (the same one
    // city-pack signs use) — raw quads with the cloned material don't render:
    // the card shader needs the batch attribute set
    const b = new three.Batch();
    const at = (color, kind, glow = 0) => ({ color, kind, glow, ao: 1 });
    b.quad(
      [-xw, yb, 0], [xw, yb, 0], [xw, yt, 0], [-xw, yt, 0],
      at(0xffffff, "paint", 1),
      [[0, 0], [1, 0], [1, 1], [0, 1]],
    );
    const name = `${label}-${pid}-${tagUniq++}`;
    b.build(engine, { side: three.DoubleSide, map: tex, name });
    const mesh = engine.scene.getObjectByName(name);
    if (!mesh) return null;
    engine.scene.remove(mesh);
    parent.add(mesh);
    return mesh;
  }
  function makeTagPlane(ghostGroup, tex) {
    return makeCardPlane(ghostGroup, tex, 2.05, 2.6, 1.05, "mp-tag");
  }

  // flat cards parented to a yawed root: undo the parent's Y rotation so the
  // card faces the camera exactly (a naive copy of the camera quaternion
  // leaves it edge-on whenever the parent yaw ≠ 0)
  function billboardInto(q, parentYaw, camQ) {
    const cy = Math.cos(-parentYaw / 2), sy = Math.sin(-parentYaw / 2);
    q.set(cy * camQ.x + sy * camQ.z,
          cy * camQ.y + sy * camQ.w,
          cy * camQ.z - sy * camQ.x,
          cy * camQ.w - sy * camQ.y);
  }

  // ---------- chat / emote bubbles (same card pipeline, above the nametag) ----------
  function makeBubbleTexture(text, colorHex, isEmote, cw) {
    const cv = document.createElement("canvas");
    cv.width = cw; cv.height = 144;
    const g = cv.getContext("2d");
    const w = cw - 40, y = 18, h = 76;
    g.fillStyle = "rgba(14,11,24,0.9)";
    g.beginPath();
    if (g.roundRect) g.roundRect(20, y, w, h, 14); else g.rect(20, y, w, h);
    g.fill();
    g.lineWidth = 5;
    g.strokeStyle = isEmote ? "#" + colorHex : "rgba(255,255,255,0.38)";
    g.stroke();
    g.beginPath();                                   // tail toward the speaker
    g.moveTo(cw / 2 - 15, y + h - 2);
    g.lineTo(cw / 2 + 15, y + h - 2);
    g.lineTo(cw / 2, y + h + 21);
    g.closePath();
    g.fillStyle = "rgba(14,11,24,0.9)";
    g.fill();
    g.fillStyle = isEmote ? "#" + colorHex : "#ffffff";
    g.font = 'italic 800 40px "Barlow Condensed", "Arial Narrow", sans-serif';
    g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText(text, cw / 2, y + h / 2 + 2, w - 26);
    const tex = new three.Tex();
    tex.image = cv;
    tex.colorSpace = three.SRGB;
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    return tex;
  }
  function dropBubbleMesh(b) {
    if (!b) return;
    try { if (b.mesh.geometry && b.mesh.geometry.dispose) b.mesh.geometry.dispose(); } catch {}
    try { if (b.mesh.material && b.mesh.material.map && b.mesh.material.map.dispose) b.mesh.material.map.dispose(); } catch {}
    if (b.mesh.parent) b.mesh.parent.remove(b.mesh);
  }
  // bubble life curve: pop in over 140 ms, hold, shrink out over the last
  // 320 ms — a hard disappear read as a glitch when you were mid-read
  const BUBBLE_OUT = 320;
  function bubbleScale(born, now) {
    const life = now - born;
    const pop = Math.min(1, life / 140);
    const out = Math.max(0, Math.min(1, (BUBBLE_MS - life) / BUBBLE_OUT));
    return (0.55 + 0.45 * pop) * (0.62 + 0.38 * out);
  }
  function bubbleFor(parent, colorHex, text, isEmote, old) {
    dropBubbleMesh(old);
    const t = String(text || "…").slice(0, 24);
    const cw = Math.max(256, Math.min(512, 96 + t.length * 26));
    const tex = makeBubbleTexture(t, colorHex, isEmote, cw);
    const h = 0.6, w = h * (cw / 144); // keep the canvas aspect on the quad
    const mesh = makeCardPlane(parent, tex, 2.78, 2.78 + h, w / 2, "mp-bubble");
    stats.bubbles++;
    bubbleLog.push({ text: t, emote: !!isEmote, at: Date.now() });
    if (bubbleLog.length > 6) bubbleLog.shift();
    return mesh ? { mesh, born: performance.now() } : null;
  }
  // the local player's bubble floats on its own anchor that shadows the motor
  const localAnchor = new (srcRoot.constructor)();
  engine.scene.add(localAnchor);
  let localBubble = null;

  // ---------- friend locator: everyone is findable, through everything ----------
  // A swing game loses people FAST: one divergent swing and your friend is a
  // needle in a skyline of look-alike rooftops. The 3D nametag is depth-tested
  // (vanishes behind buildings) and tiny at distance, so mp also draws a
  // screen-space locator per ghost: on-screen it pins a name+distance chip
  // over their head — projected every frame, NEVER depth-tested, so it reads
  // through the whole city; off-screen or behind the camera it clamps to the
  // viewport edge as an accent chevron pointing their way, with the distance
  // beside it. Pure DOM driven from the same frame loop (translate3d, text
  // only rewritten when the rounded distance changes): no renderer changes,
  // no material/depth hacks, zero per-frame allocations.
  const hasLocMath = !!(three.V4 && three.M4);
  const locLayer = hasLocMath ? document.createElement("div") : null;
  if (locLayer) {
    locLayer.id = "mp-locs";
    locLayer.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:55;overflow:hidden";
    document.body.appendChild(locLayer);
  }
  const locChips = new Map(); // pid -> {root, card, diamond, nm, dist, tri, adist, key}
  function locChipFor(pid, gh) {
    let c = locChips.get(pid);
    if (c) return c;
    const root = document.createElement("div");
    root.style.cssText = "position:absolute;left:0;top:0;will-change:transform;display:none";
    const card = document.createElement("div");
    card.style.cssText = "position:absolute;left:0;top:0;transform:translate(-50%,-130%);display:flex;align-items:center;gap:6px;\n      padding:3px 9px;border-radius:3px;background:rgba(16,13,28,.72);border:1px solid rgba(255,255,255,.13);\n      color:#ffe6b8;font:600 11px/1 'Barlow',sans-serif;letter-spacing:.04em;white-space:nowrap";
    const diamond = document.createElement("span");
    diamond.style.cssText = `width:7px;height:7px;background:#${gh.color};transform:rotate(45deg);display:inline-block;flex:0 0 auto`;
    const nm = document.createElement("span");
    const dist = document.createElement("span");
    dist.style.cssText = "color:#a89fba;font-weight:500";
    card.append(diamond, nm, dist);
    const tri = document.createElement("span");
    tri.style.cssText = `position:absolute;left:0;top:0;width:0;height:0;border-left:7px solid transparent;\n      border-right:7px solid transparent;border-bottom:11px solid #${gh.color};display:none`;
    const adist = document.createElement("span");
    adist.style.cssText = "position:absolute;left:12px;top:-6px;color:#ffe6b8;font:600 10px/1 'Barlow',sans-serif;\n      text-shadow:0 1px 3px rgba(0,0,0,.8);white-space:nowrap";
    root.append(card, tri, adist);
    locLayer.appendChild(root);
    c = { root, card, diamond, nm, dist, tri, adist, key: "" };
    locChips.set(pid, c);
    return c;
  }
  function locDrop(pid) {
    const c = locChips.get(pid);
    if (!c) return;
    c.root.remove();
    locChips.delete(pid);
  }
  // frame scratch (nothing allocated per frame)
  const _locView = hasLocMath ? new M4() : null;
  const _locClip = hasLocMath ? new V4() : null;
  let locReady = false;
  function locBegin() {
    const cam = engine.camera;
    locReady = !!(locLayer && cam && cam.projectionMatrix && cam.matrixWorldInverse);
    if (locLayer) locLayer.style.display = locReady ? "" : "none";
    if (locReady) _locView.copy(cam.matrixWorldInverse);
  }
  function locUpdate(pid, gh, selfPos) {
    if (!locReady) return;
    locLayer.style.display = "";
    const c = locChipFor(pid, gh);
    const gp = gh.group.position;
    const cam = engine.camera;
    // view space, then clip space (V4 keeps w — the divide is ours)
    _locClip.set(gp.x, gp.y + 2.62, gp.z, 1).applyMatrix4(_locView);
    const vz = _locClip.z;
    _locClip.applyMatrix4(cam.projectionMatrix);
    const W = locLayer.clientWidth || window.innerWidth;
    const H = locLayer.clientHeight || window.innerHeight;
    const behind = _locClip.w <= 0 || vz >= 0;
    let sx = 0, sy = 0, onScreen = false;
    if (!behind) {
      sx = (_locClip.x / _locClip.w * 0.5 + 0.5) * W;
      sy = (-_locClip.y / _locClip.w * 0.5 + 0.5) * H;
      onScreen = sx > 56 && sx < W - 56 && sy > 76 && sy < H - 60;
    }
    // view-space direction toward the ghost -> screen direction (y is down);
    // behind the camera the projection flips, so flip the direction back
    const flip = vz >= 0 ? -1 : 1;
    const d = Math.hypot(selfPos.x - gp.x, selfPos.y - gp.y, selfPos.z - gp.z);
    const dm = Math.round(d);
    if (onScreen) {
      c.card.style.display = "flex";
      c.tri.style.display = "none";
      c.adist.style.display = "none";
      c.root.style.transform = `translate3d(${sx.toFixed(1)}px,${sy.toFixed(1)}px,0)`;
    } else {
      // clamp to the viewport edge along the true screen-space direction:
      // re-transform to VIEW space (clip coords were consumed above), flip
      // when behind, negate y (screen y grows downward)
      _locClip.set(gp.x, gp.y + 2.62, gp.z, 1).applyMatrix4(_locView);
      let vx = _locClip.x, vy = _locClip.y;
      if (flip < 0) { vx = -vx; vy = -vy; }
      let ux = vx, uy = -vy;
      const l = Math.hypot(ux, uy) || 1;
      ux /= l; uy /= l;
      const mX = 52, mY = 64;
      const hw = W / 2 - mX, hh = H / 2 - mY;
      const s = Math.min(hw / Math.max(Math.abs(ux), 1e-4), hh / Math.max(Math.abs(uy), 1e-4));
      const ax = W / 2 + ux * s, ay = H / 2 + uy * s;
      const ang = Math.atan2(uy, ux) + Math.PI / 2; // the CSS triangle points up — rotate it onto the direction
      c.card.style.display = "none";
      c.tri.style.display = "block";
      c.adist.style.display = "block";
      c.tri.style.transform = `translate(${(ax - 7).toFixed(1)}px,${(ay - 5.5).toFixed(1)}px) rotate(${ang.toFixed(2)}rad)`;
      c.adist.style.transform = `translate(${(ax + 10).toFixed(1)}px,${(ay - 8).toFixed(1)}px)`;
    }
    const key = `${dm}|${gh.name}`;
    if (key !== c.key) {
      c.key = key;
      c.nm.textContent = gh.name || "Runner";
      c.dist.textContent = `${dm}m`;
      c.adist.textContent = `${dm}m`;
      c.diamond.style.background = `#${gh.color}`;
      c.tri.style.borderBottomColor = `#${gh.color}`;
    }
    c.root.style.display = gh.leaving ? "none" : "";
  }

  // ---------- ghost webs: the game's OWN renderer, plus a guaranteed rope ----------
  // PRIMARY: window.__2d5.makeWeb (additive bundle hook right next to the
  // game's own ip0) builds a FRESH instance of the exact code that draws the
  // local player's web: the Silverpoint ink pass — camera-facing ink ribbons
  // from the gripping wrist to the anchor, cast/catch/release flicks, wrist
  // and feet spark trails — every line of it the game's own math. mp feeds
  // each instance the ghost's synced action (anchor/hand/tension/velocity/
  // mode) and the ghost actor's real world-space wrists, then steps it once
  // per frame. No lookalike ribbon, no streamed batch buffers, nothing that
  // can be "baked wrong": whatever the game draws for you, it draws for
  // everyone. Instances are pooled (reset() clears every spring/spark/trail),
  // so a long session never accumulates ink meshes.
  //
  // FALLBACK — and why it must exist: the bundle is a FIXED-NAME file served
  // "immutable" for a year, so a browser that cached it before the makeWeb
  // hook shipped (exactly the deployed "still can't see the web" report)
  // never gains window.__2d5.makeWeb — and mp.js itself revalidates on every
  // load, so the mod CAN cover for it. When the hook is missing, the factory
  // throws, or an ink instance throws twice mid-swing, the swing switches to
  // a rope the mod owns: a camera-facing cream ribbon through the game's own
  // Batch pipeline (the ghost-web renderer this mod shipped with, pixel-
  // verified close and far). Built fresh on every swing entry and disposed on
  // exit — the engine bakes batch meshes by their first-seen vertex state, so
  // a rope that sat hidden through its non-swinging life would never update.
  // World positions + to-eye normals stream every frame; constant ~4px
  // screen width at any distance; sag from the synced tension. ?mpnomw
  // simulates the stale bundle for testing.
  const webPool = [];
  const noMakeWeb = qs.has("mpnomw"); // debug: pretend the bundle hook is missing
  function acquireWeb() {
    if (!noMakeWeb && window.__2d5 && typeof window.__2d5.makeWeb === "function") {
      if (webPool.length) return webPool.pop();
      try { return window.__2d5.makeWeb(); } catch { /* fall through to the rope */ }
    }
    return null;
  }
  function releaseWeb(gh) {
    const w = gh.web;
    gh.web = null;
    gh.webHold = 0;
    if (!w) return;
    if (w.__mpRope) { try { w.dispose(); } catch {} return; } // ropes: fresh per swing
    try { w.reset(); } catch {}
    if (webPool.length < 12) webPool.push(w);
  }
  function dropWeb(gh) { // drop WITHOUT pooling — this instance just threw
    const w = gh.web;
    gh.web = null;
    if (!w) return;
    if (w.__mpRope) { try { w.dispose(); } catch {} return; }
    try { w.reset(); } catch {}
  }

  // ----- the fallback rope: mod-owned, guaranteed drawable -----
  // The texture is built LAZILY at first use: the engine's texture reclaimer
  // resizes detached-canvas textures that exist during boot to 1×1 — every
  // mp texture created mid-session (tags, bubbles) renders fine, the one
  // created at mod init did not.
  //
  // SHAPE — and why it is a fixed unit ribbon: the engine BAKES a batch
  // mesh's vertices at build (verified A/B against the previous streaming
  // rope — positions streamed every frame never reached the GPU; the old
  // wrist→anchor ribbon rendered only its 0.01u placeholder squares). The
  // tag/bubble cards prove what DOES update every frame: the mesh TRANSFORM
  // (they ride their moving ghost through position/quaternion). So the rope
  // bakes a unit ribbon along +Y (0,0,0 = wrist, 0,1,0 = anchor, gentle sag
  // baked into Z) and every frame the transform maps it onto the real
  // wrist→anchor segment: position = local wrist, quaternion = up→dir, Y
  // scale = segment length, XZ scale = the constant ~4px screen nib, plus a
  // twist that keeps the flat face toward the camera.
  let ropeTex = null;
  function buildRopeTex() {
    const cv = document.createElement("canvas");
    cv.width = 8; cv.height = 64;
    const g = cv.getContext("2d");
    g.fillStyle = "#e8d5b0";      // warm cream — the game's rope reads as a
    g.fillRect(0, 0, 8, 64);      // bright paper ribbon against the dusk sky
    g.fillStyle = "#b59a6e";
    for (let y = 0; y < 64; y += 4) {
      g.globalAlpha = 0.35 + 0.3 * Math.abs(Math.sin(y * 0.9));
      g.fillRect(0, y, 8, 2);
    }
    g.globalAlpha = 1;
    const tex = new three.Tex();
    tex.image = cv;
    tex.colorSpace = three.SRGB;
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    return tex;
  }
  function makeRopeBase(parentGroup) {
    ropeTex ??= buildRopeTex();
    const b = new three.Batch();
    const at = (color, kind, glow = 0) => ({ color, kind, glow, ao: 1 });
    // unit ribbon: 11 rings along +Y (t = 0 wrist → 1 anchor), cross-section
    // in X (half-width 0.5 → 0.28, tapering toward the anchor), gentle sag
    // baked into −Z; per-segment quads, v runs along the rope so the baked
    // stripe texture reads as twists
    const verts = [];
    for (let i = 0; i <= ROPE_SEGS; i++) {
      const t = i / ROPE_SEGS;
      const hw = 0.5 + (0.28 - 0.5) * t;
      const z = -0.05 * Math.sin(Math.PI * t);
      verts.push([-hw, t, z], [hw, t, z]);
    }
    for (let i = 0; i < ROPE_SEGS; i++) {
      const v0 = i / ROPE_SEGS, v1 = (i + 1) / ROPE_SEGS;
      b.quad(verts[2 * i], verts[2 * i + 1], verts[2 * i + 3], verts[2 * i + 2],
        at(0xffffff, "paint", 1), [[0, v0], [1, v0], [1, v1], [0, v1]]);
    }
    const name = `mp-rope-${pid}-${tagUniq++}`;
    try {
      // build at the scene root, then RE-PARENT into the ghost group — the
      // tag pattern (batch meshes left at the scene root don't render; and
      // keep the default castShadow like the tags — the only mp mesh that
      // shipped with shadow:false never drew). NO `dynamic:true`: the
      // material factory maps it to defines.IN_MOTION (the movers' instanced
      // vertex path) which displaces foreign meshes out of the world.
      b.build(engine, { side: three.DoubleSide, map: ropeTex, name });
    } catch { return null; }
    const mesh = engine.scene.getObjectByName(name);
    if (!mesh) return null;
    engine.scene.remove(mesh);
    parentGroup.add(mesh);
    mesh.frustumCulled = false;
    mesh.visible = false;
    return { mesh };
  }
  function disposeRopeMesh(r) {
    if (r.mesh.parent) r.mesh.parent.remove(r.mesh);
    try { r.mesh.geometry.dispose?.(); } catch {}
    try { r.mesh.material.dispose?.(); } catch {} // ropeTex is shared — kept
  }
  // scratch vectors (frame-hot path — nothing allocated here)
  const _rUp = new V3(0, 1, 0), _rW = new V3(), _rA = new V3(), _rD = new V3(),
    _rN = new V3(), _rC = new V3(), _rP = new V3(), _rX = new V3();
  function stepRope(r, motor, act) {
    const an = motor.action && motor.action.anchor;
    const wW = act && act.wrists ? act.wrists[(motor.action.hand | 0) < 0 ? 1 : 0] : null;
    if (!an || !wW) { r.mesh.visible = false; return; }
    const gp = motor.position, yaw = motor.yaw || 0;
    const cR = Math.cos(yaw), sR = Math.sin(yaw);
    const toLocal = (wx, wy, wz, out) => {
      const dx = wx - gp.x, dz = wz - gp.z;
      out.set(cR * dx - sR * dz, wy - gp.y, sR * dx + cR * dz);
      return out;
    };
    toLocal(wW.x, wW.y, wW.z, _rW);          // wrist, group-local
    toLocal(an.x, an.y, an.z, _rA);          // anchor, group-local
    _rD.subVectors(_rA, _rW);                // segment, group-local
    const len = _rD.length();
    if (len < 0.12) { r.mesh.visible = false; return; }
    _rD.multiplyScalar(1 / len);
    r.mesh.position.copy(_rW);
    r.mesh.quaternion.setFromUnitVectors(_rUp, _rD);
    // keep the flat face toward the camera: twist around the rope axis until
    // the baked normal (+Z) maps onto the mid-point→eye direction (projected
    // perpendicular to the rope)
    const mid = _rX.copy(_rW).add(_rA).multiplyScalar(0.5);
    _rN.set(0, 0, 1).applyQuaternion(r.mesh.quaternion);      // normal, local
    const wx = cR * _rN.x + sR * _rN.z, wz = -sR * _rN.x + cR * _rN.z; // → world
    _rC.set(wx, _rN.y, wz);
    const cam = engine.camera.position;
    _rP.set(cam.x - (gp.x + cR * mid.x + sR * mid.z),
            cam.y - (gp.y + mid.y),
            cam.z - (gp.z - sR * mid.x + cR * mid.z));        // mid → eye, world
    _rA.set(cR * _rD.x + sR * _rD.z, _rD.y, -sR * _rD.x + cR * _rD.z); // world dir
    _rP.addScaledVector(_rA, -_rP.dot(_rA)); // perpendicular component
    if (_rP.lengthSq() > 1e-8) {
      // signed angle from the current normal to the eye-perp, around the rope
      // axis: rotateY(+ang) turns local +Z toward +X, which is the + rotation
      // around the world rope axis — cross(axis, normal)·perp > 0 here
      _rN.set(_rA.y * _rC.z - _rA.z * _rC.y, _rA.z * _rC.x - _rA.x * _rC.z, _rA.x * _rC.y - _rA.y * _rC.x);
      const ang = Math.atan2(_rN.dot(_rP), _rC.dot(_rP));
      r.mesh.rotateY(ang);
    }
    // constant-screen nib: world half-width grows with camera distance
    // (0.11·wS at viewD — k=16 measured ~4px at any distance, cap 10)
    const viewD = Math.hypot(cam.x - (gp.x + cR * mid.x + sR * mid.z),
                             cam.y - (gp.y + mid.y),
                             cam.z - (gp.z - sR * mid.x + cR * mid.z)) || 0.001;
    const wS = Math.min(10, Math.max(1, viewD / 16));
    r.mesh.scale.set(0.12 * wS, len, 0.12 * wS);
    r.mesh.visible = true;
  }
  function ropeInstance(parentGroup) {
    const r = makeRopeBase(parentGroup);
    if (!r) return null;
    r.__mpRope = true;
    r.step = (_t, _dt, motor, act) => {
      try { stepRope(r, motor, act); } catch { r.mesh.visible = false; }
    };
    r.reset = () => { r.mesh.visible = false; };
    r.dispose = () => disposeRopeMesh(r);
    return r;
  }
  // ---------- ghost registry ----------
  // pid -> {act, group, bones, tag, web, buf[], lastSeen, sa (ghost action), …}
  const ghosts = new Map();
  const pendingSpawns = new Map(); // pid -> latest presence row, built staggered
  let lastSpawnAt = 0;
  function spawnGhost(rec) {
    // template clone at BIND pose, handed to the game's own actor factory:
    // the ghost gets the real build, a real skeleton, and the real animation
    // closures — every pose it ever shows is the game's own math
    const tpl = makeBindTemplate();
    const scene = new (srcRoot.constructor)();
    scene.name = "mp-ghost-scene";
    scene.add(tpl.mesh);
    for (const r of tpl.roots) scene.add(r);
    let act = null;
    try { act = window.__2d5.makeActor ? window.__2d5.makeActor({ scene }) : null; } catch { act = null; }
    if (!act) console.warn("[mp] actor factory unavailable — ghost spawns as a static body");
    const group = act ? act.root : scene;
    group.name = "mp-ghost";
    group.traverse((o) => { if (o.name === "Rook") o.name = "mp-ghost-body"; });
    // land on the first snapshot immediately instead of a frame at the origin
    if (rec.s && Array.isArray(rec.s.p)) group.position.set(+rec.s.p[0] || 0, +rec.s.p[1] || 0, +rec.s.p[2] || 0);
    const tag = makeTagPlane(group, makeTagTexture(rec.name, rec.color));
    engine.scene.add(group);
    const gh = {
      act, group, bones: tpl.bones, tag, web: null, webHold: 0, // web: acquired on first swing
      buf: [], lastSeen: performance.now(), mode: "ground", modeSince: performance.now(),
      color: rec.color, name: rec.name, yawS: null, acc: 0, steps: 0,
      spawnT: performance.now(), leaving: false, leaveT: 0, emQ: 0, chatQ: 0, bubble: null,
      // the ghost's ACTION object — every field the pose math reads from the
      // local player's action, synthesized from the synced state
      sa: {
        mode: "ground", age: 0, hand: 0, dive: false,
        velocity: new V3(), anchor: null, tension: 1,
        impact: 7, catchAge: Infinity, catchSpeed: 0,
        touchdown: Infinity, clearance: 0,
        hoist: null, water: null, wetTouch: false, windup: false,
        support: null, grade: null, sample: null, wall: null, lip: null,
        boundary: false, releaseRise: null, holdDist: 0,
      },
    };
    group.scale.setScalar(0.001); // pops in via the frame loop (ease-out-back)
    ghosts.set(rec.pid, gh);
    // reusable motor-like shim for the game's web renderer: .action is the
    // live synced action, .position the live ghost position, .yaw set per frame
    gh.webMotor = { action: gh.sa, yaw: 0, position: group.position };
    return gh;
  }
  function leaveGhost(pid) {
    // start the shrink-out; the frame loop finishes it and calls removeGhost
    const gh = ghosts.get(pid);
    if (!gh || gh.leaving) return;
    gh.leaving = true;
    gh.leaveT = performance.now();
  }
  function removeGhost(pid) {
    const gh = ghosts.get(pid);
    if (!gh) return;
    pendingSpawns.delete(pid);
    locDrop(pid);
    engine.scene.remove(gh.group);
    dropBubbleMesh(gh.bubble);
    releaseWeb(gh);
    if (gh.act) {
      // the actor build created its own geometry, materials and canvas
      // textures. The template's geometry/material/boneInverses are SHARED
      // with the local player and must survive ghost churn.
      gh.group.traverse((o) => {
        if (o.name !== "mp-ghost-body") return;
        try { o.geometry?.dispose?.(); } catch {}
        const m = o.material;
        if (m) {
          for (const k of ["art", "twill"]) { try { m.uniforms?.[k]?.value?.dispose?.(); } catch {} }
          try { m.dispose?.(); } catch {}
        }
        try { o.customDepthMaterial?.dispose?.(); } catch {}
      });
    }
    if (gh.tag) {
      try { gh.tag.geometry?.dispose?.(); } catch {}
      try { gh.tag.material?.map?.dispose?.(); } catch {}
      try { gh.tag.material?.dispose?.(); } catch {}
    }
    ghosts.delete(pid);
  }

  let poseOverride = qs.get("mppose") || null; // debug: ?mppose=swing|air|dive|wall|… (or mp.pose('swing') at runtime)
  const poseOff = qs.has("mpposeoff");   // debug: freeze the ghost's animation
  const rotOff = qs.has("mpnorot");      // debug: skip group rotation
  const posOff = qs.has("mpnopos");      // debug: skip group position
  const collOff = qs.has("mpnocollide"); // debug: ghosts phase through you

  // ---------- outgoing emotes / chat ----------
  let emSeq = 0;
  const outgoing = {}; // {em:{i,q,at}, chat:{t,q,at}} — rides the presence tick
  function sendEmote(i) {
    if (!(i >= 0 && i < EMOTES.length)) return;
    outgoing.em = { i, q: ++emSeq, at: performance.now() };
    localBubble = bubbleFor(localAnchor, me.color, EMOTES[i], true, localBubble);
    stats.sent++;
  }
  function sendChat(text) {
    const t = String(text || "").replace(/[^\x20-\x7e]/g, " ").replace(/\s+/g, " ").trim().slice(0, 48);
    if (!t) return;
    outgoing.chat = { t, q: ++emSeq, at: performance.now() };
    localBubble = bubbleFor(localAnchor, me.color, t, false, localBubble);
    stats.sent++;
  }

  // ---------- netcode ----------
  let backoff = 0;
  let lastNet = 0;
  let inFlight = false;      // one request at a time — see netTick
  let lastRecv = 0;          // arrival time of the previous response
  let pingMs = 0;            // EMA of request round trip
  let ivEma = TICK_MS;       // EMA of snapshot interval (ms) — buffer size follows it
  let ivDev = 25;            // EMA of |interval − mean| (ms) — jitter σ proxy
  let lastSrvNow = null;     // relay/HTTP `now` stamp of the previous snapshot —
                             // the interval rides the SERVER clock, not local
                             // processing time (a janked main thread that
                             // ingests in bursts must not inflate the buffer)
  let delayTarget = 200;     // render-delay target; RENDER_DELAY slews toward it
  let rtClock = null;        // ghost render timeline (ms) — advanced per frame,
                             // never jumped (see frame())
  const stats = { interp: 0, extrap: 0, snaps: 0, sjumps: 0, spawns: 0, leaves: 0, fulls: 0, bumps: 0, bubbles: 0, sent: 0 };
  const bubbleLog = []; // last few bubbles — debug/probe window into what was said
  const angleLerp = (a, b, t) => {
    const d = (((b - a + Math.PI) % TAU) + TAU) % TAU - Math.PI; // shortest arc
    return a + d * t;
  };

  function sampleSelf() {
    const m = game.motor, act = m.action || {};
    const sw = !!(act.anchor && typeof act.anchor === "object" && act.anchor.x != null);
    // pass the game's own action mode through verbatim (ground/air/jump/swing/
    // wall/vault/land/swim) — receivers pose each mode with the game's own
    // math. The dive FLAG rides separately: the dive pose is air/jump + dive.
    const anchor = sw
      ? [+(+act.anchor.x).toFixed(1), +(+act.anchor.y).toFixed(1), +(+act.anchor.z).toFixed(1)]
      : null;
    const td = +act.touchdown;
    return {
      p: [+m.position.x.toFixed(1), +m.position.y.toFixed(1), +m.position.z.toFixed(1)],
      v: [+m.velocity.x.toFixed(1), +m.velocity.y.toFixed(1), +m.velocity.z.toFixed(1)],
      yaw: +m.yaw.toFixed(3), run: +m.runSpeed.toFixed(2),
      m: typeof act.mode === "string" && act.mode ? act.mode.slice(0, 8) : "ground",
      a: anchor,
      h: sw ? (act.hand >= 0 ? 1 : -1) : 0,          // which hand grips
      tn: sw ? +Math.max(0, Math.min(1, +act.tension || 0)).toFixed(2) : 0,
      dv: act.dive ? 1 : 0,                          // dive flag
      cl: Math.max(0, Math.min(150, Math.round(+act.clearance || 0))),
      td: Number.isFinite(td) ? +Math.max(0, Math.min(99, td)).toFixed(2) : 99,
    };
  }

  // ---------- edge relay — the WS fast path ----------
  // One persistent WebSocket to the Cloudflare relay (a Durable Object per
  // room). Snapshots are PUSHED ~33×/s and own state goes out every
  // TICK_WS_MS — cadence stops being "one HTTP round trip", which is what
  // bound the whole netcode before (median 90 ms / p95 340 ms between
  // snapshots, every spike kinking the swing). The HTTP ping-pong below
  // stays as the automatic fallback: relay unreachable → old transport,
  // zero behavior change, same endpoint, same snapshot shape.
  let ws = null, wsOk = false, wsNaSent = false, wsLastPing = 0;
  let wsTimer = null, wsRetry = 600;

  function wsConnect() {
    if (!MP_WS_URL) return;
    if (ws) { try { ws.onclose = null; ws.onerror = null; ws.close(); } catch {} ws = null; }
    wsOk = false;
    wsNaSent = false;
    let sock = null;
    try {
      sock = new WebSocket(MP_WS_URL +
        "?room=" + encodeURIComponent(room) +
        "&pid=" + encodeURIComponent(pid) +
        "&name=" + encodeURIComponent(me.name || "ghost") +
        "&color=" + encodeURIComponent(me.color));
    } catch { sock = null; }
    if (!sock) { wsDown(); return; }
    ws = sock;
    sock.onopen = () => {
      wsOk = true;
      wsRetry = 600;
      lastNet = 0; // the edge tick starts immediately
      dot.style.background = "#6fd08c";
    };
    sock.onmessage = (ev) => {
      let m; try { m = JSON.parse(ev.data); } catch { return; }
      if (!m || typeof m !== "object") return;
      if (m.t === "pong") {
        // pure-link RTT: the relay pongs inline, never through the flush —
        // the chip's ms readout stays a link measurement on both transports
        const rtt = performance.now() - m.ts;
        pingMs = pingMs ? pingMs * 0.8 + rtt * 0.2 : rtt;
        return;
      }
      if (m.t === "hello") {
        // join receipt: carries the room clock (and fullness), no roster yet
        ingest({ players: [], full: !!m.full, age: m.age }, performance.now());
        return;
      }
      if (m.t === "s") ingest(m, performance.now());
    };
    sock.onclose = () => { if (ws === sock) wsDown(); };
    sock.onerror = () => {}; // onclose always follows — one retry path
  }

  function wsDown() {
    wsOk = false;
    wsNaSent = false;
    if (wsTimer != null) return; // a retry is already queued
    wsTimer = setTimeout(() => { wsTimer = null; wsConnect(); }, wsRetry);
    wsRetry = Math.min(15000, wsRetry * 2 + 250);
  }

  function wsReconnect() { // identity changed (name/color) — fresh handshake
    if (!MP_WS_URL) return;
    if (wsTimer != null) { clearTimeout(wsTimer); wsTimer = null; }
    wsRetry = 600;
    wsConnect();
  }

  async function netTick(now) {
    // EDGE fast path: state frames out at a fixed cadence, snapshots arrive
    // pushed — strictly one frame per send, nothing queued, nothing awaited.
    if (wsOk) {
      if (now - lastNet < TICK_WS_MS + backoff) return;
      lastNet = now;
      const first = !wsNaSent;
      wsNaSent = true;
      try {
        ws.send(JSON.stringify({
          t: "s", s: sampleSelf(),
          em: outgoing.em && now - outgoing.em.at < OUTGOING_MS ? { i: outgoing.em.i, q: outgoing.em.q } : null,
          chat: outgoing.chat && now - outgoing.chat.at < OUTGOING_MS ? { t: outgoing.chat.t, q: outgoing.chat.q } : null,
          // the FIRST frame carries the HTTP room-clock age observed at
          // handoff: the relay anchors its epoch to it, so a WS player and an
          // HTTP-fallback peer in one room keep sharing the SAME ambient
          // world (the traffic/npc desync must never come back)
          na: first && roomAge != null ? Math.max(0, roomAge) : undefined,
        }));
        if (now - wsLastPing > 2000) {
          wsLastPing = now;
          ws.send(JSON.stringify({ t: "p", ts: now }));
        }
      } catch {}
      return;
    }
    // HTTP ping-pong fallback. strictly one request in flight: overlapping
    // ticks make responses land out of order and scramble the snapshot
    // buffers (visible rubber-banding). Cadence becomes ping-pong:
    // max(TICK_MS, round-trip time).
    if (inFlight || now - lastNet < TICK_MS + backoff) return;
    lastNet = now;
    inFlight = true;
    try {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 5000); // a hung request must never stall presence —
                                                         // abort 5s + backoff keeps the worst-case
                                                         // cadence under the 12s presence TTL
      const tSend = performance.now();
      const r = await fetch("/api/mp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          room, pid, name: me.name, color: me.color, s: sampleSelf(),
          em: outgoing.em && now - outgoing.em.at < OUTGOING_MS ? { i: outgoing.em.i, q: outgoing.em.q } : null,
          chat: outgoing.chat && now - outgoing.chat.at < OUTGOING_MS ? { t: outgoing.chat.t, q: outgoing.chat.q } : null,
        }),
        signal: ctl.signal,
      }).finally(() => clearTimeout(timer));
      if (!r.ok) throw new Error("http " + r.status);
      const data = await r.json();
      pingMs = pingMs ? pingMs * 0.8 + (performance.now() - tSend) * 0.2 : performance.now() - tSend;
      ingest(data, performance.now());
    } catch (e) {
      backoff = Math.min(5000, backoff * 2 + 600);
      dot.style.background = "#e8a37c";
      chiptext.textContent = `ROOM ${room.toUpperCase()} · SOLO (offline)`;
      setStatus("reaching the rooftops…", "#8a8494");
    } finally {
      inFlight = false;
    }
  }

  // ONE ingestion path for both transports: the relay's snapshot shape
  // mirrors the /api/mp response field-for-field (players[], age, full) plus
  // gone[] — pids whose socket closed, despawned instantly instead of
  // waiting out MISS_TTL.
  function ingest(data, tRecv) {
    const full = !!data.full;
      // the room's world clock (seconds since the room was created): re-anchors
      // the ambient-city phase every tick, in BOTH the live and spectate paths
      if (typeof data.age === "number" && Number.isFinite(data.age) && data.age >= 0) {
        roomAge = data.age;
        roomAgeAt = tRecv;
      }
      if (!full) {
        if (lastRecv) {
          // JITTER-AWARE buffer target. The old buffer tracked the interval
          // MEAN only — every snapshot that arrived late (a routine p95 spike
          // on serverless: median 90 ms, p95 340 ms measured) landed BEYOND
          // the newest snapshot and the ghost spent that gap in pendulum
          // extrapolation, snapping back on arrival — the residual chop.
          // The target is now mean × 1.6 PLUS ≈ 1.9 σ of the interval
          // distribution, so a spiky link automatically gets a deeper buffer
          // while a clean link stays tight. σ rides an EMA of |interval −
          // mean| (cheap, outlier-robust). Outliers beyond 2.5 s still don't
          // count — a tab sleep must not inflate the buffer. On the EDGE link
          // (pushed ~33×/s, low jitter) the floor itself drops to WS_DELAY_MIN.
          // The interval rides the relay's own `now` stamps whenever they
          // exist: the buffer follows the STREAM, never the renderer's
          // frame pile-ups.
          const iv = (typeof data.now === "number" && lastSrvNow != null)
            ? data.now - lastSrvNow
            : tRecv - lastRecv;
          // Outlier ceiling is RELATIVE on the edge stream: a 20 Hz push has
          // no business showing 2 s intervals, and letting them through let
          // every main-thread stall re-inflate the buffer (the ghost lagged
          // forever after one pause). A link that is GENUINELY slower still
          // adapts — the ceiling floats at 4× the running mean (min 600 ms) —
          // while one-off gaps (stalls, tab resumes — 20× the mean) are
          // ignored. HTTP keeps its absolute 2.5 s bound: there the interval
          // IS the RTT and legitimately spikes to p95 ~340 ms.
          const ivMax = wsOk ? Math.max(600, ivEma * 4) : 2500;
          if (iv > 8 && iv < ivMax) {
            const d = iv - ivEma;
            ivEma += d * 0.25;
            ivDev = ivDev * 0.8 + Math.abs(d) * 0.2;
            delayTarget = Math.max(wsOk ? WS_DELAY_MIN : DELAY_MIN,
              Math.min(DELAY_MAX, RENDER_FACTOR * ivEma + (wsOk ? WS_JITTER_K : JITTER_K) * ivDev));
          }
        }
        lastRecv = tRecv;
        lastSrvNow = typeof data.now === "number" ? data.now : null;
        backoff = Math.max(0, backoff / 2);
        dot.style.background = "#6fd08c";
      } else {
        // room full: spectate the incumbents and slow-poll until a spot frees
        stats.fulls++;
        backoff = FULL_BACKOFF;
        dot.style.background = "#e8a37c";
      }
      const seen = new Set();
      for (const p of (data.players || []).slice(0, MAX_GHOSTS)) {
        if (p.pid === pid || !p.s || !Array.isArray(p.s.p)) continue;
        seen.add(p.pid);
        let gh = ghosts.get(p.pid);
        if (!gh) { pendingSpawns.set(p.pid, p); continue; } // frame loop builds staggered
        if (gh.leaving) { gh.leaving = false; gh.leaveT = 0; gh.spawnT = tRecv; } // came back — re-pop
        gh.lastSeen = tRecv;
        const prev = gh.buf.length ? gh.buf[gh.buf.length - 1] : null;
        const st = {
          t: tRecv - Math.min(p.age || 0, 1000),
          p: p.s.p, v: p.s.v, yaw: p.s.yaw, run: p.s.run,
          m: typeof p.s.m === "string" && p.s.m ? p.s.m.slice(0, 8) : "ground",
          h: p.s.h || 0, tn: p.s.tn || 0, dv: p.s.dv ? 1 : 0,
          cl: p.s.cl || 0, td: p.s.td || 0,
          a: Array.isArray(p.s.a) ? p.s.a : null,
        };
        if (prev && st.t <= prev.t) st.t = prev.t + 1; // arrival jitter can't reorder the buffer
        // angular velocity from the last two snapshots: facing keeps turning
        // through extrapolation instead of freezing (freeze reads as stutter)
        if (prev) {
          const dts = (st.t - prev.t) / 1000;
          if (dts > 0.03 && dts < 1.5) {
            const d = (((st.yaw - prev.yaw + Math.PI) % TAU) + TAU) % TAU - Math.PI;
            gh.yawV = Math.max(-7, Math.min(7, (d / dts) * 0.55 + (gh.yawV || 0) * 0.45));
          }
        }
        // emotes/chat ride the presence row: a per-client monotonic q means
        // each message bubbles exactly once, no matter how often we re-read it
        if (p.s.em && (p.s.em.q || 0) > gh.emQ) {
          gh.emQ = p.s.em.q || 0;
          gh.bubble = bubbleFor(gh.group, gh.color, EMOTES[p.s.em.i % EMOTES.length], true, gh.bubble);
        }
        if (p.s.chat && p.s.chat.t && (p.s.chat.q || 0) > gh.chatQ) {
          gh.chatQ = p.s.chat.q || 0;
          gh.bubble = bubbleFor(gh.group, gh.color, p.s.chat.t, false, gh.bubble);
        }
        gh.buf.push(st);
        stats.snaps++;
        if (gh.buf.length > 10) gh.buf.shift();
        if (gh.tag && gh.name !== p.name) { gh.name = p.name; }
      }
      // relay instant-departures: their socket closed — shrink out NOW
      for (const gp of data.gone || []) leaveGhost(gp);
      for (const other of ghosts.keys()) if (!seen.has(other)) {
        const og = ghosts.get(other);
        if (!og.leaving && performance.now() - og.lastSeen > MISS_TTL) leaveGhost(other);
      }
      for (const key of pendingSpawns.keys()) if (!seen.has(key)) pendingSpawns.delete(key);
      // roster panel: self first, then everyone we can see; a room-full
      // spectator isn't in the room, so they only list the incumbents
      const list = [];
      if (!full) list.push({ name: me.name, color: me.color, you: true });
      for (const p of (data.players || [])) if (p.pid !== pid && p.s) list.push({ name: p.name, color: p.color, you: false });
      renderRoster(list);
      const mates = seen.size;
      const pms = Math.round(pingMs);
      const edgeTag = wsOk ? " · EDGE" : "";
      chiptext.textContent = full
        ? `ROOM ${room.toUpperCase()} · FULL (12/12) — watching`
        : `ROOM ${room.toUpperCase()} · ${mates} ROOFMATE${mates === 1 ? "" : "S"} · ${pms}ms${edgeTag}`;
      // link quality at a glance: the dot that used to mean only "online"
      dot.style.background = full ? "#e8a37c"
        : pms < 150 ? "#6fd08c" : pms < 350 ? "#ffb547" : "#e8a37c";
      const smN = stats.interp + stats.extrap;
      const smooth = smN ? Math.round((100 * stats.interp) / smN) : 100;
      setStatus(full ? "room is full — you're watching from the roof" : (joined() ? `live · ${smooth}% smooth` : "enter a name to introduce yourself"),
        full ? "#e8a37c" : "#8a8494");
  }

  // ---------- per-frame update ----------
  // (ingest lives above — shared by the edge relay and the HTTP fallback)
  let prevT = performance.now();
  function frame() {
    requestAnimationFrame(frame);
    if (document.hidden) return;
    const now = performance.now();
    const dt = Math.min(0.1, (now - prevT) / 1000);
    prevT = now;

    // RENDER CLOCK — the fix for the residual chop. rt (the ghost render
    // time) used to be recomputed every frame as now − RENDER_DELAY, and
    // RENDER_DELAY itself could move tens of ms at every snapshot: the
    // bracket search jumped forward/backward, kinking the swing at every
    // snapshot edge. Now the delay SLEWS toward its target (fill 110 ms/s,
    // drain 45 ms/s — both read as momentum, never a jump) and the render
    // timeline advances at exactly 1 ms/ms, warping ≤ ±16% to close any
    // residual gap — a swing running 16% fast/slow for a moment reads as
    // the pendulum hanging or surging, never as a stutter. Big desyncs
    // (fresh join, tab resume) still snap (>400 ms off).
    const td2 = delayTarget - RENDER_DELAY;
    const slew = (td2 > 0 ? SLEW_GROW : SLEW_SHRINK) * dt;
    RENDER_DELAY += Math.max(-slew, Math.min(slew, td2));
    const rtT = now - RENDER_DELAY;
    if (rtClock == null || Math.abs(rtT - rtClock) > 400) rtClock = rtT;
    else rtClock += dt * 1000 * (1 + Math.max(-RT_WARP, Math.min(RT_WARP, (rtT - rtClock) / 500)));

    // staggered actor builds: one body per beat — the factory paints two
    // 1024² canvases per character, a whole crowd at once would hitch
    if (pendingSpawns.size && now - lastSpawnAt > SPAWN_STAGGER) {
      for (const [pidP, rec] of pendingSpawns) {
        pendingSpawns.delete(pidP);
        if (ghosts.has(pidP)) break;
        try { spawnGhost(rec); stats.spawns++; } catch (e) { console.warn("[mp] ghost build failed:", e?.message || e); }
        lastSpawnAt = now;
        break;
      }
    }

    const mpSelf = game.motor.position;
    locBegin();
    for (const [pidOther, gh] of ghosts) {
      // spawn pop / leave shrink — SCALE only (the body materials are per
      // actor but pop/scale reads better than an opacity dance)
      if (gh.leaving) {
        const k = Math.min(1, (now - gh.leaveT) / LEAVE_MS);
        gh.group.scale.setScalar(Math.max(0.001, 1 - k * k * k));
        releaseWeb(gh);
        locUpdate(pidOther, gh, mpSelf); // keeps the chip hidden while shrinking out
        if (k >= 1) { stats.leaves++; removeGhost(pidOther); }
        continue; // frozen while shrinking out
      }
      if (gh.spawnT) {
        const k = Math.min(1, (now - gh.spawnT) / SPAWN_MS);
        const q = k - 1; // easeOutBack: 0 → overshoot ~1.1 → 1
        gh.group.scale.setScalar(Math.max(0.001, 1 + 2.70158 * q * q * q + 1.70158 * q * q));
        if (k >= 1) { gh.spawnT = 0; gh.group.scale.setScalar(1); }
      }
      const buf = gh.buf;
      if (!buf.length) continue;
      const rt = rtClock;
      // find bracketing snapshots
      let a = buf[0], b = buf[buf.length - 1];
      for (let i = 0; i < buf.length - 1; i++) {
        if (buf[i].t <= rt && buf[i + 1].t >= rt) { a = buf[i]; b = buf[i + 1]; break; }
      }
      // teleport / respawn: consecutive snapshots far apart must NOT blend —
      // sweeping a ghost across the city reads as desync. Jump straight to b.
      const jump = Math.hypot(b.p[0] - a.p[0], b.p[1] - a.p[1], b.p[2] - a.p[2]);
      if (jump > SNAP_DIST) { a = b; stats.sjumps++; }
      const span = Math.max(1, b.t - a.t);
      const alpha = Math.max(0, Math.min(1, (rt - a.t) / span));
      const ex = Math.max(0, rt - b.t); // extrapolation beyond newest snapshot
      if (ex > 0) stats.extrap++; else stats.interp++;
      // decaying-velocity extrapolation: integrates v·(1−t/τ) so a starved
      // ghost glides to a stop instead of overshooting and snapping back
      const exT = Math.min(ex, Math.max(150, RENDER_DELAY * 1.3)) / 1000;
      const exs = exT < EX_TAU ? exT - (exT * exT) / (2 * EX_TAU) : EX_TAU / 2;
      // cubic Hermite between snapshots with the reported velocities as
      // tangents: arcs (swings, jumps, falls) stay arcs instead of being cut
      // into 150 ms chords — that chord-cutting was the residual chop
      const spanS = span / 1000;
      const u2 = alpha * alpha, u3 = u2 * alpha;
      const h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + alpha;
      const h01 = 3 * u2 - 2 * u3, h11 = u3 - u2;
      const av = a.v || ZV, bv = b.v || ZV;
      let hx = h00 * a.p[0] + h10 * spanS * av[0] + h01 * b.p[0] + h11 * spanS * bv[0];
      let hy = h00 * a.p[1] + h10 * spanS * av[1] + h01 * b.p[1] + h11 * spanS * bv[1];
      let hz = h00 * a.p[2] + h10 * spanS * av[2] + h01 * b.p[2] + h11 * spanS * bv[2];
      // tangent-anomaly guard: hermite overshoots when velocity flips under it
      // (landing impact, hard reversal) — fall back to the linear blend when
      // the curve strays implausibly far from the chord
      const dev = Math.abs(hx - (a.p[0] + (b.p[0] - a.p[0]) * alpha))
        + Math.abs(hy - (a.p[1] + (b.p[1] - a.p[1]) * alpha))
        + Math.abs(hz - (a.p[2] + (b.p[2] - a.p[2]) * alpha));
      if (dev > Math.max(0.8, 0.3 * jump)) {
        hx = a.p[0] + (b.p[0] - a.p[0]) * alpha;
        hy = a.p[1] + (b.p[1] - a.p[1]) * alpha;
        hz = a.p[2] + (b.p[2] - a.p[2]) * alpha;
      }
      // EXTRAPOLATION, two flavours:
      //   free fall / run — straight line along the velocity, decaying;
      //   SWING — rotation on the rope sphere. A swing arc curves away from
      //   the velocity tangent every frame, so linear extrapolation drifts
      //   off the arc and SNAPS BACK each time a snapshot lands (the residual
      //   "choppy swing-away"). Rotating the hermite point around the pendulum
      //   axis (r̂ × tangential direction) by ω·t stays exactly on the arc.
      let px = hx + bv[0] * exs;
      let py = hy + bv[1] * exs;
      let pz = hz + bv[2] * exs;
      if (ex > 0 && b.m === "swing" && Array.isArray(b.a) && b.a.length >= 3) {
        const axr = +b.a[0] || 0, ayr = +b.a[1] || 0, azr = +b.a[2] || 0;
        const rx = hx - axr, ry = hy - ayr, rz = hz - azr;
        const rl = Math.hypot(rx, ry, rz);
        const vl = Math.hypot(bv[0], bv[1], bv[2]);
        if (rl > 1.2 && vl > 0.01) {
          const rd = (bv[0] * rx + bv[1] * ry + bv[2] * rz) / (rl * rl); // radial share
          const tx = bv[0] - rd * rx, ty = bv[1] - rd * ry, tz = bv[2] - rd * rz;
          const tln = Math.hypot(tx, ty, tz);
          if (tln > 0.01) {
            // axis = r̂ × t̂ (unit) — n × r̂ = t̂, so +angle moves along the swing
            const nx = (ry * tz - rz * ty) / (rl * tln);
            const ny = (rz * tx - rx * tz) / (rl * tln);
            const nz = (rx * ty - ry * tx) / (rl * tln);
            const ang = (tln / rl) * exs;
            const ca = Math.cos(ang), sa2 = Math.sin(ang);
            const dn = nx * rx + ny * ry + nz * rz; // ≈0, kept exact by Rodrigues
            px = axr + rx * ca + (ny * rz - nz * ry) * sa2 + nx * dn * (1 - ca);
            py = ayr + ry * ca + (nz * rx - nx * rz) * sa2 + ny * dn * (1 - ca);
            pz = azr + rz * ca + (nx * ry - ny * rx) * sa2 + nz * dn * (1 - ca);
          }
        }
      }
      if (!posOff) {
        // light render damper (~25 ms lag): irons out snapshot-quantization
        // kinks; real teleports still snap because they exceed the threshold.
        // SOFT RECOVERY: the damper runs full-strength for the everyday
        // sub-0.5u tracking, but the rare BIG arrival correction (a network
        // stall's snap-back after extrapolation) is rate-limited — a 2u jerk
        // in one frame reads as a stutter; the same correction glided onto
        // the arc over ~0.3 s reads as the swing surging ahead. Normal
        // operation (err ≤ ~0.5u) is untouched by the cap.
        const gp = gh.group.position;
        const dj = Math.hypot(px - gp.x, py - gp.y, pz - gp.z);
        if (dj > 4) gp.set(px, py, pz);
        else {
          const kd = 1 - Math.exp(-dt * Math.min(42, 21 / Math.max(dj, 1e-4)));
          gp.x += (px - gp.x) * kd; gp.y += (py - gp.y) * kd; gp.z += (pz - gp.z) * kd;
        }
      }
      // face the remote player's reported yaw
      const yaw = angleLerp(a.yaw, b.yaw, alpha) + (gh.yawV || 0) * exs;
      // wrap-safe render damper (same ~25 ms as position): irons the last
      // yaw kinks at snapshot edges without overshooting on flick-stops
      if (gh.yawS == null) gh.yawS = yaw;
      const dyaw = (((yaw - gh.yawS + Math.PI) % TAU) + TAU) % TAU - Math.PI;
      gh.yawS += dyaw * (1 - Math.exp(-dt * 42));
      if (!rotOff) gh.group.rotation.set(0, gh.yawS, 0);

      if (!gh.act) {
        // factory unavailable: static bind-pose body — position/yaw/tag only
        if (gh.tag && engine.camera) billboardInto(gh.tag.quaternion, gh.yawS, engine.camera.quaternion);
        locUpdate(pidOther, gh, mpSelf);
        continue;
      }

      // ---- drive the game's own actor with the synced state ----
      const sa = gh.sa;
      let m = b.m;
      if (poseOverride) {
        if (poseOverride === "dive") { m = "air"; sa.dive = true; }
        else {
          m = poseOverride;
          if (m === "swing") { // debug: arms overhead toward a fake anchor
            (sa.anchor ||= new V3()).set(px, py + 5, pz + 1.5);
            sa.tension = 1; sa.hand = 1;
          }
        }
      } else {
        // SWING CHANNEL — interpolated, not stepped: the anchor/tension/
        // clearance/touchdown arrive quantized every ~150 ms and used to be
        // copied from the newest snapshot verbatim. While interpolating, the
        // WRIST moved smoothly (hermite position) but the ANCHOR teleported
        // between quantized points — the ghost web's sag and length visibly
        // popped at every snapshot edge. Lerp the continuous fields across the
        // same bracket the position uses; discrete fields (hand/dive) stay.
        const aa = Array.isArray(a.a) && a.a.length >= 3 ? a.a : null;
        const ba = Array.isArray(b.a) && b.a.length >= 3 ? b.a : null;
        if (ba) {
          (sa.anchor ||= new V3()).set(+ba[0] || 0, +ba[1] || 0, +ba[2] || 0);
          if (aa && ex <= 0) {
            sa.anchor.x += ((+aa[0] || 0) - sa.anchor.x) * alpha;
            sa.anchor.y += ((+aa[1] || 0) - sa.anchor.y) * alpha;
            sa.anchor.z += ((+aa[2] || 0) - sa.anchor.z) * alpha;
          }
        } else sa.anchor = null;
        sa.hand = b.h || 0;
        sa.tension = typeof b.tn === "number"
          ? (ex <= 0 && typeof a.tn === "number" ? a.tn + (b.tn - a.tn) * alpha : b.tn)
          : 1;
        sa.dive = !!b.dv;
        sa.clearance = ex <= 0 ? (a.cl || 0) + ((b.cl || 0) - (a.cl || 0)) * alpha : (b.cl || 0);
        sa.touchdown = b.td >= 99 || a.td >= 99 || ex > 0 ? (b.td >= 99 ? Infinity : b.td)
          : (a.td || 0) + ((b.td || 0) - (a.td || 0)) * alpha;
      }
      if (m !== sa.mode) {
        // landing absorb scales with the impact we were falling at
        if (m === "land") sa.impact = Math.min(18, Math.max(1.7, Math.abs(av[1] || 0) * 1.15));
        // catching the rope mid-air pops the catch flourish
        if (m === "swing" && sa.mode !== "swing") {
          sa.catchAge = 0;
          sa.catchSpeed = Math.hypot(bv[0] || 0, bv[2] || 0);
        }
        sa.mode = m;
        sa.age = 0;
        gh.mode = m;
        gh.modeSince = now;
      }
      // velocity at render time: interpolated between snapshots, newest once
      // we're extrapolating — the pose leans/glides on the real vector
      const vx = ex > 0 ? bv[0] : av[0] + (bv[0] - av[0]) * alpha;
      const vyy = ex > 0 ? bv[1] : av[1] + (bv[1] - av[1]) * alpha;
      const vz = ex > 0 ? bv[2] : av[2] + (bv[2] - av[2]) * alpha;
      sa.velocity.set(vx, vyy, vz);
      const runI = ex > 0 ? (b.run || 0) : (a.run || 0) + ((b.run || 0) - (a.run || 0)) * alpha;

      // web: the game's own renderer, driven by the synced swing state, with
      // a mod-owned rope behind it. The instance is acquired on the first
      // swing frame; ink keeps stepping for ~0.7 s after the release so its
      // cast/catch/release flicks play out exactly like they do for the local
      // player; the rope hides the moment the swing ends. Wrists are world
      // space, fresh from the update above; the anchor/hand/tension/velocity
      // are the same synced fields the pose math consumed.
      const swinging = sa.mode === "swing" && !!sa.anchor && !poseOff;
      if (swinging) gh.webHold = now + 700;
      const webLive = gh.webHold > now;
      if (!webLive && gh.web) releaseWeb(gh); // flourish done — recycle ink / dispose rope
      else if (webLive) {
        const benched = gh.webBench && now < gh.webBench;
        if (!gh.web && swinging) {
          gh.web = benched ? ropeInstance(gh.group) : acquireWeb();
          if (!gh.web) gh.web = ropeInstance(gh.group); // no ink hook (stale bundle) — rope
          gh.webFails = 0;
        } else if (benched && gh.web && !gh.web.__mpRope) {
          dropWeb(gh); // ink benched mid-swing — the plain rope finishes it
          gh.web = ropeInstance(gh.group);
        }
        gh.webMotor.yaw = gh.yawS;
      }

      // FIXED-STEP GHOST ANIMATION — and why it matters: the game advances its
      // own sim on an accumulator of fixed 1/60 steps (up to 12 per frame), so
      // the LOCAL player's poses march at exactly 60 Hz on any display. Ghosts
      // used to take one 1/60 step PER RENDERED FRAME instead — on a 120 Hz
      // monitor ghost poses ran 2× fast, on a throttled laptop half speed: the
      // residual "choppy swing-away". Accumulate real time and step the actor
      // (and the web renderer, which the game also steps once per fixed step,
      // c.step(p,h8,i,a)) in the same 1/60 quanta — display rate stops mattering.
      gh.acc = Math.min((gh.acc || 0) + dt, 8 * ACTOR_DT); // clamp: no spiral after stalls
      while (gh.acc >= ACTOR_DT - 1e-6) {
        gh.steps++;
        sa.age += ACTOR_DT;      // the game ages its action by the same fixed step
        sa.catchAge += ACTOR_DT;
        if (!poseOff) gh.act.update(game.t, ACTOR_DT, runI, false, sa);
        if (webLive && gh.web) {
          if (swinging || !gh.web.__mpRope) {
            try { gh.web.step(game.t, ACTOR_DT, gh.webMotor, gh.act); gh.webFails = 0; }
            catch {
              // two strikes bench the ink instance for the REST of this swing
              // (the hold keeps refreshing while swinging but the bench is
              // longer, so a broken renderer can never churn out fresh ink
              // meshes per frame) — and the rope takes the swing over
              if (!gh.web.__mpRope && ++gh.webFails >= 2) {
                gh.webBench = now + 800;
                dropWeb(gh); // dropped, not pooled
                gh.web = ropeInstance(gh.group);
                console.warn("[mp] ghost ink web benched — plain rope fallback:", gh.name);
              }
            }
          } else gh.web.reset(); // rope done — hide (disposed at hold expiry)
        }
        gh.acc -= ACTOR_DT;
      }
      // billboard the nametag against the yawed root
      if (gh.tag && engine.camera) billboardInto(gh.tag.quaternion, gh.yawS, engine.camera.quaternion);
      // chat/emote bubble: billboard, pop in, ease out, drop off after BUBBLE_MS
      if (gh.bubble) {
        billboardInto(gh.bubble.mesh.quaternion, gh.yawS, engine.camera.quaternion);
        gh.bubble.mesh.scale.setScalar(bubbleScale(gh.bubble.born, now));
        if (now - gh.bubble.born > BUBBLE_MS) { dropBubbleMesh(gh.bubble); gh.bubble = null; }
      }
      // screen-space friend locator (on-screen chip / off-screen edge chevron)
      locUpdate(pidOther, gh, mpSelf);
    }
    // the local player's bubble shadows the motor (same offsets as ghosts')
    localAnchor.position.set(mpSelf.x, mpSelf.y, mpSelf.z);
    if (localBubble) {
      localBubble.mesh.quaternion.copy(engine.camera.quaternion);
      localBubble.mesh.scale.setScalar(bubbleScale(localBubble.born, now));
      if (now - localBubble.born > BUBBLE_MS) { dropBubbleMesh(localBubble); localBubble = null; }
    }
    // ghost bodies are solid to the local player: push OUT along the horizontal
    // normal. Ghosts themselves never get pushed (snapshot-driven — moving
    // them desyncs the room), and swings are exempt: the rope constraint would
    // fight the nudge. Height window keeps different floors from colliding.
    if (!collOff) {
      const act = game.motor.action || {};
      if (!act.anchor) {
        for (const [, gh] of ghosts) {
          if (gh.leaving || !gh.group) continue;
          const gp = gh.group.position;
          const dy = mpSelf.y - gp.y;
          if (dy > COLLIDE_DY || dy < -COLLIDE_DY) continue;
          const dx = mpSelf.x - gp.x, dz = mpSelf.z - gp.z;
          const d = Math.hypot(dx, dz);
          if (d >= COLLIDE_R) continue;
          let nx = dx / d, nz = dz / d;
          if (!isFinite(nx) || d < 0.05) { nx = 1; nz = 0; } // dead center — shove +x
          const push = Math.min(COLLIDE_R - d, COLLIDE_MAX);
          mpSelf.x += nx * push;
          mpSelf.z += nz * push;
          stats.bumps++;
        }
      }
    }
    // probe hook (test harness only): a tiny flat snapshot per frame, written
    // only when the harness set window.__mpProbeOn — zero cost in real play.
    // __mpProbeLog samples every ~2 s with WALL-CLOCK stamps (Date.now is
    // shared across pages; performance.now is not) so a harness can compare
    // two clients' world clocks at a common moment despite slow evaluates.
    if (window.__mpProbeOn) {
      try {
        window.__mpProbe = {
          at: Date.now(),
          simT: game.t,
          out: wrapDbg.lastOut, age: roomAge, rc: roomClock(), off: clockOff,
          ping: Math.round(pingMs),
          edge: wsOk,
          locs: locChips.size,
          ghosts: [...ghosts.values()].map((g) => {
            const im = g.web && g.web.ink && g.web.ink.inkMesh;
            return {
              m: g.sa.mode, a: !!(g.sa.anchor && g.sa.anchor.x != null),
              web: !!g.web, fb: !!(g.web && g.web.__mpRope), steps: g.steps,
              acc: Math.round((g.acc || 0) * 1000) / 1000,
              ink: im ? { v: !!im.visible, d: im.geometry.drawRange.count } : null,
            };
          }),
        };
        const log = (window.__mpProbeLog ||= []);
        if (!log.length || Date.now() - log[log.length - 1].at > 2000) {
          log.push(window.__mpProbe);
          if (log.length > 240) log.shift();
        }
      } catch {}
    }
    netTick(now);
  }
  wsConnect(); // edge relay first; HTTP ping-pong runs until the socket opens
  requestAnimationFrame(frame);

  // background-tab heartbeat: a hidden tab's rAF stops entirely, so the
  // rAF-driven tick chain dies and the 12s presence TTL expires the player
  // out of the room. A Web Worker's timers are NOT visibility-throttled, so
  // it keeps nudging netTick (which self-throttles via lastNet) every 2.5s
  // no matter the tab state — two tabs of one browser stay in the room together.
  try {
    const hb = new Worker(URL.createObjectURL(new Blob(
      ["setInterval(()=>postMessage(0),2500)"], { type: "text/javascript" })));
    hb.onmessage = () => { if (document.hidden) netTick(performance.now()); };
  } catch {}

  console.info("[mp] ghost city up — room", room, "pid", pid,
    window.__2d5.makeActor ? "(real actors)" : "(STATIC FALLBACK — bundle hook missing)",
    noMakeWeb ? "(web: rope by ?mpnomw)"
      : window.__2d5.makeWeb ? "(web: the game's ink renderer)"
      : "(web: ROPE FALLBACK — makeWeb hook missing from this cached bundle)");
  window.__2d5.mp = {
    room, pid, ghosts,
    get self() { return sampleSelf(); },
    stats,
    bubbleLog,
    sendEmote, sendChat,
    get roster() {
      const l = [...ghosts.entries()].map(([p, g]) => ({ pid: p, name: g.name, color: g.color }));
      l.push({ pid, name: me.name, color: me.color, you: true });
      return l;
    },
    get ping() { return Math.round(pingMs); },
    get edge() { return wsOk; },   // true while the WS fast path is live
    wsReconnect,
    get renderDelay() { return Math.round(RENDER_DELAY); },
    get actors() { return [...ghosts.values()].filter((g) => g.act).length; },
    // shared world clock (debug): room age seconds, applied offset, sampled value
    get roomAge() { return roomAge; },
    get clockOffset() { return clockOff == null ? null : Math.round(clockOff * 1000) / 1000; },
    get roomClock() { const a = roomClock(); return a == null ? null : Math.round(a * 1000) / 1000; },
    get webs() { return [...ghosts.values()].filter((g) => g.web).length; },
    get locators() { return locChips.size; },
    get wrapDbg() { return wrapDbg; },
    // debug/probe hook: force every ghost's action mode at runtime
    pose(m) { poseOverride = typeof m === "string" && m ? m : null; },
  };
}
