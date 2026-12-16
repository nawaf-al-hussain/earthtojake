// mp — ghost-city multiplayer for the verbatim game.
//
// Adds other players to the world WITHOUT touching one byte of game logic:
//   • reads local state from window.__2d5.game.motor (position/velocity/yaw/
//     action.mode/action.anchor/action.dive) — read-only;
//   • spawns remote players as clones of the game's own skinned "Rook" mesh
//     (shared geometry/material, deep-cloned skeleton re-bound with the same
//     bone-inverses), posed procedurally from their synced state;
//   • syncs through POST /api/mp (one round trip per tick: send self, receive
//     the room); strictly ONE request in flight (ping-pong cadence — out-of-
//     order responses can't scramble the snapshot buffers), adaptive
//     interpolation buffer ≈1.8× the observed snapshot interval;
//   • ghost motion: cubic Hermite arcs between snapshots (reported velocities
//     as tangents — swings stay arcs instead of 150 ms chords), integrated
//     gait phase (no run-cycle pops at snapshot edges), angular-velocity yaw
//     extrapolation, decaying-velocity extrapolation (glides to a stop
//     instead of overshooting/snap-back), light render dampers on position
//     AND yaw for the last quantization kinks;
//   • real action modes: ground/air/jump/vault/swing/wall/swim/land/dive each
//     get their own procedural pose — the ghost reads as what the remote
//     player is actually doing;
//   • the emote bar & panel buttons never steal keyboard focus: Space keeps
//     jumping after a click (the game ignores Space while a button owns it,
//     and the browser re-fires the focused button on Space keyup);
//   • nametags: canvas-painted Barlow cards using the city-pack card material;
//   • roster panel: the join panel lists everyone in the room (accent dot +
//     name + YOU marker), rebuilt only when membership/names actually change;
//   • chat & emotes: quick emotes (keys 1-6 or the bottom bar) and free text
//     (T opens the input) ride along in the presence blob — receivers pop a
//     canvas bubble over the speaker's head (and over your own) for ~4 s;
//   • ghost bodies are solid to YOU: the local player is pushed out of
//     overlapping ghosts each frame (swings exempt — never fight the rope);
//   • join/leave polish: ghosts POP in (ease-out-back scale) and SHRINK out
//     on their way to despawn — scale only, the body material is shared with
//     the local player so opacity is off the table;
//   • rooms cap at 12: an overflowing joiner spectates the room (it still
//     receives the incumbents) with a FULL chip and slow-polls until a spot
//     frees — it never takes a presence row, so incumbents never see phantoms;
//   • identity (name + accent color) in localStorage, room in the URL (?room=).
//
// Failure containment: every stage is guarded — if the API is unreachable the
// chip reports SOLO and retries with backoff; the game itself is never at risk.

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
const FULL_BACKOFF = 2800; // room-full waiters slow-poll at this cadence
const BUBBLE_MS = 4200;    // chat/emote bubble lifetime over a speaker's head
const OUTGOING_MS = 6000;  // how long your last emote/chat keeps riding the tick
const EMOTES = ["HI!", "NICE!", "HA HA", "WOO!", "FOLLOW ME", "BYE!"];
const COLLIDE_R = 0.62;    // combined body radius: local player vs a ghost
const COLLIDE_DY = 1.9;    // height window — players on different floors don't collide
const COLLIDE_MAX = 0.45;  // per-frame push cap (units)
const ACCENTS = ["e85d4a", "ffb547", "6fd08c", "5aa2e8", "b07fe8", "e85d9e"];
const MP_MODES = new Set(["ground", "air", "jump", "vault", "swing", "wall", "swim", "land", "dive"]);
const ZV = [0, 0, 0];      // snapshot missing a velocity falls back to still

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

  // ---------- clone the game's own skinned character ----------
  let srcMesh = null, srcRoot = null;
  srcRoot = engine.scene.getObjectByName("Rook");
  srcRoot?.traverse((o) => { if (!srcMesh && o.isSkinnedMesh) srcMesh = o; });
  if (!srcMesh) throw new Error("player mesh not found");

  const BoneC = srcMesh.skeleton.bones[0].constructor;
  const SkelC = srcMesh.skeleton.constructor;
  const MeshC = srcMesh.constructor;
  const restQuat = new Map(); // boneName -> cloned rest local quaternion
  const boneIdx = new Map();  // boneName -> index into skeleton.bones

  function cloneSkinned() {
    const srcBones = srcMesh.skeleton.bones;
    const map = new Map();
    for (const b of srcBones) {
      const c = new BoneC();
      c.name = b.name;
      c.position.copy(b.position);
      c.quaternion.copy(b.quaternion);
      c.scale.copy(b.scale);
      restQuat.set(b.name, c.quaternion.clone());
      boneIdx.set(b.name, map.size);
      map.set(b, c);
    }
    for (const b of srcBones) {
      const c = map.get(b);
      const p = b.parent && map.get(b.parent);
      if (p) p.add(c);
    }
    const newBones = srcBones.map((b) => map.get(b));
    // skeleton roots live under the ghost group (mirrors the actor's
    // intermediate group: mesh + root bone as siblings — proven pattern)
    const roots = srcBones.filter((b) => !(b.parent && map.get(b.parent))).map((b) => map.get(b));
    const skel = new SkelC(newBones, srcMesh.skeleton.boneInverses);
    const mesh = new MeshC(srcMesh.geometry, srcMesh.material);
    mesh.name = "ghost-body";
    mesh.position.copy(srcMesh.position);
    mesh.quaternion.copy(srcMesh.quaternion);
    mesh.scale.copy(srcMesh.scale);
    mesh.bind(skel, srcMesh.bindMatrix);
    mesh.bindMode = srcMesh.bindMode;
    mesh.frustumCulled = false;
    mesh.castShadow = srcMesh.castShadow;
    mesh.receiveShadow = srcMesh.receiveShadow;
    return { mesh, roots, bones: newBones };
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

  // ---------- ghost registry ----------
  const ghosts = new Map(); // pid -> {group, mesh, bones, tag, buf[], lastSeen, yawOff}
  function spawnGhost(rec) {
    const parts = cloneSkinned();
    const group = new (srcRoot.constructor)();
    group.name = "ghost:" + rec.pid;
    // land on the first snapshot immediately instead of a frame at the origin
    if (rec.s && Array.isArray(rec.s.p)) group.position.set(+rec.s.p[0] || 0, +rec.s.p[1] || 0, +rec.s.p[2] || 0);
    group.add(parts.mesh);
    for (const r of parts.roots) group.add(r);
    const tag = makeTagPlane(group, makeTagTexture(rec.name, rec.color));
    engine.scene.add(group);
    // the cloned rest pose carries the local player's facing; ghosts rotate
    // RELATIVE to that so remote yaw maps onto the same convention
    const yaw0 = game.motor.yaw;
    const gh = { group, ...parts, tag, buf: [], lastSeen: performance.now(), mode: "ground", poseMode: "ground", modeSince: 0, color: rec.color, name: rec.name, yaw0, runS: 0, gait: Math.random() * TAU, yawV: 0, spawnT: performance.now(), leaving: false, leaveT: 0, emQ: 0, chatQ: 0, bubble: null };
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
    engine.scene.remove(gh.group);
    dropBubbleMesh(gh.bubble);
    gh.group.traverse((o) => { /* shared geo/mat — nothing to dispose */ });
    cur.delete(gh); // pose deltas are keyed per ghost — don't leak across join/leave
    ghosts.delete(pid);
  }

  // ---------- procedural poses (deltas on top of the cloned rest pose) ----------
  const D = (n) => ({ name: n, x: 0, y: 0, z: 0 }); // rotation delta targets, radians
  const POSE_BONES = ["hip", "spine_01", "spine_02", "spine_03", "neck", "head",
    "upperarm_l", "lowerarm_l", "upperarm_r", "lowerarm_r",
    "upperleg_l", "lowerleg_l", "upperleg_r", "lowerleg_r"];
  const cur = new Map(); // ghost -> Map(boneName -> {x,y,z}) current smoothed deltas
  const poseOverride = qs.get("mppose"); // debug: ?mppose=run|swing|dive|air
  const poseOff = qs.has("mpposeoff");   // debug: skip applyPose
  const rotOff = qs.has("mpnorot");      // debug: skip group rotation
  const posOff = qs.has("mpnopos");      // debug: skip group position
  const collOff = qs.has("mpnocollide"); // debug: ghosts phase through you

  // one pose object reused across frames — applyPose consumes it synchronously;
  // allocating ~15 objects per ghost per frame showed up as GC hitches
  const POSE_OUT = {};
  for (const b of POSE_BONES) POSE_OUT[b] = D(b);
  const MODE_ALIAS = { jump: "air", swim: "dive" };

  function targetPose(mode, run, vy, t, gait) {
    const p = POSE_OUT;
    for (const b of POSE_BONES) { const d = p[b]; d.x = 0; d.y = 0; d.z = 0; }
    mode = MODE_ALIAS[mode] || mode;
    // gait is phase-INTEGRATED upstream (frame loop) — sampling sin(t·freq)
    // here would pop whenever freq (run speed) steps at a snapshot edge
    const legSwing = Math.sin(gait);
    const armSwing = Math.sin(gait + Math.PI);
    if (mode === "ground") {
      if (run > 0.6) {
        const amp = 0.55 + Math.min(run, 12) * 0.012; // stride widens with speed
        p.upperleg_l.x = legSwing * amp; p.upperleg_r.x = -legSwing * amp;
        p.lowerleg_l.x = Math.max(0, -legSwing) * 0.75; p.lowerleg_r.x = Math.max(0, legSwing) * 0.75;
        p.upperarm_l.x = armSwing * 0.5; p.upperarm_r.x = -armSwing * 0.5;
        p.lowerarm_l.x = -0.35 - Math.max(0, armSwing) * 0.2;
        p.lowerarm_r.x = -0.35 - Math.max(0, -armSwing) * 0.2;
        p.spine_01.x = 0.10 + Math.min(run, 10) * 0.008;
      } else {
        p.spine_02.x = Math.sin(t * 1.7) * 0.022;      // breathe
        p.upperarm_l.z = 0.05 + Math.sin(t * 1.1) * 0.02;
        p.upperarm_r.z = -0.05 - Math.sin(t * 1.1) * 0.02;
      }
    } else if (mode === "swing") {
      p.upperarm_l.z = 2.45; p.upperarm_r.z = -2.45;   // both arms overhead (rope grip)
      p.lowerarm_l.z = 0.25; p.lowerarm_r.z = -0.25;
      p.upperleg_l.x = 0.22; p.upperleg_r.x = 0.22;
      p.lowerleg_l.x = 0.5; p.lowerleg_r.x = 0.5;
      p.spine_01.x = -0.12; p.head.x = -0.18;
    } else if (mode === "dive") {
      p.upperarm_l.x = 1.7; p.upperarm_r.x = 1.7;      // arms swept back
      p.upperarm_l.z = 0.3; p.upperarm_r.z = -0.3;
      p.spine_01.x = -0.22; p.neck.x = -0.3; p.head.x = -0.15;
      p.upperleg_l.x = 0.12; p.upperleg_r.x = 0.12;
      p.lowerleg_l.x = 0.1; p.lowerleg_r.x = 0.1;
    } else if (mode === "land") {
      // landing absorb: knees bent, arms forward for balance
      p.upperleg_l.x = 0.5; p.upperleg_r.x = 0.5;
      p.lowerleg_l.x = 0.95; p.lowerleg_r.x = 0.95;
      p.upperarm_l.x = -0.4; p.upperarm_r.x = -0.4;
      p.lowerarm_l.x = -0.25; p.lowerarm_r.x = -0.25;
      p.spine_01.x = 0.3; p.spine_02.x = 0.12; p.head.x = -0.1;
    } else if (mode === "vault") {
      // hand-planted vault: lead leg tucked, trail leg sweeping, arms down
      p.upperarm_l.x = 0.95; p.upperarm_r.x = 0.95;
      p.lowerarm_l.x = -0.5; p.lowerarm_r.x = -0.5;
      p.upperleg_l.x = -0.85; p.lowerleg_l.x = 1.25;
      p.upperleg_r.x = -0.25; p.lowerleg_r.x = 0.55;
      p.spine_01.x = 0.18;
    } else if (mode === "wall") {
      // wall cling: both arms overhead bracing, one knee raised
      p.upperarm_l.z = 2.1; p.upperarm_r.z = -2.1;
      p.lowerarm_l.z = 0.3; p.lowerarm_r.z = -0.3;
      p.upperleg_l.x = -0.5; p.lowerleg_l.x = 0.9;
      p.upperleg_r.x = 0.15; p.lowerleg_r.x = 0.35;
      p.spine_01.x = 0.15;
    } else {                                           // air + anything unknown
      if (vy > 1.5) {                                  // leap: arms up, legs tuck
        p.upperarm_l.z = 1.15; p.upperarm_r.z = -1.15;
        p.upperarm_l.x = -0.5; p.upperarm_r.x = -0.5;
        p.upperleg_l.x = -0.45; p.upperleg_r.x = -0.35;
        p.lowerleg_l.x = 0.8; p.lowerleg_r.x = 0.7;
        p.spine_01.x = -0.08;
      } else {                                         // falling: spread, slight flail
        const f = Math.sin(t * 8.5);
        p.upperarm_l.z = 1.25 + f * 0.12; p.upperarm_r.z = -1.25 - f * 0.12;
        p.upperleg_l.x = 0.25 + f * 0.06; p.upperleg_r.x = 0.2 - f * 0.06;
        p.lowerleg_l.x = 0.45; p.lowerleg_r.x = 0.4;
        p.spine_01.x = 0.14;
      }
    }
    return p;
  }

  function applyPose(gh, tgt, dt) {
    let cm = cur.get(gh);
    if (!cm) { cm = new Map(); for (const b of POSE_BONES) cm.set(b, { x: 0, y: 0, z: 0 }); cur.set(gh, cm); }
    // fresh mode transitions catch up faster so ground<->air<->swing reads clean
    const rate = performance.now() - (gh.modeSince || 0) < 350 ? 18 : 11;
    const k = 1 - Math.exp(-dt * rate);
    for (const b of POSE_BONES) {
      const bi = boneIdx.get(b);
      if (bi === undefined) continue;
      const bone = gh.bones[bi];
      const rest = restQuat.get(b);
      const c = cm.get(b);
      const g = tgt[b];
      c.x += (g.x - c.x) * k; c.y += (g.y - c.y) * k; c.z += (g.z - c.z) * k;
      bone.quaternion.copy(rest);
      if (c.x) bone.rotateX(c.x);
      if (c.y) bone.rotateY(c.y);
      if (c.z) bone.rotateZ(c.z);
    }
  }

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
    const anchor = act.anchor && typeof act.anchor === "object" && act.anchor.x != null
      ? [+(+act.anchor.x).toFixed(1), +(+act.anchor.y).toFixed(1), +(+act.anchor.z).toFixed(1)] : null;
    // pass the game's own action mode through verbatim — receivers pose each
    // mode distinctly (ground/air/jump/vault/swing/wall/swim/land/dive)
    const mode = anchor ? "swing" : (act.dive ? "dive" : (MP_MODES.has(act.mode) ? act.mode : "air"));
    return {
      p: [+m.position.x.toFixed(1), +m.position.y.toFixed(1), +m.position.z.toFixed(1)],
      v: [+m.velocity.x.toFixed(1), +m.velocity.y.toFixed(1), +m.velocity.z.toFixed(1)],
      yaw: +m.yaw.toFixed(3), run: +m.runSpeed.toFixed(2),
      m: mode, a: anchor,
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
        if (!gh) { gh = spawnGhost(p); stats.spawns++; }
        if (gh.leaving) { gh.leaving = false; gh.leaveT = 0; gh.spawnT = tRecv; } // came back — re-pop
        gh.lastSeen = tRecv;
        const prev = gh.buf.length ? gh.buf[gh.buf.length - 1] : null;
        gh.mode = p.s.m || "ground";
        if (gh.mode !== gh.poseMode) { gh.poseMode = gh.mode; gh.modeSince = tRecv; }
        if (prev && prev.m !== gh.mode) gh.modeSince = tRecv;
        const st = { t: tRecv - Math.min(p.age || 0, 1000), p: p.s.p, v: p.s.v, yaw: p.s.yaw, run: p.s.run, m: gh.mode, a: p.s.a || null };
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
    const t = now / 1000;

    for (const [pidOther, gh] of ghosts) {
      // spawn pop / leave shrink — SCALE only (opacity would need the body
      // material, which is shared with the local player)
      if (gh.leaving) {
        const k = Math.min(1, (now - gh.leaveT) / LEAVE_MS);
        gh.group.scale.setScalar(Math.max(0.001, 1 - k * k * k));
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
      const px = hx + bv[0] * exs;
      const py = hy + bv[1] * exs;
      const pz = hz + bv[2] * exs;
      if (!posOff) {
        // light render damper (~25 ms lag): irons out snapshot-quantization
        // kinks; real teleports still snap because they exceed the threshold
        const gp = gh.group.position;
        const dj = Math.hypot(px - gp.x, py - gp.y, pz - gp.z);
        if (dj > 4) gp.set(px, py, pz);
        else {
          const kd = 1 - Math.exp(-dt * 42);
          gp.x += (px - gp.x) * kd; gp.y += (py - gp.y) * kd; gp.z += (pz - gp.z) * kd;
        }
      }
      // face the remote player's reported yaw, relative to the cloned rest facing
      const yaw = angleLerp(a.yaw, b.yaw, alpha) + (gh.yawV || 0) * exs;
      if (!rotOff) {
        // wrap-safe render damper (same ~25 ms as position): irons the last
        // yaw kinks at snapshot edges without overshooting on flick-stops
        if (gh.yawS == null) gh.yawS = yaw;
        const dyaw = (((yaw - gh.yawS + Math.PI) % TAU) + TAU) % TAU - Math.PI;
        gh.yawS += dyaw * (1 - Math.exp(-dt * 42));
        gh.group.rotation.set(0, gh.yawS - (gh.yaw0 || 0), 0);
      }
      // pose — velocity interpolated too, so the leap-vs-fall choice stops
      // popping at snapshot edges
      const vy = av[1] + (bv[1] - av[1]) * alpha;
      const mode = poseOverride || b.m;
      // smooth run speed and INTEGRATE the gait phase: sampling sin(t·freq(run))
      // pops when freq steps at snapshot edges; an integrated phase only bends
      gh.runS = (gh.runS || 0) + ((b.run || 0) - (gh.runS || 0)) * (1 - Math.exp(-dt * 6));
      // stride rate scales with real speed now: ~0.9 Hz walk → 2.3 Hz sprint
      gh.gait = (gh.gait || Math.random() * TAU) + dt * (3.4 + Math.min(gh.runS, 12) * 1.05);
      if (!poseOff) applyPose(gh, targetPose(mode, gh.runS, vy, t, gh.gait), dt);
      // billboard the nametag
      if (gh.tag && engine.camera) gh.tag.quaternion.copy(engine.camera.quaternion);
      // chat/emote bubble: billboard, pop in, drop off after BUBBLE_MS
      if (gh.bubble) {
        gh.bubble.mesh.quaternion.copy(engine.camera.quaternion);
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
          mpSelf.x += nx * push; mpSelf.z += nz * push;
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

  console.info("[mp] ghost city up — room", room, "pid", pid);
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
  };
}
