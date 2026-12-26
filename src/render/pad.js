import {DataUtils,Float16BufferAttribute,InterleavedBuffer,InterleavedBufferAttribute} from 'three'

// An Apple graphics card takes vertex fields in steps of four bytes. Where
// a field's step is another length (three 16-bit numbers, three bytes, one
// 16-bit key), the browser makes a second, padded copy of its whole buffer
// at the first draw, and keeps the first one beside it. Padded here instead,
// the buffer is used as it is, and a shader reads the same numbers from it.
// Other cards would take the packed form, a little smaller where a field is
// not folded (below); every device is given the padded one, so that there
// is one layout to draw, to weigh and to prove.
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

// The island's surfaces keep a kind (a whole number), glow and shade as
// three 16-bit floats beside a colour of three bytes and a normal of three,
// and the far tier the cell of the tile that hides it as a 16-bit float of
// its own. Padded, the colour and the normal each leave a byte spare, the
// surface a half and the cell a half more. Folded, the kind goes into the
// colour's fourth byte, glow and shade become a field of two (shine), and
// where there is a cell, the kind and the cell are one number, kind + 16 *
// cell, its low byte the colour's fourth and its high one the normal's,
// read as a field of four (bearing) over the normal's bytes: eight bytes a
// vertex of the far tier, four of any other. A colour of four numbers gives
// the material its other program (USE_COLOR_ALPHA), which reads them where
// they now are (render/wash.vert), the same numbers to the bit. A geometry
// without a cell is folded only where asked (plain), as only some of the
// materials that draw such fields know the other program. One whose kinds
// are not whole numbers from 0 to 255 (0 to 15 beside a cell), whose cells
// pass 2047, or whose fields another shares (done), is left as it is.
// Returns whether it was folded.
export function folded(geometry,done=new Map(),spent=null,plain=false){
  const {normal,color,surface,cell}=geometry.attributes
  const has=cell!==undefined
  if(has&&(!cell.isFloat16BufferAttribute||cell.itemSize!==1||!(normal?.array instanceof Int8Array)||normal.itemSize!==3||!normal.normalized)||
    !has&&!plain||!surface?.isFloat16BufferAttribute||surface.itemSize!==3||
    !(color?.array instanceof Uint8Array)||color.itemSize!==3||!color.normalized||
    [color,surface,...has?[cell,normal]:[]].some(a=>done.has(a)||a.isInterleavedBufferAttribute||!(a.array instanceof Uint8Array||a.array instanceof Uint16Array||a.array instanceof Int8Array)))return false
  const n=color.count,rgb=color.array,s=surface.array,c=cell?.array,word=new Uint16Array(n)
  for(let i=0;i<n;i++){
    const k=DataUtils.fromHalfFloat(s[3*i]),at=has?DataUtils.fromHalfFloat(c[i]):0
    if(!(k>=0&&k<=(has?15:255)&&Math.floor(k)===k)||Object.is(k,-0)||!(at>=0&&at<=2047&&Math.floor(at)===at)||Object.is(at,-0))return false
    word[i]=k+16*at
  }
  const tint=new Uint8Array(4*n),glows=new Float16BufferAttribute(2*n,2),shine=glows.array
  for(let i=0;i<n;i++){
    tint[4*i]=rgb[3*i];tint[4*i+1]=rgb[3*i+1];tint[4*i+2]=rgb[3*i+2];tint[4*i+3]=has?word[i]&255:word[i]
    shine[2*i]=s[3*i+1];shine[2*i+1]=s[3*i+2]
  }
  const colours=new InterleavedBuffer(tint,4).setUsage(color.usage)
  geometry.setAttribute('color',Object.assign(new InterleavedBufferAttribute(colours,4,0,true),{name:color.name}))
  geometry.setAttribute('shine',glows.setUsage(surface.usage))
  geometry.deleteAttribute('surface')
  if(has){
    const xyz=normal.array,facing=new Int8Array(4*n)
    for(let i=0;i<n;i++){facing[4*i]=xyz[3*i];facing[4*i+1]=xyz[3*i+1];facing[4*i+2]=xyz[3*i+2];facing[4*i+3]=word[i]>>8}
    const turned=new InterleavedBuffer(facing,4).setUsage(normal.usage)
    geometry.setAttribute('normal',Object.assign(new InterleavedBufferAttribute(turned,3,0,true),{name:normal.name}))
    geometry.setAttribute('bearing',new InterleavedBufferAttribute(turned,4,0,true))
    geometry.deleteAttribute('cell')
  }
  // Let go only once all of them are read.
  for(const a of [color,surface,...has?[cell,normal]:[]])spent?.(a.array)
  return true
}

// Pads the fields of a geometry that is only drawn from here on. done: the
// fields padded so far, for those that geometries share. only: which fields.
// spent: told each array a padded copy has replaced, which nothing else may
// hold (a worker lets them go at once: render/free.js). The far tier's
// fields are folded first, where they can be (folded, above).
export function pad(geometry,done=new Map(),only=null,spent=null){
  if(geometry&&!only)folded(geometry,done,spent)
  if(geometry)for(const [name,a] of Object.entries(geometry.attributes)){
    if(only&&!only.includes(a))continue
    if(!done.has(a))done.set(a,padded(a,spent))
    const b=done.get(a)
    if(b!==a)geometry.setAttribute(name,b)
  }
}
