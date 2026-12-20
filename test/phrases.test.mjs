// The score plays from sixteen files, a phrase each, two decoded at a time.
// These follow what the sound sets on a stand-in audio clock. Wherever the
// score starts, however late a decoder or a frame comes, what sounds is the
// song at the place the clock has it, once.
import test from 'node:test'
import assert from 'node:assert/strict'
import {bar,song,phrase,guard,lengths,starts} from '../src/sound/scene.js'
import {count,level,held,file,entry} from '../src/sound/phrases.js'
import {fakeAudio,settle} from './audio.mjs'

const cycle=(t,d)=>(t%d+d)%d
const clamp=x=>Math.min(1,Math.max(0,x))
// The encoder and decoder delay of an MP3, and how much longer a file is with it left in.
const delay=1105/48000, padded=1280/48000

// A game with its sound on: frames move the game's clock and the audio clock together.
async function player({t=0,rate=48000,extra=0,store={}}={}){
  const audio=fakeAudio({rate}), restore=audio.install()
  audio.extra=extra
  const storage=globalThis.localStorage
  globalThis.localStorage={getItem:k=>store[k]??null,setItem(){},removeItem(){}}
  const {createSound}=await import('../src/sound.js')
  const sound=createSound()
  // The score as the music, as the radio's Soundtrack.
  if(!store.radio)sound.soundtrack(true)
  const on=sound.start()
  await settle()
  const game={audio,sound,on,t,peak:0,paused:false,
    // Where the score was last started: the game's time and the audio clock's.
    from:null,
    async frame(dt=.05){
      if(!game.paused)game.t+=dt
      if(!audio.ctx)return sound.update({t:game.t})
      audio.ctx.currentTime+=dt
      const sounding=audio.started.some(s=>s.phrase<0&&s.stopped>audio.ctx.currentTime)
      sound.update({t:game.t,x:0,y:60,z:0,mode:'air',age:1,speed:40,peak:game.peak,paused:game.paused})
      if(game.paused)game.from=null
      else if(!sounding||!game.from)game.from={at:cycle(game.t,song),began:audio.ctx.currentTime}
      await settle()
    },
    async run(seconds,each=()=>{},dt=.05){
      for(let i=0;i<Math.round(seconds/dt);i++){
        await game.frame(dt)
        each(audio.ctx?.currentTime)
      }
    },
    // The place in the song the audio clock has reached at time T.
    place:T=>cycle(game.from.at+T-game.from.began,song),
    // What of the score sounds at audio time T: the files' levels added up.
    // Every one of them must be playing the place the clock has.
    heard(T,from=game.from){
      let sum=0
      for(const s of audio.started){
        const into=s.offset+T-s.when
        if(s.phrase<0||T<s.when||T>=s.stopped||into>=lengths.music+extra)continue
        const at=into-(extra?delay:0)-guard
        const part=level(at)*(s.fade===undefined?1:clamp((T-s.fade)/.03))
        if(!part)continue
        sum+=part
        const off=cycle(s.phrase*phrase+at-cycle(from.at+T-from.began,song)+song/2,song)-song/2
        assert(Math.abs(off)<1.01/rate,'Phrase '+s.phrase+' sounds '+off+' s from the score\'s place at '+T)
      }
      return sum
    },
    // The score's sources that have not finished at audio time T.
    alive:T=>audio.started.filter(s=>s.phrase>=0&&T<s.stopped&&s.offset+T-s.when<lengths.music+extra).length,
    restore(){
      restore()
      globalThis.localStorage=storage
    }}
  return game
}

const music=audio=>audio.started.filter(s=>s.phrase>=0)
const whole=(game,T,note='')=>{
  const sum=game.heard(T)
  assert(Math.abs(sum-1)<1e-6,'The score is at '+sum+' of its level at '+T+' '+note)
}

test('sixteen phrases make the song, and the files that meet at a cut add up to it',()=>{
  assert.equal(count,16)
  assert(Math.abs(count*phrase-song)<1e-9)
  assert.equal(Math.round(lengths.music*48000),649600)
  // A file is silent at its two ends and whole between its fades.
  assert.equal(level(-guard),0)
  assert.equal(level(-guard/2),0)
  assert.equal(level(phrase+guard/2),0)
  assert.equal(level(phrase+guard),0)
  for(const t of [guard/2,1,phrase/2,phrase-guard/2])assert.equal(level(t),1)
  for(let t=-guard;t<=guard;t+=guard/64){
    assert(Math.abs(level(t)+level(t+phrase)-1)<1e-9,'Two files make '+(level(t)+level(t+phrase))+' at '+t)
  }
  // The two phrases held are every phrase that sounds, wherever the score stands.
  for(let at=0;at<3*song;at+=.0173){
    const first=held(at)
    for(let n=first-2;n<first+4;n++){
      const sounds=level(at-n*phrase)>0
      assert(!sounds||n===first||n===first+1,'Phrase '+n+' sounds at '+at+' and is not held')
      // And a phrase let go has played its file to the end.
      if(n<first)assert(at-n*phrase>=phrase+guard-1e-9)
    }
  }
  assert.deepEqual([file(0),file(15),file(16),file(35),file(-1)],[0,15,0,3,15])
})

