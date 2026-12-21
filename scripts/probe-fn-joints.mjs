// Are JOINTS_0 indices skin-list positions or raw NODE indices? Sample
// left-thigh vertices and compare their joint references against both.
import {readFile} from 'node:fs/promises'
import {NodeIO} from '@gltf-transform/core'
import {ALL_EXTENSIONS} from '@gltf-transform/extensions'

const buf=await readFile(process.argv[2])
const jsonLen=buf.readUInt32LE(12)
const json=JSON.parse(buf.subarray(20,20+jsonLen).toString())
const jn=json.skins[0].joints
const jname=i=>json.nodes[i].name
const skinPosOfNode=new Map(jn.map((n,idx)=>[n,idx]))
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS)
const doc=await io.readBinary(new Uint8Array(buf))
const prim=doc.getRoot().listMeshes()[0].listPrimitives()[0]
const pos=prim.getAttribute('POSITION').getArray()
const J=prim.getAttribute('JOINTS_0').getArray()
const n=prim.getAttribute('POSITION').getCount()
let shown=0
for(let i=0;i<n&&shown<6;i++){
  const x=pos[i*3],y=pos[i*3+1]
  if(x>.05&&y>.40&&y<.60){ // left thigh region
    const refs=[J[i*4],J[i*4+1]]
    console.log('vert',i,'at x'+x.toFixed(2),'y'+y.toFixed(2),
      'joint refs',refs.join(','))
    console.log('  as skin positions:',refs.map(r=>jname(jn[r])).join(' | '))
    console.log('  as node indices:  ',refs.map(r=>jname(r)).join(' | '))
    shown++
  }
}
console.log('thigh_l node:',jname(155),'its skin position:',skinPosOfNode.get(155))
