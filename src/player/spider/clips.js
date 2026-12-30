// The Spider-Man clip table: what each animation state plays, how it loops
// and how it paces. Names are the clips kept in the pack (scripts/spider.mjs);
// durations were verified from the asset itself (docs/plans/SPIDER-ANIMATION.md
// §4). Everything the controller needs to decide, and the driver needs to
// play, lives here so tuning never touches logic.

// A state entry:
//   clip     the animation in the pack
//   loop     loops until the state itself changes (fall, walk) — one-shots
//            play out and hand the decision back to the controller
//   pose     no clip: the state is posed by the swing bridge (the game's own
//            procedural rig retargeted — see bridge.js), never the mixer
//   span     seconds a clip-less state lasts on its own (a release holds
//            while the bridge hands the body back to the air clips)
//   pace     metres a second the clip's stride was calibrated for, so the
//            driver can scale time with the ground speed and the feet track
//            what moves under them; estimates, to be tuned against the game
//   fade     the crossfade into this state, in seconds; a landing snaps
//   alt      a second clip of the same state, chosen by speed (the jump from
//            a run plants differently from one from standing)
//   lead     a one-shot that plays before the state's own clip: the zip
//            launches (grapple_to_run), then the flight loop takes over
//            when the launch finishes — the lead is not the flight, and it
//            must never loop
//
// Fallbacks are separate: when a clip is missing from the pack, the
// controller walks down `chains` until it finds one that exists.
// Every state is the game's own procedural rig (bridge.js): the same
// movement()/acrobat() that drives the scene character poses Spider-Man in
// all of them — the gait, the air, the wall, the vault, the zip — so the
// whole feel is the game's own, not a clip library's. `pose` on each entry
// answers no clip while the bridge stands. The clip fields stay: they are
// the pack-only fallback (a build without the scene rig walks `chains` down
// to these, exactly the release-era machine), and `fade` still times the
// bridge weight's ease.
//
//   loop     the state lasts as long as its mode does (fall, walk)
//   pose     no clip: the state is posed by the swing bridge, never the mixer
//   span     seconds a state lasts on its own (a release holds while the rig
//            hands the body over; a one-shot beat — a landing, a vault —
//            holds its beat's length, which the clip once measured)
//   pace     metres a second the fallback clip's stride was calibrated for
//   fade     the ease into this state, in seconds; a landing snaps
export const states = {
  idle:        {clip:'idle', loop:true, pose:true, fade:.25},
  walk:        {clip:'walk', loop:true, pose:true, pace:2.0, fade:.25},
  run:         {clip:'run', loop:true, pose:true, pace:6.8, fade:.2},
  stop:        {clip:'run_stop', pose:true, span:.8, fade:.1},
  crouch:      {clip:'crouch_basic', loop:true, pose:true, fade:.22},
  jump:        {clip:'jump_from_idle_start', alt:'jump_from_run_start', pose:true, span:.5, fade:.14},
  rise:        {clip:'jump_from_idle', alt:'jump_from_run', loop:true, pose:true, fade:.18},
  fall:        {clip:'jump_from_idle_high', loop:true, pose:true, pace:0, fade:.25},
  dive:        {clip:'swing_dive', loop:true, pose:true, fade:.22},
  land:        {clip:'parkour_land_small', alt:'parkour_land_big', pose:true, span:.6, fade:.08},
  vault:       {clip:'jump_over_obstacle1', pose:true, span:.9, fade:.1},
  wallIn:      {clip:'idle_to_wall_idle', pose:true, span:.7, fade:.15},
  wall:        {clip:'wall_idle', loop:true, pose:true, fade:.2},
  wallRun:     {clip:'wall_run', loop:true, pose:true, pace:6.0, fade:.18},
  wallOut:     {clip:'wall_move_to_ground', pose:true, span:.8, fade:.15},
  // Swinging was the first state the rig took over (the catch, the loop,
  // the dive fold, the release); the others followed it.
  swingStart:  {clip:'swing_start_basic', pose:true, span:.5, fade:.24},
  swing:       {clip:'swing_basic_idle', loop:true, pose:true, fade:.2},
  swingHead:   {clip:'swing_basic_headdown', loop:true, pose:true, fade:.3},
  swingQuit:   {clip:'swing_quit', pose:true, span:.34, fade:.16},
  // The zip launches on the line, then flies: grapple_to_run is the launch
  // one-shot (it plays once, exactly as authored), and the flight loops on
  // grapple_flying_idle_loop until the state leaves. The launch finishing is
  // what hands the bones over — see the controller's lead handling.
  zip:         {clip:'grapple_flying_idle_loop', lead:'grapple_to_run', loop:true, pose:true, fade:.12},
  swim:        {clip:'idle', loop:true, pose:true, fade:.3},
}

// What plays instead, closest intent first, when a clip did not make the
// pack. A missing run walks; a missing anything ends at idle; a pack with no
// idle at all holds the last pose (the controller answers `hold`). The
// swing family has no clip to fall back to — it is posed by the bridge or
// not at all (`pose` states answer clip null and the bridge takes the bones).
export const chains = {
  idle:['idle'], walk:['walk','run','idle'], run:['run','walk','idle'],
  stop:['run_stop','idle'], crouch:['crouch_basic','idle'],
  jump:['jump_from_idle_start','jump_from_idle','idle'],
  rise:['jump_from_idle','jump_from_idle_start','fall','idle'],
  fall:['jump_from_idle_high','swing_basic_headdown','idle'],
  dive:['swing_dive','fall','idle'],
  land:['parkour_land_small','parkour_land_big','crouch_basic','idle'],
  vault:['jump_over_obstacle1','parkour_land_small','idle'],
  wallIn:['idle_to_wall_idle','wall_idle','crouch_basic','idle'],
  wall:['wall_idle','crouch_basic','idle'],
  wallRun:['wall_run','wall_idle','run','idle'],
  wallOut:['wall_move_to_ground','crouch_basic','idle'],
  // The bridge's absence (a pack-only build) walks these: the original
  // swing clips, exactly as the release-era machine played them. The zip
  // chain leads with the flight loop; the launch plays through the state's
  // own `lead`, not the chain.
  swingStart:['swing_start_basic','swing_basic_idle','idle'],
  swing:['swing_basic_idle','swing_basic_headdown','idle'],
  swingHead:['swing_basic_headdown','swing_basic_idle','idle'],
  swingQuit:['swing_quit','fall','idle'],
  zip:['grapple_flying_idle_loop','jump_from_run_start','idle'],
  swim:['idle'],
}

// The jump picks its takeoff by the speed along the ground at launch, and
// the landing its weight by the speed the ground was met at — the same
// threshold phases.js uses to tell a step from a roll.
export const bySpeed = {
  jump:{under:'jump_from_idle_start', over:'jump_from_run_start', at:4},
  land:{under:'parkour_land_small', over:'parkour_land_big', at:9},
}

// Ground-speed thresholds. The motor's own gait anchors are walk 2.55 and
// jog 7.6 m/s; the walk/run boundary sits between them and carries a
// hysteresis band (enter run above `run`, drop back below `walk`) so a speed
// hovering at the line does not flicker the gait.
export const speeds = {
  rest:.15,          // under this, idle
  walkOn:.35,        // leave idle above this
  run:4.6,           // leave walk above this
  walk:3.2,          // back to walk under this
  stop:6.0,          // a skid this fast plays the stop
  fallVy:-.6,        // descending past this is falling, not cresting
}