test('a phrase goes on a whole sample frame, late or not, and nowhere once it is over',()=>{
  for(const rate of [48000,44100,16000]){
    const zero=7*rate+123
    const first=n=>(zero+Math.round((n*phrase-guard)*rate))/rate
    // In good time: where it belongs, from its first sample.
    for(const n of [0,1,15,16,40]){
      const cue=entry(n,zero,first(n)-9,rate)
      assert.deepEqual(cue,{when:first(n),skip:0})
      assert(Math.abs(cue.when*rate-Math.round(cue.when*rate))<1e-6)
    }
    // Late: a little ahead of the clock, and as far into the file as that is.
    for(const late of [-.01,0,.02,1.234567,phrase/2,phrase]){
      const now=first(3)+late, cue=entry(3,zero,now,rate)
      assert(cue.when>=now+.05-1e-9&&cue.when<now+.05+1.01/rate)
      assert(Math.abs(cue.when*rate-Math.round(cue.when*rate))<1e-6)
      assert(Math.abs(cue.skip-(cue.when-first(3)))<1e-9)
    }
    // Only silence is left of it, or nothing.
    assert.equal(entry(3,zero,first(3)+phrase+1.5*guard-.05,rate),null)
    assert.equal(entry(3,zero,first(3)+2*phrase,rate),null)
  }
})

test('the score starts anywhere in the song, at the place the clock has it',async()=>{
  for(const rate of [48000,44100,16000]){
    for(const t of [0,.03,37.3,phrase-.07,phrase+.02,5*phrase+guard,song-.04,3*song+100.123]){
      const game=await player({t,rate})
      try{
        await game.frame()
        const now=game.audio.ctx.currentTime, playing=music(game.audio)
        assert(playing.length===1||playing.length===2)
        for(const s of playing){
          assert(s.when>=now+.05-1e-9,'A phrase was started in the past')
          assert(Math.abs(s.when*rate-Math.round(s.when*rate))<1e-6,'A phrase starts between two sample frames')
        }
        // Nothing until it comes in, then a short fade, then the song, with no
        // more frames: the phrase after is already on the clock.
        const enters=Math.min(...playing.map(s=>s.when))
        assert(enters<now+.05+1.01/rate)
        assert.equal(game.heard(enters-.001),0)
        const fading=game.heard(enters+.015)
        assert(fading>0&&fading<1)
        // At 16 kHz a cut falls between two frames: the fade takes it up.
        const exact=rate%3?1e-3:1e-6
        for(let T=enters+.031;T<enters+12;T+=.0137){
          const sum=game.heard(T)
          assert(Math.abs(sum-1)<exact,'The score is at '+sum+' of its level at '+T+', started at '+t)
        }
      }finally{
        game.restore()
      }
    }
  }
})

test('the song goes round, each phrase decoded for its turn and two held',async()=>{
  const game=await player({t:song-20})
  const {audio}=game
  try{
    await game.frame()
    const enters=Math.min(...music(audio).map(s=>s.when))+.031
    await game.run(60,T=>{
      if(T>enters)whole(game,T)
      assert(game.alive(T)<=2,'More than two phrases are held')
    })
    // The city's sheet once; then the phrases in the song's order, round its end.
    assert.deepEqual(audio.decodes,[-1,14,15,0,1,2,3])
    assert.deepEqual(music(audio).map(s=>s.phrase),[14,15,0,1,2,3])
    // Each after the two it started with came in from its first sample, a phrase ahead.
    for(const s of music(audio).slice(2)){
      assert.equal(s.offset,0)
      assert.equal(s.fade,undefined)
      assert(s.when-s.at>phrase-2*guard-.06,'A phrase was set '+(s.when-s.at)+' s ahead')
    }
    // Every file was fetched once, with the city's, before any of it played.
    assert.deepEqual(audio.fetched.slice().sort(),['crossings.mp3',...Array.from({length:count},(_,n)=>'rooftops-'+n+'.mp3')].sort())
  }finally{
    game.restore()
  }
})

