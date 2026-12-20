// The city's sheet of sounds is fetched and decoded once, ahead of the first
// key or tap where the page asks for it then, by a context that plays
// nothing; the tap has only the audio clock to start. Whichever comes first
// it is decoded once, and one that could not be had is asked for again. It
// is kept at the rate it was recorded at, whatever the audio clock's: what
// sounds, and when, is the same.
import test from 'node:test'
import assert from 'node:assert/strict'
import {fakeAudio,settle} from './audio.mjs'

// A page with its sound made, and nothing asked of it yet. frame() is a frame
// of play in the air over the city, which the city's beds sound in.
async function page({store={},...options}={}){
  const audio=fakeAudio(options), restore=audio.install()
  const storage=globalThis.localStorage
  globalThis.localStorage={getItem:k=>store[k]??null,setItem(k,v){store[k]=v},removeItem(k){delete store[k]}}
  const {createSound}=await import('../src/sound.js')
  let t=0
  // The rate the sheet is recorded at.
  return {audio,RATE:48000,createSound,
    frame(sound){
      t+=.05
      if(audio.ctx)audio.ctx.currentTime+=.05
      sound.update({t,x:0,y:60,z:0,mode:'air',age:1,speed:40,peak:0,paused:false})
    },
    // The city's sounds started so far: where in the sheet, when, and how fast.
    sounds:()=>audio.started.filter(s=>s.phrase<0).map(s=>({when:s.when,offset:s.offset,rate:s.playbackRate.value,
      loop:s.loop?[s.loopStart,s.loopEnd]:null,stopped:s.stopped})),
    close(){globalThis.localStorage=storage;restore()}}
}

test('asked ahead, the sheet is fetched and decoded with no tap and no audio clock',async()=>{
  const p=await page()
  try{
    const sound=p.createSound()
    sound.ahead()
    await settle()
    assert.deepEqual(p.audio.fetched,['crossings.mp3'])
    assert.deepEqual(p.audio.decodes,[-1])
    // By a context that only decodes, at the rate the sheet was recorded at,
    // and fetched behind the page's other downloads.
    assert.deepEqual(p.audio.benches,[p.RATE])
    assert.deepEqual(p.audio.asked,['low'])
    assert.equal(p.audio.ctx,null,'An audio clock was made before the tap')
    assert.equal(sound.context,undefined)
    assert.equal(sound.enabled,false)
    // Nothing sounds until a tap.
    p.frame(sound)
    assert.equal(p.audio.started.length,0)
  }finally{p.close()}
})

test('the first tap after it starts the sound at once, and decodes nothing again',async()=>{
  const p=await page()
  try{
    const sound=p.createSound()
    sound.ahead()
    await settle()
    assert.equal(sound.start(),true)
    // The very frame of the tap: no fetch or decode to wait for.
    p.frame(sound)
    assert(p.sounds().length>0,'Nothing sounded in the frame of the tap')
    await settle()
    sound.ahead()
    sound.start()
    await settle()
    assert.deepEqual(p.audio.fetched,['crossings.mp3'])
    assert.deepEqual(p.audio.decodes,[-1])
    assert.deepEqual(p.audio.benches,[p.RATE])
  }finally{p.close()}
})

test('a tap that comes before the sheet is decoded waits for the one decode',async()=>{
  const p=await page()
  try{
    const sound=p.createSound()
    p.audio.hold=true
    sound.ahead()
    await settle()
    assert.deepEqual(p.audio.decodes,[-1])
    assert.equal(sound.start(),true)
    await settle()
    p.frame(sound)
    assert.equal(p.audio.started.length,0,'It sounded before it was decoded')
    // Still the one fetch and the one decode.
    assert.deepEqual(p.audio.fetched,['crossings.mp3'])
    assert.deepEqual(p.audio.decodes,[-1])
    p.audio.release()
    await settle()
    p.frame(sound)
    assert(p.sounds().length>0,'The sheet decoded ahead was lost to the tap')
    assert.deepEqual(p.audio.decodes,[-1])
  }finally{p.close()}
})

test('never asked ahead, the first tap fetches and decodes it, once',async()=>{
  const p=await page()
  try{
    const sound=p.createSound()
    assert.equal(sound.start(),true)
    sound.start()
    await settle()
    assert.deepEqual(p.audio.fetched,['crossings.mp3'])
    assert.deepEqual(p.audio.decodes,[-1])
    // The same way, by a context that only decodes; fetched like any other file.
    assert.deepEqual(p.audio.benches,[p.RATE])
    assert.deepEqual(p.audio.asked,[undefined])
    p.frame(sound)
    assert(p.sounds().length>0)
  }finally{p.close()}
})

test('with the sound off nothing is fetched ahead, and turning it on fetches it then',async()=>{
  const p=await page({store:{'swing-sound':'off'}})
  try{
    const sound=p.createSound()
    sound.ahead()
    await settle()
    assert.deepEqual(p.audio.fetched,[])
    assert.deepEqual(p.audio.benches,[])
    assert.equal(sound.toggle(),true)
    await settle()
    assert.deepEqual(p.audio.fetched,['crossings.mp3'])
    assert.deepEqual(p.audio.decodes,[-1])
  }finally{p.close()}
})

