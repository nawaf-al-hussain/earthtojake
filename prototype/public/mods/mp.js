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
//     touchdown/clearance/dive) and swinging ghosts draw their rope: a
//     camera-facing ink ribbon streamed from the gripping wrist (the actor's
//     own wrist exit point) to the anchor each frame, sagging when slack —
//     width compensated for camera distance (constant ~screen width, so the
//     web stays readable across the city) and guarded against the
//     along-the-rope view that would collapse it edge-on;
//   • ghost motion: cubic Hermite arcs between snapshots (reported
//     velocities as tangents — swings stay arcs instead of 150 ms chords),
//     angular-velocity yaw extrapolation, decaying-velocity extrapolation
//     (glides to a stop; SWINGS extrapolate as a rotation on the rope sphere
//     instead of a straight line — a swinging ghost never drifts off its arc
//     and snaps back when a snapshot lands), light render dampers on
//     position AND yaw;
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
const RENDER_FACTOR = 1.6; // render buffer ≈ 1.6 × observed snapshot interval
let RENDER_DELAY = 200;    // adaptive, clamped 110–320 ms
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
const ROPE_SEGS = 10;      // ribbon segments, wrist -> anchor

export default async function run({ engine, game, three }) {
  const { V3 } = three;

  // ---------- identity & room ----------
  const qs = new URLSearchParams(location.search);
  const room = (qs.get("room") || "plaza").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 24) || "plaza";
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
    me.name = nameEl.value.replace(/[^\x20-\x7e]/g, "").trim().slice(0, 16) || "Runner";
    save("mp-name", me.name);
    panel.style.display = "none";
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

  // ---------- ghost rope ribbon (drawn while the remote swings) ----------
  // The game streams its own rope from the gripping wrist to the anchor
  // (ip0 draws from actor.wrists). Ghosts get the same read: a camera-facing
  // ribbon through the game's Batch pipeline, positions re-streamed every
  // frame, sagging when the synced tension is low.
  // The texture is built LAZILY at first use: the engine's texture reclaimer
  // (Dst) resizes detached-canvas textures that exist during boot to 1×1 —
  // every mp texture created mid-session (tags, bubbles) renders fine, the
  // one created at mod init did not.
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
  function makeRope(parentGroup) {
    ropeTex ??= buildRopeTex();
    const b = new three.Batch();
    const at = (color, kind, glow = 0) => ({ color, kind, glow, ao: 1 });
    // placeholder corners: a tiny square — real positions stream every frame;
    // fully degenerate quads would push a zero-length normal into the batch
    const e = 0.01;
    for (let i = 0; i < ROPE_SEGS; i++)
      b.quad([0, 0, 0], [e, 0, 0], [e, e, 0], [0, e, 0], at(0xffffff, "paint", 1), [[0, 0], [1, 0], [1, 1], [0, 1]]);
    const name = `mp-rope-${pid}-${tagUniq++}`;
    try {
      // build into the scene, then RE-PARENT into the ghost group — the tag
      // pattern (batch meshes left at the scene root don't render; and keep
      // the default castShadow like the tags — the only mp mesh that shipped
      // with shadow:false never drew). NO `dynamic:true` either: the material
      // factory maps it to defines.IN_MOTION (the movers' instanced vertex
      // path) which displaces foreign meshes out of the world. The streamed
      // buffers are claimed with Nst's own escape hatch instead.
      b.build(engine, { side: three.DoubleSide, map: ropeTex, name });
    } catch { return null; }
    const mesh = engine.scene.getObjectByName(name);
    if (!mesh) return null;
    engine.scene.remove(mesh);
    parentGroup.add(mesh);
    mesh.frustumCulled = false;
    mesh.visible = false;
    // the card shader lights by vertex NORMAL — stream those too (the ribbon
    // faces the camera, so each quad's normal is its own to-eye direction;
    // stale placeholder normals rendered the rope to ink against the sky).
    // NO usage overrides, NO onUploadCallback claims: the engine's Nst pass
    // must be allowed to adopt the geometry exactly like it adopts the tag/
    // bubble cards (empirically, meshes that opt out of Nst never draw; and
    // Hst only reclaims buffers that never needsUpdate'd — ours always have).
    return { mesh, pos: mesh.geometry.attributes.position, nor: mesh.geometry.attributes.normal };
  }
  function disposeRope(gh) {
    const r = gh.rope;
    gh.rope = null;
    if (!r) return;
    if (r.mesh.parent) r.mesh.parent.remove(r.mesh);
    try { r.mesh.geometry.dispose?.(); } catch {}
    try { r.mesh.material.dispose?.(); } catch {} // ropeTex is shared — kept
  }
  // wrist → anchor along a sagging quadratic; quads pushed at build time as
  // (L_i, R_i, R_{i+1}, L_{i+1}) — camera-facing via cross(tangent, toEye),
  // normals streamed with the same to-eye vectors so the ink shader lights it.
  // The mesh lives under the ghost group, so everything is computed in the
  // group's LOCAL frame (world points un-rotated by the group yaw).
  // Built FRESH on every swing entry (and disposed on swing exit): the engine
  // bakes batch meshes by their first-seen vertex state, so a rope that sat
  // through its non-swinging life as a hidden placeholder would never update.
  // Build-then-write-then-render in the same tick is the proven tag/bubble
  // sequence, verified against an in-page control quad.
  // WIDTH: the ribbon is world-space sized (0.11u at the wrist), which reads
  // fine at ~25u but sub-pixel past ~60u — exactly where you WATCH someone
  // swing across the city. The width now scales with the camera distance
  // (constant ~4px screen width), like the game's own screen-space ink nib.
  // COLLAPSE: looking straight along the rope zeroes the cross(tangent,toEye)
  // side vector — fall back to a stable perpendicular so the web never
  // vanishes edge-on.
  function streamRope(gh) {
    const an = gh.sa.anchor;
    const gp = gh.group.position, yaw = gh.group.rotation.y;
    const cR = Math.cos(yaw), sR = Math.sin(yaw);
    const toLocal = (wx, wy, wz) => {
      const dx = wx - gp.x, dz = wz - gp.z;
      return { x: cR * dx - sR * dz, y: wy - gp.y, z: sR * dx + cR * dz };
    };
    const wW = gh.act.wrists[gh.sa.hand < 0 ? 1 : 0];
    const wp = toLocal(wW.x, wW.y, wW.z);
    const anL = toLocal(an.x, an.y, an.z);
    const camP = engine.camera.position;
    const cam = toLocal(camP.x, camP.y, camP.z);
    const arr = gh.rope.pos.array;
    const arrN = gh.rope.nor.array;
    const dxa = anL.x - wp.x, dya = anL.y - wp.y, dza = anL.z - wp.z;
    const dist = Math.hypot(dxa, dya, dza) || 0.001;
    const sag = (1 - Math.min(1, gh.sa.tension || 1)) * 0.11 * dist;
    const mx = (wp.x + anL.x) / 2, mz = (wp.z + anL.z) / 2;
    const my = (wp.y + anL.y) / 2 - sag;
    let pLx = 0, pLy = 0, pLz = 0, pRx = 0, pRy = 0, pRz = 0, pNx = 0, pNy = 32767, pNz = 0;
    const hw0 = 0.11, hw1 = 0.06; // world-space base; widened per point below
    for (let i = 0; i <= ROPE_SEGS; i++) {
      const t = i / ROPE_SEGS, it = 1 - t;
      const px = it * it * wp.x + 2 * it * t * mx + t * t * anL.x;
      const py = it * it * wp.y + 2 * it * t * my + t * t * anL.y;
      const pz = it * it * wp.z + 2 * it * t * mz + t * t * anL.z;
      const tx = 2 * it * (mx - wp.x) + 2 * t * (anL.x - mx);
      const ty = 2 * it * (my - wp.y) + 2 * t * (anL.y - my);
      const tz = 2 * it * (mz - wp.z) + 2 * t * (anL.z - mz);
      const vx = px - cam.x, vy = py - cam.y, vz = pz - cam.z;
      let sx = ty * vz - tz * vy, sy = tz * vx - tx * vz, sz = tx * vy - ty * vx;
      let sl = Math.hypot(sx, sy, sz);
      const tl = Math.hypot(tx, ty, tz) || 1;
      if (sl < 0.12 * tl) {
        // near-degenerate (view along the rope): rebuild the side vector from
        // a stable reference axis instead of letting the ribbon shrink to nil
        let axr = 0, ayr = 1, azr = 0;                    // local up
        if (Math.abs(ty) > 0.85 * tl) { ayr = 0; azr = 1; } // rope near-vertical → use z
        sx = ty * azr - tz * ayr; sy = tz * axr - tx * azr; sz = tx * ayr - ty * axr;
        sl = Math.hypot(sx, sy, sz) || 1;
      }
      // constant-screen-width: world width grows with camera distance.
      // Screen px = 0.11·wS / (2·viewD·tan(fov/2)) · viewportH — with
      // fov 44° that is 0.11·480/(k·0.808) px: k=26 gave ~2.5px (still
      // hairline past 60u), k=16 gives a true ~4px nib at any distance
      // (cap 10 keeps the far ribbon from growing absurd in world units).
      const viewD = Math.hypot(vx, vy, vz) || 0.001;
      const wS = Math.min(10, Math.max(1, viewD / 16));
      const hw = (hw0 + (hw1 - hw0) * t) * wS;
      sx = sx / sl * hw; sy = sy / sl * hw; sz = sz / sl * hw;
      const el = Math.hypot(vx, vy, vz) || 1;
      const ex = -vx / el, ey = -vy / el, ez = -vz / el; // to-eye (points at camera)
      // the batch's normal attribute is a NORMALIZED Int16Array — pack as v·32767
      const nxq = Math.round(ex * 32767), nyq = Math.round(ey * 32767), nzq = Math.round(ez * 32767);
      if (i > 0) {
        const o2 = (i - 1) * 12;
        arr[o2] = pLx;     arr[o2 + 1] = pLy;  arr[o2 + 2] = pLz;   // L_{i-1}
        arr[o2 + 3] = pRx; arr[o2 + 4] = pRy;  arr[o2 + 5] = pRz;   // R_{i-1}
        arr[o2 + 6] = px + sx; arr[o2 + 7] = py + sy; arr[o2 + 8] = pz + sz;  // R_i
        arr[o2 + 9] = px - sx; arr[o2 + 10] = py - sy; arr[o2 + 11] = pz - sz; // L_i
        arrN[o2] = pNx;     arrN[o2 + 1] = pNy;  arrN[o2 + 2] = pNz;
        arrN[o2 + 3] = pNx; arrN[o2 + 4] = pNy;  arrN[o2 + 5] = pNz;
        arrN[o2 + 6] = nxq; arrN[o2 + 7] = nyq; arrN[o2 + 8] = nzq;
        arrN[o2 + 9] = nxq; arrN[o2 + 10] = nyq; arrN[o2 + 11] = nzq;
      }
      pLx = px - sx; pLy = py - sy; pLz = pz - sz;
      pRx = px + sx; pRy = py + sy; pRz = pz + sz;
      pNx = nxq; pNy = nyq; pNz = nzq;
    }
    gh.rope.pos.needsUpdate = true;
    gh.rope.nor.needsUpdate = true;
    gh.rope.mesh.visible = true;
  }

  // ---------- ghost registry ----------
  // pid -> {act, group, bones, tag, rope, buf[], lastSeen, sa (ghost action), …}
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
      act, group, bones: tpl.bones, tag, rope: null, // built on first swing
      buf: [], lastSeen: performance.now(), mode: "ground", modeSince: performance.now(),
      color: rec.color, name: rec.name, yawS: null,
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
    engine.scene.remove(gh.group);
    dropBubbleMesh(gh.bubble);
    disposeRope(gh);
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

  async function netTick(now) {
    // strictly one request in flight: overlapping ticks make responses land
    // out of order and scramble the snapshot buffers (visible rubber-banding).
    // Cadence becomes ping-pong: max(TICK_MS, round-trip time).
    if (inFlight || now - lastNet < TICK_MS + backoff) return;
    lastNet = now;
    inFlight = true;
    const self = sampleSelf();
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
          room, pid, name: me.name, color: me.color, s: self,
          em: outgoing.em && now - outgoing.em.at < OUTGOING_MS ? { i: outgoing.em.i, q: outgoing.em.q } : null,
          chat: outgoing.chat && now - outgoing.chat.at < OUTGOING_MS ? { t: outgoing.chat.t, q: outgoing.chat.q } : null,
        }),
        signal: ctl.signal,
      }).finally(() => clearTimeout(timer));
      if (!r.ok) throw new Error("http " + r.status);
      const data = await r.json();
      pingMs = pingMs ? pingMs * 0.8 + (performance.now() - tSend) * 0.2 : performance.now() - tSend;
      const tRecv = performance.now();
      const full = !!data.full;
      if (!full) {
        if (lastRecv) {
          // adaptive buffer: follow the observed snapshot interval so the render
          // time stays bracketed between two fresh snapshots. Ignore outliers
          // (GC pauses, tab sleeps) — they inflate the buffer and make ghosts
          // visibly trail reality.
          const iv = tRecv - lastRecv;
          if (iv > 30 && iv < 2500) {
            const ema = RENDER_DELAY / RENDER_FACTOR;
            RENDER_DELAY = Math.max(110, Math.min(320, RENDER_FACTOR * (ema * 0.7 + iv * 0.3)));
          }
        }
        lastRecv = tRecv;
        backoff = Math.max(0, backoff / 2);
        dot.style.background = "#6fd08c";
      } else {
        // room full: spectate the incumbents and slow-poll until a spot frees
        stats.fulls++;
        backoff = FULL_BACKOFF;
        dot.style.background = "#e8a37c";
      }
      const seen = new Set();
      for (const p of data.players.slice(0, MAX_GHOSTS)) {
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
      for (const other of ghosts.keys()) if (!seen.has(other)) {
        const og = ghosts.get(other);
        if (!og.leaving && performance.now() - og.lastSeen > MISS_TTL) leaveGhost(other);
      }
      for (const key of pendingSpawns.keys()) if (!seen.has(key)) pendingSpawns.delete(key);
      // roster panel: self first, then everyone we can see; a room-full
      // spectator isn't in the room, so they only list the incumbents
      const list = [];
      if (!full) list.push({ name: me.name, color: me.color, you: true });
      for (const p of data.players) if (p.pid !== pid && p.s) list.push({ name: p.name, color: p.color, you: false });
      renderRoster(list);
      const mates = seen.size;
      chiptext.textContent = full
        ? `ROOM ${room.toUpperCase()} · FULL (12/12) — watching`
        : `ROOM ${room.toUpperCase()} · ${mates} ROOFMATE${mates === 1 ? "" : "S"}`;
      setStatus(full ? "room is full — you're watching from the roof" : (joined() ? "live" : "enter a name to introduce yourself"),
        full ? "#e8a37c" : "#8a8494");
    } catch (e) {
      backoff = Math.min(5000, backoff * 2 + 600);
      dot.style.background = "#e8a37c";
      chiptext.textContent = `ROOM ${room.toUpperCase()} · SOLO (offline)`;
      setStatus("reaching the rooftops…", "#8a8494");
    } finally {
      inFlight = false;
    }
  }

  // ---------- per-frame update ----------
  let prevT = performance.now();
  function frame() {
    requestAnimationFrame(frame);
    if (document.hidden) return;
    const now = performance.now();
    const dt = Math.min(0.1, (now - prevT) / 1000);
    prevT = now;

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

    for (const [pidOther, gh] of ghosts) {
      // spawn pop / leave shrink — SCALE only (the body materials are per
      // actor but pop/scale reads better than an opacity dance)
      if (gh.leaving) {
        const k = Math.min(1, (now - gh.leaveT) / LEAVE_MS);
        gh.group.scale.setScalar(Math.max(0.001, 1 - k * k * k));
        disposeRope(gh);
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
      const rt = now - RENDER_DELAY;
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
      const exT = Math.min(ex, Math.max(150, RENDER_DELAY)) / 1000;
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
        if (Array.isArray(b.a) && b.a.length >= 3) (sa.anchor ||= new V3()).set(+b.a[0] || 0, +b.a[1] || 0, +b.a[2] || 0);
        else sa.anchor = null;
        sa.hand = b.h || 0;
        sa.tension = typeof b.tn === "number" ? b.tn : 1;
        sa.dive = !!b.dv;
        sa.clearance = b.cl || 0;
        sa.touchdown = b.td >= 99 ? Infinity : b.td;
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
      sa.age += ACTOR_DT;      // the game ages its action by the same fixed step
      sa.catchAge += ACTOR_DT;
      // velocity at render time: interpolated between snapshots, newest once
      // we're extrapolating — the pose leans/glides on the real vector
      const vx = ex > 0 ? bv[0] : av[0] + (bv[0] - av[0]) * alpha;
      const vyy = ex > 0 ? bv[1] : av[1] + (bv[1] - av[1]) * alpha;
      const vz = ex > 0 ? bv[2] : av[2] + (bv[2] - av[2]) * alpha;
      sa.velocity.set(vx, vyy, vz);
      const runI = ex > 0 ? (b.run || 0) : (a.run || 0) + ((b.run || 0) - (a.run || 0)) * alpha;
      if (!poseOff) gh.act.update(game.t, ACTOR_DT, runI, false, sa);

      // rope: wrist → anchor (wrists are world-space, fresh from the update)
      if (sa.mode === "swing" && sa.anchor && !poseOff && gh.act) {
        if (!gh.rope) { try { gh.rope = makeRope(gh.group); } catch { gh.rope = null; } }
        if (gh.rope) streamRope(gh);
      } else if (gh.rope) {
        disposeRope(gh); // every swing gets a fresh build+write+render tick
      }
      // billboard the nametag against the yawed root
      if (gh.tag && engine.camera) billboardInto(gh.tag.quaternion, gh.yawS, engine.camera.quaternion);
      // chat/emote bubble: billboard, pop in, drop off after BUBBLE_MS
      if (gh.bubble) {
        billboardInto(gh.bubble.mesh.quaternion, gh.yawS, engine.camera.quaternion);
        const pop = Math.min(1, (now - gh.bubble.born) / 140);
        gh.bubble.mesh.scale.setScalar(0.55 + 0.45 * pop);
        if (now - gh.bubble.born > BUBBLE_MS) { dropBubbleMesh(gh.bubble); gh.bubble = null; }
      }
    }
    // the local player's bubble shadows the motor (same offsets as ghosts')
    const mpSelf = game.motor.position;
    localAnchor.position.set(mpSelf.x, mpSelf.y, mpSelf.z);
    if (localBubble) {
      localBubble.mesh.quaternion.copy(engine.camera.quaternion);
      const pop = Math.min(1, (now - localBubble.born) / 140);
      localBubble.mesh.scale.setScalar(0.55 + 0.45 * pop);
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
    netTick(now);
  }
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
    window.__2d5.makeActor ? "(real actors)" : "(STATIC FALLBACK — bundle hook missing)");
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
    get renderDelay() { return Math.round(RENDER_DELAY); },
    get actors() { return [...ghosts.values()].filter((g) => g.act).length; },
    // debug/probe hook: force every ghost's action mode at runtime
    pose(m) { poseOverride = typeof m === "string" && m ? m : null; },
  };
}