test('a slow decoder and frames that stop for seconds leave no hole',async()=>{
  const game=await player({t:2})
  const {audio}=game
  try{
    await game.frame()
    const enters=Math.min(...music(audio).map(s=>s.when))+.031
    const sound=T=>{ if(T>enters)whole(game,T) }
    await game.run(11,sound)
    // The decoder takes ten seconds over the third phrase.
    audio.hold=true
    await game.run(10,sound)
    assert.deepEqual(audio.decodes,[-1,0,1,2])
    assert.deepEqual(music(audio).map(s=>s.phrase),[0,1])
    audio.hold=false
    audio.release()
    await game.run(1,sound)
    assert.deepEqual(music(audio).map(s=>s.phrase),[0,1,2])
    assert.deepEqual([music(audio)[2].offset,music(audio)[2].fade],[0,undefined])
    // No frame for eight seconds, across the cut into the third phrase. The
    // game's clock stands still; the score goes by the audio clock.
    for(let i=0;i<800;i++){
      audio.ctx.currentTime+=.01
      sound(audio.ctx.currentTime)
    }
    assert(game.place(audio.ctx.currentTime)>2*phrase+2)
    await game.run(20,sound)
    assert.deepEqual(music(audio).map(s=>s.phrase),[0,1,2,3,4])
    // The drums come in with the score as the audio clock has it, eight seconds
    // ahead of the game's.
    game.peak=1
    await game.run(4,sound)
    const drums=audio.started.find(s=>s.loop&&Math.abs(s.loopStart-starts.drive)<1e-9)
    assert(drums)
    const apart=(drums.offset-starts.drive-game.place(drums.when))/bar
    assert(Math.abs(apart-Math.round(apart))<1e-9,'The drums came in '+apart+' bars from the score')
    assert(Math.abs(cycle(game.t,song)-game.place(audio.ctx.currentTime))>7.9)
  }finally{
    game.restore()
  }
})

test('held up for longer than is on the clock, the score waits and comes in at its place',async()=>{
  const game=await player({t:2})
  const {audio}=game
  try{
    await game.run(1)
    // Half a minute without a frame: the two phrases on the clock play out.
    let silent=0
    for(let i=0;i<3000;i++){
      audio.ctx.currentTime+=.01
      const sum=game.heard(audio.ctx.currentTime)
      assert(sum<1+1e-6)
      if(!sum)silent++
    }
    assert(silent>300)
    // And the decoder is slow when frames come back.
    audio.hold=true
    await game.run(2,T=>assert.equal(game.heard(T),0))
    assert.deepEqual(audio.decodes,[-1,0,1,2,3])
    audio.hold=false
    audio.release()
    await game.frame()
    const late=music(audio).slice(2)
    assert.deepEqual(late.map(s=>s.phrase),[2,3])
    // The third comes in part-way, faded in; the fourth at its start.
    assert(late[0].offset>5&&late[0].fade===late[0].when)
    assert.deepEqual([late[1].offset,late[1].fade],[0,undefined])
    assert(late[0].when>=audio.ctx.currentTime+.05-1e-9)
    await game.run(15,T=>{ if(T>late[0].when+.031)whole(game,T) })

    // A decoder that has not finished when its phrase is over: the phrase is
    // let go, and the song goes on from the one that is due.
    audio.hold=true
    await game.run(30,T=>assert(game.heard(T)<1+1e-6))
    audio.hold=false
    audio.release()
    const before=music(audio).length
    await game.frame()
    const back=music(audio).slice(before)
    assert(back.length>=1&&back.length<=2)
    await game.run(15,T=>{ if(T>back[0].when+.031)whole(game,T) })
  }finally{
    game.restore()
  }
})

