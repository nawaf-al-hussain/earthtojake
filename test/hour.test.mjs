// The hour (game/hour.js): the evening's round as a pure wave of the
// game clock, and the way play.js carries it on the twilight path the
// whole city already reads. The stock game — the switch off — must run
// byte for byte as it always did, so the play-side branch is pinned here
// too: the ramp to state.night's fixed target is the else, not a rewrite.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { hourWave, DUSK_IN, NIGHT_HOLD, DAWN_OUT, DUSK_REST, ROUND } from '../src/game/hour.js'

test('the round: four legs, the dusk in long, the night held, the light back, the rest',()=>{
  assert.equal(DUSK_IN,240,'the dusk deepens over four minutes')
  assert.equal(NIGHT_HOLD,60,'the night holds one')
  assert.equal(DAWN_OUT,120,'the light comes back over two')
  assert.equal(DUSK_REST,120,'the city rests at its own dusk for two')
  assert.equal(ROUND,540,'the round is nine minutes')
})

test('the wave: dusk at zero, night at its whole, the legs eased and never snapping',()=>{
  assert.equal(hourWave(0),0,'the round opens at the stock dusk')
  assert.equal(hourWave(DUSK_IN),1,'full night at the end of the first leg')
  assert.equal(hourWave(DUSK_IN+NIGHT_HOLD),1,'the night holds its whole')
  assert.equal(hourWave(DUSK_IN+NIGHT_HOLD+DAWN_OUT),0,'the light is back by the third leg\'s end')
  assert.equal(hourWave(ROUND-0.001),0,'the rest holds the stock dusk')
  // The eased legs cross their middles at one half, and the shaping
  // curve is the smoothstep the twilight path itself rides.
  assert.equal(hourWave(DUSK_IN/2),.5,'the dusk\'s own middle is its half')
  assert.equal(hourWave(DUSK_IN+NIGHT_HOLD+DAWN_OUT/2),.5,'the light\'s return crosses its half')
  // The easing opens and closes each leg gently: a quarter in, the hour
  // is well under its quarter; a hair before the leg ends, it is not yet
  // the whole.
  assert.ok(hourWave(DUSK_IN*.25)<.16,'the first leg starts slow')
  assert.ok(hourWave(DUSK_IN*.97)>.9,'and settles into the night, no snap')
})

test('the wave: legs run their own way, and never jump',()=>{
  // Rising: the first leg never falls.
  let step=1,up=true
  for(let t=0;t<=DUSK_IN;t+=step)up=up&&hourWave(t)>=hourWave(Math.max(0,t-step))-1e-12
  assert.ok(up,'the dusk only deepens')
  // Holding: the night stands.
  assert.equal(hourWave(DUSK_IN+NIGHT_HOLD*.5),1,'no flicker through the hold')
  // Falling: the third leg never rises.
  step=1
  let down=true
  for(let t=DUSK_IN+NIGHT_HOLD;t<=DUSK_IN+NIGHT_HOLD+DAWN_OUT;t+=step)
    down=down&&hourWave(t)<=hourWave(t-step)+1e-12
  assert.ok(down,'the light only comes back')
  // Resting: the dusk again, still.
  assert.equal(hourWave(ROUND-30),0,'the rest is the stock dusk, held')
})

test('the wave: it wraps, and a clock before the round wraps the same way',()=>{
  assert.equal(hourWave(ROUND),hourWave(0),'the round begins again')
  assert.equal(hourWave(ROUND+DUSK_IN),1,'the second round\'s night')
  assert.equal(hourWave(-60),hourWave(ROUND-60),'a negative clock wraps')
  assert.equal(hourWave(-DUSK_IN),hourWave(ROUND-DUSK_IN),'so does one a leg long')
})

test('the wave: a pure function of the clock — the same t draws the same evening',()=>{
  for(const t of [0,.5,37,120,239.9,240,301,419,420,540,540.5,1080])
    assert.equal(hourWave(t),hourWave(t),'t='+t)
  assert.equal(hourWave(120),hourWave(120),'the same t, the same hour — no wall clock, no random source')
})

// The play side: the hour rides the existing twilight path. The stock
// game (the switch off) must draw byte for byte what it always drew, so
// the old ramp is the else branch, not a replacement.
test('the play side: the hour is the if, the stock ramp is the else, the reset snaps to the clock',()=>{
  const play = readFileSync(new URL('../src/game/play.js',import.meta.url),'utf8')
  assert.match(play,/import \{hourWave\} from '\.\/hour\.js'/,'the hour comes from its own module')
  assert.match(play,/const hourOn=\(\)=>ctx\.look\?\.gain\?\.hour>\.001/,'the switch is the mode on the gains')
  assert.match(play,/if\(hourOn\(\)\)twilight=hourWave\(t\)\n    else twilight\+=Math\.min\(beat,Math\.max\(-beat,\+state\.night-twilight\)\)/,
    'on, the wave of the clock; off, the stock ramp, byte for byte as it ran')
  assert.match(play,/twilight=hourOn\(\)\?hourWave\(t\):\+state\.night/,
    'a reset snaps to the clock the run restarts with')
})
