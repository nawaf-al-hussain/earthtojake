// Someone who pauses: on show, held, for as long as anyone is shown paused,
// and someone who leaves, by pausing too long or falling silent, fading out
// rather than gone at once.
import test from 'node:test'
import assert from 'node:assert/strict'
import {hold,going,behind,ease,SILENT,FADE,DELAY,LATEST} from '../src/crowd/index.js'
import {blank,PAUSE,PAUSE_EVERY} from '../src/crowd/wire.js'

const slot=()=>({last:0,still:false,until:0,fading:0})
const paused=pausedFor=>Object.assign(blank(),{paused:true,pausedFor})

test('someone paused stays for the pause\'s length, said again each second, then fades', () => {
  const s=slot()
  s.still=true
  hold(s,paused(0),1000)
  // Said again each second: never silent, so held for all of it.
  for(let t=1000;t<1000+PAUSE;t+=50){
    if((t-1000)%PAUSE_EVERY===0)hold(s,paused(Math.floor((t-1000)/1000)),t)
    assert.equal(going(s,t),1,'at '+t)
  }
  // At the end of it, out over half a second, and no more.
  assert.equal(going(s,1000+PAUSE+1),1)
  const from=s.fading
  assert.ok(from>=1000+PAUSE&&from<=1000+PAUSE+1)
  const mid=going(s,from+FADE/2)
  assert.ok(mid>.4&&mid<.6)
  assert.equal(going(s,from+FADE),0)
  assert.equal(FADE,500)
})

test('someone first heard partway through a pause leaves when it ends', () => {
  const s=slot()
  s.still=true
  hold(s,paused(45),5000)
  for(let t=5000;t<5000+PAUSE-45000;t+=1000){hold(s,paused(45+(t-5000)/1000),t);assert.equal(going(s,t),1)}
  assert.equal(going(s,5000+PAUSE-45000+10),1)
  assert.ok(going(s,5000+PAUSE-45000+10+FADE)<=0)
})

test('someone not heard from fades out after the silence, as before', () => {
  const s=slot()
  s.last=2000
  assert.equal(going(s,2000+SILENT),1)
  assert.equal(s.fading,0)
  assert.equal(going(s,2000+SILENT+1),1)
  assert.ok(going(s,2000+SILENT+1+FADE*.75)<.3)
  assert.equal(going(s,2000+SILENT+1+FADE),0)
  // A paused page that stops being able to send at all: the same.
  const p=slot()
  p.still=true
  hold(p,paused(0),0)
  assert.equal(going(p,SILENT),1)
  assert.equal(going(p,SILENT+1),1)
  assert.equal(going(p,SILENT+1+FADE),0)
  assert.equal(SILENT,4000)
})

const drawn=()=>({need:0,want:DELAY,delay:DELAY})

test('someone sent every update is drawn one update behind', () => {
  const s=drawn()
  // The fork's room sends twenty updates a second: gaps of a few tens of
  // ms, and the render holds at the fork's own floor, DELAY.
  for(let i=0;i<50;i++){behind(s,40+(i%3)*10);ease(s,50)}
  assert.ok(s.delay>=DELAY&&s.delay<=DELAY+15,String(s.delay))
})

test('someone sent once a second is drawn a second and a little behind, at once', () => {
  const s=drawn()
  behind(s,1040)
  assert.equal(s.delay,1065)
  for(let i=0;i<20;i++){behind(s,980+(i%2)*60);for(let f=0;f<60;f++)ease(s,1000/60)}
  assert.ok(s.delay>=1065&&s.delay<=1100,String(s.delay))
  // However late, no more than so far behind.
  behind(s,5000)
  assert.equal(s.delay,LATEST)
})

test('someone come near is caught up with over a moment, not leapt to', () => {
  const s=drawn()
  for(let i=0;i<5;i++)behind(s,1000)
  const from=s.delay
  let t=0,last=s.delay
  // Updates every 50 ms now (the fork's twenty a second), frames at 60 a
  // second: the wait comes down to the floor, never leaping ahead.
  while(s.delay>DELAY+1&&t<5000){
    if(t%50<1000/60)behind(s,50)
    ease(s,1000/60);t+=1000/60
    // Never more than a frame's worth closer in a frame: no leap ahead.
    assert.ok(last-s.delay<=1000/60*.71)
    last=s.delay
  }
  assert.ok(t>1000&&t<2500,'caught up in '+t+' ms from '+from)
})
