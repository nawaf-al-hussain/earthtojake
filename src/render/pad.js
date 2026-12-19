import {InterleavedBuffer,InterleavedBufferAttribute} from 'three'

// An Apple graphics card takes vertex fields in steps of four bytes. Where
// a field's step is another length (three 16-bit numbers, three bytes, one
// 16-bit key), the browser makes a second, padded copy of its whole buffer
// at the first draw, and keeps the first one beside it. Padded here instead,
// the buffer is used as it is, and a shader reads the same numbers from it.
// Other cards take the packed form, which is the smaller one.
// spent: told the array a padded copy has taken the place of.
export function padded(a,spent=null){
  const {array,itemSize,count}=a,bytes=array?.BYTES_PER_ELEMENT
  if(!array||a.isInterleavedBufferAttribute||a.isInstancedBufferAttribute||bytes*itemSize%4===0)return a
  const step=Math.ceil(bytes*itemSize/4)*4/bytes,out=new array.constructor(count*step)
  for(let i=0,j=0;j<out.length;j+=step)for(let k=0;k<itemSize;k++)out[j+k]=array[i++]
  spent?.(array)
  const buffer=new InterleavedBuffer(out,step).setUsage(a.usage)
  // The renderer asks the buffer, not the field, whether it holds half floats.
  // Read on this side, such a field gives their raw bits: it is only drawn.
  if(a.isFloat16BufferAttribute)buffer.isFloat16BufferAttribute=true
  const b=new InterleavedBufferAttribute(buffer,itemSize,0,a.normalized)
  b.name=a.name
  return b
}

// What is uploaded for a field, padded or not.
export const bufferOf=a=>a.isInterleavedBufferAttribute?a.data:a

// Pads the fields of a geometry that is only drawn from here on. done: the
// fields padded so far, for those that geometries share. only: which fields.
// spent: told each array a padded copy has replaced, which nothing else may
// hold (a worker lets them go at once: render/free.js).
export function pad(geometry,done=new Map(),only=null,spent=null){
  if(geometry)for(const [name,a] of Object.entries(geometry.attributes)){
    if(only&&!only.includes(a))continue
    if(!done.has(a))done.set(a,padded(a,spent))
    const b=done.get(a)
    if(b!==a)geometry.setAttribute(name,b)
  }
}
