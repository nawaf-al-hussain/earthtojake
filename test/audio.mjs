// A stand-in for the browser's audio graph, for tests of what the sound sets
// on the audio clock. It records every source started, and decodes when told.
import {lengths} from '../src/sound/scene.js'

// audio.started: every source, as {when, offset, phrase (-1: the city's sheet),
// stopped (the audio time it was told to stop, or Infinity), fade (the time a
// fade-in of its own begins), at (the audio time start() was called)}.
// audio.hold: true keeps decodes waiting until audio.release().
// audio.extra: seconds a decoder without gapless support leaves in a file.
// audio.broken: a phrase whose file will not decode.
export function fakeAudio({rate=48000,time=5}={}){
  const audio={started:[],decodes:[],fetched:[],hold:false,extra:0,broken:null,warnings:[],ctx:null}
  const waiting=[]
  audio.release=()=>{for(const go of waiting.splice(0))go()}
  const param=node=>({value:1,setTargetAtTime(){},setValueAtTime(v,when){if(!v)node.fade=when},linearRampToValueAtTime(){}})
  const node=extra=>({connect(to){this.out=to;return to},disconnect(){},...extra})
  const gain=()=>{const made=node({});made.gain=param(made);return made}
  class AudioContext{
    currentTime=time
    sampleRate=rate
    state='running'
    destination=node()
    constructor(){audio.ctx=this}
    resume(){return Promise.resolve()}
    suspend(){return Promise.resolve()}
    // A file is known by its size: the city's sheet one byte, phrase n of the
    // score n+2. Decoding takes the bytes away, as a browser does.
    decodeAudioData(file){
      const phrase=file.byteLength-2
      structuredClone(file,{transfer:[file]})
      audio.decodes.push(phrase)
      const decoded=()=>{
        if(phrase===audio.broken)throw Error('Unable to decode')
        return {duration:phrase<0?0:lengths.music+audio.extra,phrase}
      }
      return audio.hold?new Promise(done=>waiting.push(done)).then(decoded):Promise.resolve().then(decoded)
    }
    createGain(){return gain()}
    createChannelMerger(){return node()}
    createBufferSource(){
      const ctx=this
      const source=node({playbackRate:param({}),
        start(when,offset=0){
          Object.assign(source,{when,offset,phrase:source.buffer.phrase,stopped:Infinity,at:ctx.currentTime,fade:source.out?.fade})
          audio.started.push(source)
        },
        stop(when=ctx.currentTime){source.stopped=Math.min(source.stopped,when)}})
      return source
    }
  }
  // Sets the stand-in in place of the browser's; the function returned puts back what was there.
  audio.install=()=>{
    const names=['AudioContext','document','fetch'], before=names.map(name=>globalThis[name]), warn=console.warn
    globalThis.AudioContext=AudioContext
    globalThis.document={hidden:false,addEventListener(){}}
    globalThis.fetch=async url=>{
      const name=String(url).split('/').pop(), phrase=/^rooftops-(\d+)\.mp3$/.exec(name)
      audio.fetched.push(name)
      return {ok:true,arrayBuffer:async()=>new ArrayBuffer(phrase?2+Number(phrase[1]):1)}
    }
    console.warn=(...words)=>audio.warnings.push(words)
    return ()=>{
      names.forEach((name,i)=>{globalThis[name]=before[i]})
      console.warn=warn
    }
  }
  return audio
}

// Lets fetches and decodes that are ready come back.
export const settle=()=>new Promise(done=>setImmediate(done))