test('paused or hidden, the score stops and is let go; it comes back where the game has it',async()=>{
  const game=await player({t:100})
  const {audio}=game
  try{
    await game.run(3)
    whole(game,audio.ctx.currentTime)
    const stopped=()=>{
      const now=audio.ctx.currentTime
      assert.equal(game.alive(now+.08),0,'A phrase plays on')
    }
    game.paused=true
    await game.frame()
    stopped()
    // The pause lasts; the game's clock does not move, the audio clock does.
    await game.run(7)
    game.paused=false
    await game.frame()
    const again=music(audio).slice(2)
    assert.deepEqual(again.map(s=>s.phrase),[7,8])
    assert(Math.abs(game.place(audio.ctx.currentTime)-103.05)<1e-9)
    await game.run(3,T=>{ if(T>again[0].when+.031)whole(game,T) })

    // The tab is hidden while a phrase is decoding, and shown again before
    // the decoder is done.
    audio.hold=true
    await game.run(2,T=>whole(game,T))
    assert.equal(audio.decodes.at(-1),9)
    assert.deepEqual(music(audio).map(s=>s.phrase),[7,8,7,8])
    globalThis.document.hidden=true
    await game.frame()
    stopped()
    // Only what was held was told to stop: the phrase that had played was let go.
    assert.deepEqual(again.map(s=>s.stopped<Infinity),[false,true])
    globalThis.document.hidden=false
    game.from=null
    await game.frame()
    assert.deepEqual(audio.decodes.slice(-3),[9,8,9])
    audio.hold=false
    audio.release()
    await settle()
    // The score starts over from the game's place, and the phrase decoded for
    // the score that stopped is not played with it.
    const shown=music(audio).slice(4)
    assert.deepEqual(shown.map(s=>s.phrase),[8,9])
    await game.run(12,T=>{
      if(T>shown[0].when+.031)whole(game,T)
      assert(game.alive(T)<=2)
    })
  }finally{
    game.restore()
  }
})

test('with the sound off, nothing is fetched or decoded',async()=>{
  const game=await player({t:50,store:{'swing-sound':'off'}})
  try{
    assert.equal(game.on,false)
    await game.run(1)
    assert.equal(game.audio.ctx,null)
    assert.deepEqual([game.audio.fetched,game.audio.decodes,game.audio.started],[[],[],[]])
  }finally{
    game.restore()
  }
})

test('until the soundtrack is chosen, no phrase is fetched; chosen, it fades in, and left, it fades out',async()=>{
  const game=await player({t:50,store:{radio:true}})
  try{
    await game.run(2)
    assert.deepEqual([game.audio.fetched,music(game.audio)],[['crossings.mp3'],[]])
    assert.equal(game.sound.scored,false)
    game.sound.soundtrack(true)
    await game.run(2)
    assert.equal(game.audio.fetched.length,1+count)
    assert.equal(game.sound.scored,true)
    assert(music(game.audio).length>0,'The score did not come in')
    game.sound.soundtrack(false)
    await game.run(3)
    const now=game.audio.ctx.currentTime
    assert.equal(game.alive(now),0,'The score plays on after it was left')
  }finally{
    game.restore()
  }
})

test('with the music off the score keeps its place, to come in when it is turned on',async()=>{
  const game=await player({t:50,store:{'swing-tune':'off'}})
  try{
    assert.deepEqual([game.on,game.sound.music],[true,false])
    await game.run(1)
    const enters=Math.min(...music(game.audio).map(s=>s.when))+.031
    game.sound.toggleMusic()
    assert.equal(game.sound.music,true)
    await game.run(15,T=>{ if(T>enters)whole(game,T) })
    assert.deepEqual(music(game.audio).map(s=>s.phrase),[3,4,5])
  }finally{
    game.restore()
  }
})

test('a phrase that will not decode is left out, and the song goes on',async()=>{
  const game=await player({t:2})
  const {audio}=game
  audio.broken=1
  try{
    await game.frame()
    const enters=music(audio)[0].when+.031
    await game.run(45,T=>{
      const at=game.place(T), sum=game.heard(T)
      if(T<enters)return
      if(at<phrase-guard/2||at>2*phrase+guard/2)assert(Math.abs(sum-1)<1e-6)
      else if(at>phrase+guard/2&&at<2*phrase-guard/2)assert.equal(sum,0)
      else assert(sum<1+1e-6)
    })
    assert.deepEqual(music(audio).map(s=>s.phrase),[0,2,3,4])
    // Asked for once, and said once.
    assert.equal(audio.decodes.filter(n=>n===1).length,1)
    assert.equal(audio.warnings.length,1)
    assert.equal(audio.warnings[0][0],'Could not load sound')
  }finally{
    game.restore()
  }
})

test('a decoder that leaves the MP3 delay in every phrase is corrected in each',async()=>{
  const game=await player({t:phrase-3,extra:padded})
  const {audio}=game
  try{
    await game.frame()
    const enters=Math.min(...music(audio).map(s=>s.when))+.031
    await game.run(30,T=>{ if(T>enters)whole(game,T) })
    assert.deepEqual(music(audio).map(s=>s.phrase),[0,1,2,3,4])
    for(const s of music(audio).slice(1))assert.equal(s.offset,delay)
  }finally{
    game.restore()
  }
})
