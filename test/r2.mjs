// A stand-in for a Cloudflare R2 bucket binding, in memory, for the unit
// tests: put, get, head, list and delete, with custom metadata.
export function bucket(){
  const store=new Map
  const object=(key,o)=>({key,size:o.bytes.length,customMetadata:{...o.customMetadata},httpMetadata:{...o.httpMetadata}})
  return {
    store,
    async put(key,value,options={}){
      const bytes=new Uint8Array(await new Response(value).arrayBuffer())
      const o={bytes,customMetadata:options.customMetadata??{},httpMetadata:options.httpMetadata??{}}
      store.set(key,o)
      return object(key,o)
    },
    async get(key){
      const o=store.get(key)
      if(!o)return null
      return {...object(key,o),arrayBuffer:async()=>o.bytes.slice().buffer,text:async()=>new TextDecoder().decode(o.bytes),
        get body(){return new Blob([o.bytes]).stream()}}
    },
    async head(key){
      const o=store.get(key)
      return o?object(key,o):null
    },
    async list({prefix=''}={}){
      return {objects:[...store.keys()].filter(k=>k.startsWith(prefix)).sort().map(k=>object(k,store.get(k))),truncated:false}
    },
    async delete(key){store.delete(key)}
  }
}
