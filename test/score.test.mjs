import test from 'node:test'
import assert from 'node:assert/strict'
import {bar,song,phrase,session,drive,durations,starts,lengths,guard,createScene} from '../src/sound/scene.js'
import {fakeAudio,settle} from './audio.mjs'

const rate=48000

test('the score loops on a bar line, and eight bars of overdub divide it',()=>{
  // Half-time at 144: a bar is 80000 samples, so every cut falls on a whole one.
  assert.equal(Math.round(bar*rate),80000)
  assert.equal(Math.round(song*rate),128*80000)
  assert.equal(durations.lift,drive)
  assert.equal(Math.round(drive*rate),8*80000)
  // The score is in files of a phrase: eight bars, sixteen to the song.
  assert.equal(Math.round(phrase*rate),8*80000)
  assert(Math.abs(lengths.music-phrase-2*guard)<1e-9)
  for(const t of [0,bar,37.3,song-1e-3,song,song+bar/2,5*song+121.9]){
    const heard={}
    const cue=createScene()
    cue({t,x:0,y:60,z:0,mode:'air',age:1,speed:40,peak:1},(id,name,at)=>{heard[id]=at})
    assert(heard.music>=0&&heard.music<song)
    // Both overdubs sit at the same place in the bar as the score, wherever the loop is.
    for(const id of ['lift','drive']){
      const apart=(heard[id]-heard.music)/bar
      assert(Math.abs(apart-Math.round(apart))<1e-9,id+' is '+apart+' bars from the score at '+t)
    }
  }
})

test('every bass note is one the checkpoint bells can ring over',async()=>{
  const {phrases}=await import('../scripts/sound/score.mjs')
  assert.equal(phrases.length*8*bar,song)
  // The bells climb D E F# A B from 293.66 Hz.
  const bells=new Set([0,2,4,7,9].map(n=>(62+n)%12))
  for(const [kind,bars] of phrases){
    assert.equal(bars.length,8,kind)
    for(const hits of bars)for(const [position,pitch,length] of hits){
      assert(bells.has(pitch%12),'MIDI '+pitch+' is outside the bells')
      assert(position>=0&&position+length<=16.5,'A note runs far into the next bar')
      // The third beat is the snare's.
      assert(position!==8)
    }
  }
  // The loop closes on one held note and opens on a rest, so the cut is in silence.
  assert.deepEqual(phrases.at(-1)[1].at(-1),[[0,30,12.75]])
  assert(phrases[0][1][0][0][0]>0)
})

test('the overdubs are eight bars long and leave headroom',async()=>{
  const {lift,drive:drums}=await import('../scripts/sound/score.mjs')
  for(const take of [lift(),drums()]){
    assert.equal(take.length,8*80000)
    let peak=0
    for(const v of take){
      assert(Number.isFinite(v))
      peak=Math.max(peak,Math.abs(v))
    }
    assert(peak>.2&&peak<.87,'Peak '+peak)
  }
  // The hands of the drive fall on the second and fourth beats, not on the snare's third.
  const take=drums(), level=beat=>{
    let sum=0
    const from=Math.round(beat*bar/4*rate)
    for(let i=from;i<from+2400;i++)sum+=take[i]**2
    return Math.sqrt(sum/2400)
  }
  for(const b of [0,1,2,4,5,6])assert(level(4*b+1)>4*level(4*b+2)&&level(4*b+3)>4*level(4*b+2),'bar '+b)
})

test('the score makes way for the quartet, which keeps its own time',()=>{
  assert.equal(session,48)
  const level=(x,y,z)=>{
    let music=null,room=0
    createScene()({t:10,x,y,z},(id,name,at,rate,loop,l)=>{
      if(id==='music')music=l
      if(name.startsWith('fm')||name.startsWith('room'))room++
    })
    return {music,room}
  }
  // High over the city, clear of the trains, and then on the roof where they play.
  const above=level(0,300,0), roof=level(102.2,25,134.85)
  assert(Math.abs(above.music-.62)<1e-9&&!above.room)
  assert(roof.room>0&&roof.music<.1*above.music+1e-9&&roof.music>0)
})

test('the drums join the score where the audio clock has it',async()=>{
  const audio=fakeAudio(), restore=audio.install(), {started}=audio
  try{
    const {createSound}=await import('../src/sound.js')
    const sound=createSound()
    sound.soundtrack(true)
    assert.equal(sound.start(),true)
    await settle()
    // The game's clock loses a little on every frame, as it does when frames are dropped.
    let t=300
    const frame=async peak=>{
      t+=.047
      audio.ctx.currentTime+=.05
      sound.update({t,x:0,y:60,z:0,mode:'air',age:1,speed:40,peak})
      await settle()
    }
    for(let i=0;i<400;i++)await frame(0)
    const voice=start=>started.find(s=>s.loop&&Math.abs(s.loopStart-start)<1e-9)
    // The score is wherever any one of its phrases is: they share one clock.
    const music=started.find(s=>s.phrase>=0), lift=voice(starts.lift)
    const score=when=>music.phrase*phrase+music.offset-starts.music+when-music.when
    assert(music&&lift&&!voice(starts.drive))
    // The lift began on the same frame as the score, and within a sample of it.
    assert.equal(lift.at,music.at)
    const together=(lift.offset-starts.lift-score(lift.when))/bar
    assert(Math.abs(together-Math.round(together))<1/rate/bar,'The lift came in '+together+' bars from the score')
    for(let i=0;i<40;i++)await frame(1)
    const drums=voice(starts.drive)
    assert(drums&&drums.when>music.when+19)
    const apart=(drums.offset-starts.drive-score(drums.when))/bar
    assert(Math.abs(apart-Math.round(apart))<1e-9,'The drums came in '+apart+' bars from the score')
    // The game's own clock had drifted by more than a beat by then.
    const drift=(t-300-(audio.ctx.currentTime-5))/bar
    assert(Math.abs(drift-Math.round(drift))>.15)
    sound.toggle()
  }finally{
    restore()
  }
})