test('a browser with nothing that decodes before a tap decodes at the tap, as before',async()=>{
  for(const lacking of ['none','refused']){
    const p=await page({offline:lacking!=='none'})
    try{
      p.audio.refused=lacking==='refused'
      const sound=p.createSound()
      sound.ahead()
      await settle()
      assert.deepEqual(p.audio.fetched,[],lacking)
      assert.equal(p.audio.ctx,null,lacking)
      assert.equal(sound.start(),true)
      await settle()
      assert.deepEqual(p.audio.fetched,['crossings.mp3'],lacking)
      assert.deepEqual(p.audio.decodes,[-1],lacking)
      assert.deepEqual(p.audio.benches,[],lacking)
      // By the context that plays it, at that one's rate.
      assert.deepEqual(p.audio.rates,[p.audio.ctx.sampleRate],lacking)
      p.frame(sound)
      assert(p.sounds().length>0,lacking)
    }finally{p.close()}
  }
})

test('a sheet that could not be had ahead is asked for again by the tap',async()=>{
  const p=await page()
  try{
    const sound=p.createSound()
    p.audio.missing=true
    sound.ahead()
    await settle()
    assert.equal(p.audio.warnings.length,1)
    assert.match(String(p.audio.warnings[0][0]),/Could not load sound/)
    assert.deepEqual(p.audio.decodes,[])
    p.audio.missing=false
    assert.equal(sound.start(),true)
    await settle()
    assert.deepEqual(p.audio.fetched,['crossings.mp3','crossings.mp3'])
    assert.deepEqual(p.audio.decodes,[-1])
    assert.equal(sound.enabled,true)
    p.frame(sound)
    assert(p.sounds().length>0)
  }finally{p.close()}
})

test('one that fails after the tap leaves the sound waiting for the tap after, as before',async()=>{
  const p=await page()
  try{
    const sound=p.createSound()
    p.audio.broken=-1
    p.audio.hold=true
    sound.ahead()
    await settle()
    assert.equal(sound.start(),true)
    p.audio.release()
    await settle()
    assert.equal(sound.enabled,false)
    assert.equal(p.audio.warnings.length,1)
    p.audio.broken=null
    p.audio.hold=false
    assert.equal(sound.start(),true)
    await settle()
    assert.deepEqual(p.audio.decodes,[-1,-1])
    p.frame(sound)
    assert(p.sounds().length>0)
  }finally{p.close()}
})

test('whatever the rate of the audio clock, the sheet is kept as recorded and every sound starts where and when it did',async()=>{
  // The same frames of play on audio clocks of either common rate.
  const heard=[]
  for(const clock of [48000,44100]){
    const p=await page({rate:clock})
    try{
      const sound=p.createSound()
      sound.ahead()
      await settle()
      assert.deepEqual(p.audio.benches,[p.RATE])
      assert.deepEqual(p.audio.rates,[p.RATE])
      sound.start()
      for(let n=0;n<40;n++)p.frame(sound)
      assert(p.sounds().length>0)
      heard.push(p.sounds())
    }finally{p.close()}
  }
  assert.deepEqual(heard[1],heard[0])
})

test('the page is told the audio clock is about to start, before it is made, and never with the sound off',async()=>{
  const p=await page()
  try{
    const told=[]
    const sound=p.createSound({act:name=>told.push([name,p.audio.ctx===null])})
    sound.ahead()
    await settle()
    assert.deepEqual(told,[],'Fetching and decoding ahead starts no clock')
    assert.equal(sound.start(),true)
    assert.deepEqual(told,[['sound',true]])
    // Running, a later key or tap starts nothing.
    sound.start()
    assert.equal(told.length,1)
  }finally{p.close()}
  const off=await page({store:{'swing-sound':'off'}})
  try{
    const told=[]
    const sound=off.createSound({act:name=>told.push(name)})
    if(sound.enabled===false&&sound.start()===false)assert.deepEqual(told,[])
    else assert.fail('The sound was not off')
  }finally{off.close()}
})

test('a silent page makes no audio clock and fetches nothing, whatever its switches, and writes none of them',async()=>{
  const store={}
  const p=await page({store})
  try{
    const sound=p.createSound()
    assert.deepEqual([sound.on,sound.music],[true,true])
    sound.silence()
    assert.deepEqual([sound.on,sound.music],[false,false])
    sound.ahead()
    assert.equal(sound.start(),false)
    sound.soundtrack(true)
    // The switches stay off, and the browser keeps what the player had.
    assert.equal(sound.toggle(),false)
    assert.equal(sound.toggleMusic(),false)
    assert.equal(sound.set(true),false)
    assert.deepEqual([sound.on,sound.music,sound.enabled,sound.context],[false,false,false,undefined])
    let played=0
    sound.effect(()=>played++)
    for(let i=0;i<20;i++)p.frame(sound)
    await settle()
    assert.deepEqual(p.audio.fetched,[])
    assert.deepEqual(p.audio.decodes,[])
    assert.deepEqual(p.audio.benches,[])
    assert.equal(p.audio.ctx,null)
    assert.equal(p.audio.started.length,0)
    assert.equal(played,0)
    assert.deepEqual(store,{})
    // The page after, not silent, has the sound on as the player left it.
    assert.equal(p.createSound().on,true)
  }finally{p.close()}
})
