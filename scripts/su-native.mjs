// Build the Spider-Man Unlimited roster — every rip in the shared source
// tree — onto the game's own rig.
//
//   node scripts/su-native.mjs            # build every character
//   node scripts/su-native.mjs <id> ...   # build specific ids
//
// Source: the Spider-Man Unlimited rips (the user's drop), one directory
// per character under SU_SOURCE (default the drop's rips/all — owner-
// local, the same class as spider-native.mjs's out/scans; a missing
// source tree skips the whole step softly so fresh clones keep building),
// plus a few daes left loose at the root whose textures live in the
// shared textures/ dir. Every file carries the same Clown001* 57-joint
// skin the Ghost Spider and Iron Spider packs were built from
// (scripts/ghost-native.mjs — this script generalizes that builder,
// recipe unchanged: frame fix -90°X, V flip, layout tree from the mapped
// bind positions with the guard audit, weights per position vertex
// remapped onto the layout joints, no clips, marker node, meshopt).
//
// Two shapes beyond ghost's own file, both handled here:
//   - polygons may ride ONE <polylist> (ghost), SEVERAL, or a
//     <triangles> block beside a polylist (gwen's shape) — every geometry
//     block is triangulated (quads fan), per its own inputs and stride;
//   - up to TWO materials per suit (the second is usually a lens/alpha
//     layer, *_D_alpha.png): its texture composes into a two-cell atlas
//     and the group's UVs remap into their cell, the same trick the
//     alexross suit uses for its two island atlases.
//
// The three sources already on the roster (ghost, iron, gwen) are
// skipped by content hash, not by name — a re-rip under a new name still
// cannot double-register. Ids are slugs of the rip's name; a collision
// with a live id skips the character loudly rather than overwriting.
//
// Registration: the build prints and writes out/people/su-roster.json —
// the [{id,name}] list src/player/people/index.js registers.
import {readdirSync,existsSync} from 'node:fs'
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {Document,NodeIO,Logger} from '@gltf-transform/core'
import {ALL_EXTENSIONS} from '@gltf-transform/extensions'
import {prune,dedup,unpartition,meshopt} from '@gltf-transform/functions'
import {MeshoptEncoder,MeshoptDecoder} from 'meshoptimizer'
import sharp from 'sharp'
import * as T from 'three'
import {tree,names} from '../src/crowd/rig-layout.js'
import {digitFingerMap,FINGERS} from './lib/su-digits.mjs'
import {twistJointMap} from './lib/su-twist.mjs'

const SRC=process.env.SU_SOURCE??'/home/z/my-project/upload/newchars/rips/all'
const OUT='out/people'
// Already on the roster, by the source's own bytes (hash-verified against
// extracted/ghost-spider, extracted/iron-spider, extracted/gwen).
const SKIP=new Map([
  ['d2733caf','ghost — already on the roster (extracted/ghost-spider)'],
  ['741e5296','iron — already on the roster (extracted/iron-spider)'],
  ['b51f619a','gwen — already on the roster (extracted/gwen)'],
])
// Live ids a drop slug must never collide with. alexross/miles/miles-fn
// stay listed after their 2026-12-26 retirement (docs/NATIVE-MODELS.md
// §10): a re-rip under those names still must not join the roster — the
// owner retired the characters, not just the packs.
const EXISTING=new Set(['spider','gwen','miles','miles-fn','ghost','iron','alexross',
  'rook','tam','nia','kai'])
const md5=f=>createHash('md5').update(f).digest('hex').slice(0,8)
const slug=s=>s.toLowerCase().replace(/&/g,'and')
  .replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'')

// --- Discovery ---
const chars=[]
{
  if(!existsSync(SRC)){
    console.log('su-native: source tree missing ('+SRC+') — skipping the roster step')
    process.exit(0)
  }
  const taken=new Set()
  const push=(name,dir,dae)=>{
    const id=slug(name)
    if(!id||taken.has(id))return
    taken.add(id)
    chars.push({id,name,dir,dae})
  }
  for(const ent of readdirSync(SRC,{withFileTypes:true})){
    if(!ent.isDirectory()||ent.name==='textures')continue
    const dir=SRC+'/'+ent.name
    const daes=readdirSync(dir).filter(f=>f.endsWith('.dae'))
    if(daes.length!==1)continue
    push(ent.name,dir,dir+'/'+daes[0])
  }
  // Loose daes at the root; their textures live in the shared textures/ dir
  // or sit beside them.
  for(const ent of readdirSync(SRC,{withFileTypes:true})){
    if(ent.isDirectory()||!ent.name.endsWith('.dae'))continue
    push(ent.name.replace(/\.dae$/,''),SRC,SRC+'/'+ent.name)
  }
  // Drops of rips already shipped, and names that collide with live ids.
  const roster=[]
  for(const c of chars){
    const bytes=await readFile(c.dae)
    const why=SKIP.get(md5(bytes))
    if(why){console.log('skip',c.id,'—',why);continue}
    if(EXISTING.has(c.id)){console.log('skip',c.id,'— a live id already carries the name');continue}
    roster.push(c)
  }
  chars.length=0;chars.push(...roster)
  console.log('roster:',chars.length,'characters to build')
}

// --- Shared Collada machinery (the ghost builder, widened) ---
// Clown001 joint -> layout joint (the same table Gwen's file uses,
// widened for the 57-joint skin: digits fold into the hand, twists into
// their limbs, the ribcage into spine_03).
const MAP={Clown001Pelvis:'hip',
  Clown001Spine1:'spine_01',Clown001Spine2:'spine_02',Clown001Spine3:'spine_03',
  Clown001Ribcage:'spine_03',
  Clown001Neck:'neck',Clown001Head:'head'}
for(const [S,side] of [['L','l'],['R','r']]){
  MAP['Clown001'+S+'ArmCollarbone']='shoulder_'+side
  MAP['Clown001'+S+'Arm1']='upperarm_'+side
  MAP['Clown001'+S+'Arm1_twist']='upperarm_'+side
  MAP['Clown001'+S+'Arm2']='lowerarm_'+side
  MAP['Clown001'+S+'Arm2_twist']='lowerarm_'+side
  MAP['Clown001'+S+'ArmPalm']='hand_'+side
  for(const d of ['01','02','03','21','22','23','31','32','33','41','42','43','51','52','53'])
    MAP['Clown001'+S+'ArmDigit'+d]='hand_'+side
  MAP['Clown001'+S+'Leg1']='upperleg_'+side
  MAP['Clown001'+S+'Leg2']='lowerleg_'+side
  MAP['Clown001'+S+'LegAnkle']='foot_'+side
  MAP['Clown001'+S+'LegDigit01']='ball_'+side
}
// Frame fix: Z-up, facing -Y -> Y-up, facing +Z; the V flip rides it.
const fix=v=>new T.Vector3(v[0],v[2],-v[1])

function parseDae(dae){
  const array=id=>{
    const f=dae.match(new RegExp('<float_array[^>]*id="'+id.slice(1)+'"[^>]*>([^<]+)'))
    if(f)return f[1].trim().split(/\s+/).map(Number)
    const n=dae.match(new RegExp('<Name_array[^>]*id="'+id.slice(1)+'"[^>]*>([^<]+)'))
    if(n)return n[1].trim().split(/\s+/)
    throw Error('No array '+id)
  }
  const sources={}
  for(const m of dae.matchAll(/<source[^>]*id="([^"]+)"[^>]*>([\s\S]*?)<\/source>/g)){
    const acc=m[2].match(/<accessor[^>]*count="(\d+)"[^>]*?(?:stride="(\d+)")?[^>]*>([\s\S]*?)<\/accessor>/)
    if(!acc)continue
    const params=[...acc[3].matchAll(/<param[^>]*name="([^"]+)"/g)].map(p=>p[1])
    const arrId=acc[0].match(/source="([^"]+)"/)[1]
    sources['#'+m[1]]={array:array(arrId),count:+acc[1],stride:+(acc[2]??params.length)}
  }
  // Geometry blocks: every <polylist> and <triangles>, each with its
  // material symbol and own inputs/stride. Quads fan-triangulate so the
  // unweld stays corner-based like Gwen's.
  const meshBlock=dae.slice(dae.indexOf('<mesh'),dae.indexOf('</mesh>'))
  const vertSrc=meshBlock.match(/<vertices[^>]*>([\s\S]*?)<\/vertices>/)[1]
    .match(/<input semantic="POSITION" source="([^"]+)"/)[1]
  const groups=[]
  for(const gm of meshBlock.matchAll(/<(polylist|triangles)[^>]*material="([^"]+)"[^>]*>([\s\S]*?)<\/\1>/g)){
    const kind=gm[1],symbol=gm[2],body=gm[3]
    const inputs={}
    for(const m of body.matchAll(/<input semantic="(\w+)" source="([^"]+)"[^>]*?offset="(\d+)"/g))
      inputs[m[1]]={source:m[2],offset:+m[3]}
    const stride=Math.max(...Object.values(inputs).map(i=>i.offset))+1
    let counts
    if(kind==='polylist')
      counts=body.match(/<vcount>([^<]+)<\/vcount>/)[1].trim().split(/\s+/).map(Number)
    else{
      const pLen=body.match(/<p>([^<]+)<\/p>/)[1].trim().split(/\s+/).length
      counts=Array.from({length:pLen/stride/3},()=>3)
    }
    const pArr=body.match(/<p>([^<]+)<\/p>/)[1].trim().split(/\s+/).map(Number)
    {
      const sum=counts.reduce((a,b)=>a+b,0)
      if(sum*stride!==pArr.length)
        throw Error(symbol+': vcount sums to '+sum+' but <p> holds '+(pArr.length/stride)+' corners')
    }
    let cursor=0
    const tri=[]
    for(const n of counts){
      const poly=[]
      for(let k=0;k<n;k++)poly.push(cursor+k*stride)
      cursor+=n*stride
      for(let k=1;k<n-1;k++)tri.push(poly[0],poly[k],poly[k+1])
    }
    groups.push({symbol,inputs,tri,pArr})
  }
  if(!groups.length)throw Error('No geometry blocks')
  // bind_material: symbol -> target material id.
  const bindings={}
  for(const bm of dae.matchAll(/<instance_material\s+symbol="([^"]+)"[^>]*target="([^"]+)"/g))
    bindings[bm[1]]=bm[2].replace(/^#/,'')
  // Materials -> effects; effects -> their diffuse image filename.
  const matEffect={}
  for(const m of dae.matchAll(/<material[^>]*id="([^"]+)"[^>]*>[\s\S]*?<instance_effect[^>]*url="#([^"]+)"/g))
    matEffect[m[1]]=m[2]
  const imageFile={}
  for(const m of dae.matchAll(/<image[^>]*id="([^"]+)"[^>]*>[\s\S]*?<init_from>([^<]+)<\/init_from>/g))
    imageFile[m[1]]=m[2].trim().split('/').pop()
  const effects={}
  for(const m of dae.matchAll(/<effect[^>]*id="([^"]+)"[^>]*>([\s\S]*?)<\/effect>/g))
    effects[m[1]]=m[2]
  const texOf=symbol=>{
    const mat=bindings[symbol]
    if(!mat)throw Error('No material bound for symbol '+symbol)
    const eff=effects[matEffect[mat]]
    if(!eff)throw Error('No effect for material '+mat)
    const tex=eff.match(/<diffuse>[\s\S]*?<texture[^>]*texture="([^"]+)"/)?.[1]
    // The texture sid chains through sampler2D/source and surface/init_from
    // newparams (some exporters point it straight at the image id).
    const sid=s=>new RegExp('<newparam[^>]*sid="'+s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'"[^>]*>([\\s\\S]*?)<\\/newparam>').exec(eff)?.[1]
    let ref=tex,img=null
    for(let hop=0;ref&&hop<6;hop++){
      const body2=sid(ref)
      if(!body2){img=ref;break}
      img=null
      const surf=body2.match(/<surface[^>]*>([\s\S]*?)<\/surface>/)?.[1]
      const samp=body2.match(/<sampler2D[^>]*>([\s\S]*?)<\/sampler2D>/)?.[1]
      if(samp)ref=samp.match(/<source>([^<]+)<\/source>/)?.[1]
      else if(surf)ref=surf.match(/<init_from>([^<]+)<\/init_from>/)?.[1]
      else break
    }
    const file=img?imageFile[img.replace(/^#/,'')]:null
    if(!file)throw Error('No diffuse image resolved for '+symbol)
    return file
  }
  // Skin.
  const skin=dae.slice(dae.indexOf('<skin'),dae.indexOf('</skin>'))
  const nameArray=id=>{
    const m=dae.match(new RegExp('<Name_array[^>]*id="'+id.slice(1)+'"[^>]*>([^<]+)'))
    if(!m)throw Error('No name array '+id)
    return m[1].trim().split(/\s+/)
  }
  const jnSrc=skin.match(/<input semantic="JOINT" source="([^"]+)"/)[1]
  const jn=(sources[jnSrc]?.array??nameArray(jnSrc+'-array')).map(n=>String(n).trim())
  // The visual scene's node tree: some rips write position-less bind
  // matrices (rotation only), the joint translations living in the scene
  // nodes instead. Scan the tree once, compose world transforms down.
  const vs=dae.slice(dae.indexOf('<library_visual_scenes>'),dae.indexOf('</library_visual_scenes>'))
  const fromRowM=a=>{const m=new Float32Array(16);for(let cc=0;cc<4;cc++)for(let r=0;r<4;r++)m[cc*4+r]=a[r*4+cc];return m}
  const nodeWorld={}
  {
    const toks=[...vs.matchAll(/<node\b[^>]*?(\/?)>|<\/node\s*>/g)]
    const stack=[{children:[],world:new T.Matrix4()}]
    for(let ti=0;ti<toks.length;ti++){
      const t=toks[ti]
      if(t[0][1]==='/'){stack.pop();continue}
      const tag=t[0]
      const name=(tag.match(/ name="([^"]*)"/)??tag.match(/ sid="([^"]*)"/)??[null,''])[1]
      const body=vs.slice(t.index+tag.length,toks[ti+1]?.index??vs.length)
      const mat=body.match(/<matrix[^>]*>([^<]+)</)?.[1]
      const tr=body.match(/<translate[^>]*>([^<]+)</)?.[1]
      let m=new T.Matrix4()
      if(mat)m.fromArray(fromRowM(mat.trim().split(/\s+/).map(Number)))
      else if(tr)m.makeTranslation(...tr.trim().split(/\s+/).map(Number))
      const world=stack[stack.length-1].world.clone().multiply(m)
      const node={children:[],world}
      if(name&&!nodeWorld[name])nodeWorld[name]=world
      stack[stack.length-1].children.push(node)
      if(!tag.endsWith('/>'))stack.push(node)
    }
  }
  const ibmRow=[...skin.match(/<float_array[^>]*>([^<]+)/)[1].trim().split(/\s+/).map(Number)]
  const vw=skin.slice(skin.indexOf('<vertex_weights'),skin.indexOf('</vertex_weights>'))
  const vcount=vw.match(/<vcount>([^<]+)<\/vcount>/)[1].trim().split(/\s+/).map(Number)
  const vIdx=vw.match(/<v>([^<]+)<\/v>/)[1].trim().split(/\s+/).map(Number)
  const wOff=+vw.match(/semantic="JOINT" source="[^"]+" offset="(\d+)"/)[1]
  const wtOff=+vw.match(/semantic="WEIGHT" source="[^"]+" offset="(\d+)"/)[1]
  const wStride=wtOff+1
  const wArr=sources[vw.match(/semantic="WEIGHT" source="([^"]+)"/)[1]].array
  return {sources,meshBlock,vertSrc,groups,texOf,jn,ibmRow,nodeWorld,vcount,vIdx,wOff,wtOff,wStride,wArr}
}

// --- One character, the ghost recipe end to end. ---
async function build(c){
  const dae=await readFile(c.dae,'utf8')
  const P=parseDae(dae)
  const {sources,jn,ibmRow,vcount,vIdx,wOff,wtOff,wStride,wArr}=P
  const posA=sources[P.vertSrc].array
  const nv=sources[P.vertSrc].count
  const anyN=P.groups.find(g=>g.inputs.NORMAL)
  const anyU=P.groups.find(g=>g.inputs.TEXCOORD)
  if(!anyN||!anyU)throw Error('A geometry block lacks NORMAL/TEXCOORD inputs')
  const norA=sources[anyN.inputs.NORMAL.source].array
  // --- Textures: resolve each group's diffuse, compose the atlas. ---
  const texFiles=[...new Set(P.groups.map(g=>P.texOf(g.symbol)))]
  if(texFiles.length>2)throw Error('More than two textures ('+texFiles.length+') — widen the atlas')
  const cells=new Map()
  for(const f of texFiles)cells.set(f,cells.size)
  const cellOf=g=>cells.get(P.texOf(g.symbol))
  const cellW=texFiles.length>1?1024:1024, cellH=1024
  const atlasW=cellW*texFiles.length, atlasH=cellH
  const comps=[]
  for(const f of texFiles){
    let path=c.dir+'/'+f
    if(!existsSync(path))path=SRC+'/'+f
    if(!existsSync(path))path=SRC+'/textures/'+f
    if(!existsSync(path))throw Error('Texture not found: '+f)
    comps.push({input:await sharp(path).resize(cellW,cellH,{fit:'fill'}).png().toBuffer(),
      left:cellW*cells.get(f),top:0})
  }
  const atlas=await sharp({create:{width:atlasW,height:atlasH,channels:3,background:'#000'}})
    .composite(comps)
    .jpeg({quality:92,mozjpeg:true,chromaSubsampling:'4:4:4'}).toBuffer()

  // --- Bind positions: prefer the scene node tree (some rips write
  // position-less bind matrices), fall back to the IBM inverse. File
  // space (Z-up) throughout the alignment; fix() lifts it to the game's
  // Y-up afterwards. ---
  const fromRow=a=>{const m=[];for(let cc=0;cc<4;cc++)for(let r=0;r<4;r++)m[cc*4+r]=a[r*4+cc];return m}
  const ibmWorld=jn.map((_,i)=>new T.Matrix4().fromArray(fromRow(P.ibmRow.slice(i*16,(i+1)*16))).invert())
  const bindFile={}
  for(const j of jn){
    const src=P.nodeWorld[j]??ibmWorld[jn.indexOf(j)]
    const e=src.elements
    bindFile[j]=[e[12],e[13],e[14]]
  }
  // A rip exported mirrored (Blood Spider (Modern): left collarbone at
  // -X): flip the file's X so the family's guards and the layout's left
  // stays +X. The mesh mirrors with it, winding flipped at the unweld.
  const mirror=bindFile.Clown001LArmCollarbone[0]<bindFile.Clown001RArmCollarbone[0]
  if(mirror){
    for(const j of jn)bindFile[j][0]=-bindFile[j][0]
    console.log(c.id+': mirrored source — flipping X')
  }
  // Missing joint synthesis. Two reduced rigs (Homecoming, SpiderVenom)
  // drop the upper-arm joint outright — its twist sits mid-arm, so the
  // shoulder-end joint is extrapolated a quarter of the way from the
  // collarbone toward the palm. One rip lacks a toe joint (Dr. Aikman) —
  // extend the shin past the ankle, the direction every sibling's toe
  // points.
  {
    const synth=(name,from,toward,frac)=>{
      if(bindFile[name]||!bindFile[from]||!bindFile[toward])return
      const a=bindFile[from],b2=bindFile[toward]
      bindFile[name]=[a[0]+(b2[0]-a[0])*frac,a[1]+(b2[1]-a[1])*frac,a[2]+(b2[2]-a[2])*frac]
      jn.push(name)
      console.log(c.id+': synthesized',name,'from',from,'->',toward)
    }
    for(const S of ['L','R']){
      synth('Clown001'+S+'Arm1','Clown001'+S+'ArmCollarbone','Clown001'+S+'ArmPalm',.25)
      synth('Clown001'+S+'LegDigit01','Clown001'+S+'LegAnkle','Clown001'+S+'Leg2',.45)
    }
  }
  // --- Fit the bind onto the family skeleton, the mesh riding the same
  // transform. Most rips export the standard Clown bind (ball 0.03 to
  // head 1.553 — the survey says all 86 healthy files agree to the
  // millimetre), so the fit is a no-op for them. A few export a bind at
  // another scale or offset than their own vertices (Ezekiel-class: mesh
  // 1.8 m centred at the origin, bind 1.42 m from the floor): uniform
  // scale + vertical offset maps the bind's own ball-to-head span onto
  // the family's, and the mesh rides it into the same space — the game's
  // body constants (foot pivots, crouch heights) then see a normal body.
  {
    const FAMILY_BALL=.03,FAMILY_HEAD=1.553
    let sMin=1e9,sMax=-1e9
    for(const j of jn){sMin=Math.min(sMin,bindFile[j][2]);sMax=Math.max(sMax,bindFile[j][2])}
    const k=(FAMILY_HEAD-FAMILY_BALL)/(sMax-sMin),dz=FAMILY_BALL-sMin*k
    if(!(k>.5&&k<3)||Math.abs(dz)>3)throw Error('Implausible family fit: k '+k.toFixed(3)+' dz '+dz.toFixed(3))
    if(Math.abs(k-1)>.02||Math.abs(dz)>.02)
      console.log(c.id+': family fit k='+k.toFixed(3),'dz='+dz.toFixed(3))
    for(const j of jn)bindFile[j]=[bindFile[j][0]*k,bindFile[j][1]*k,bindFile[j][2]*k+dz]
    c.fit={k,dz}
  }
  const bindP={};jn.forEach(n=>{bindP[n]=fix(bindFile[n])})
  if(bindP.Clown001Pelvis.y<.5||bindP.Clown001Pelvis.y>1.2)throw Error('Hip height implausible')
  if(bindP.Clown001Head.y<=bindP.Clown001Pelvis.y)throw Error('Head is not above the hips')
  if(bindP.Clown001LArmCollarbone.x<=bindP.Clown001RArmCollarbone.x)
    throw Error('Left collarbone is not at +X — the file faces the other way')

  // --- Layout skeleton from the mapped bind positions. ---
  const len=(a,b)=>bindP[a].distanceTo(bindP[b])
  const scale={
    hand:len('Clown001LArmPalm','Clown001LArm2')/.25,
    arm:len('Clown001LArm1','Clown001LArmCollarbone')/.13,
    calf:len('Clown001LLeg2','Clown001LLeg1')/.42,
    foot:len('Clown001LLegDigit01','Clown001LLegAnkle')/Math.hypot(.06,.13),
    head:len('Clown001Head','Clown001Neck')/.08,
  }
  for(const [k,v] of Object.entries(scale))
    if(!(v>.3&&v<3))throw Error('Implausible proportion '+k+': '+v.toFixed(2))
  const SYNTH={
    head_end:'head',jaw:'head',jaw_end:'head',eye:'head',eye_end:'head',
    mouth:'head',eyelid:'head',eyelid_end:'head',eyebrow:'head',
    upperarm_twist:'arm',lowerarm_twist:'arm',lowerleg_twist:'calf',
    upperleg_twist:'calf',foot_end:'foot',
  }
  const fingerRe=/^(thumb|index|middle|ring|pinky)(_\d\d?|_end)?$/
  const map={...MAP}
  // The digit chains: the rips carry fifteen REAL weighted digit joints
  // per hand (§12's named candidate), and the MAP's fold into `hand` left
  // the layout's finger chains carrying no mesh weights — the procedural
  // idle curl moved empty bones. Where a side carries the full set, the
  // five chains map onto the finger chains, ordered off their own bind
  // positions (scripts/lib/su-digits.mjs — the exporter's numbering is
  // not trusted); the finger chain positions then bake from the source
  // digits' own bind positions through the same W loop below, and the
  // bind audit covers them. A side missing a chain keeps the fold — the
  // mitt stands, exactly the shipped behavior.
  for(const S of ['L','R']){
    const got=digitFingerMap(bindP,S)
    if(!got){console.log(c.id+': '+S+' hand keeps the mitt — a digit chain is incomplete');continue}
    for(const [src,dst] of Object.entries(got.map))map[src]=dst
    console.log(c.id+': '+S+' digits -> '
      +got.groups.map((g,i)=>FINGERS[i]+'='+g).join(' ')
      +' (d1 '+got.d1.join('/')+', z '+got.z.join('/')+')'
      +(got.partial?' — partial chains, distal slots ride their synthesized continuation':''))
  }
  // The twist chains, the digit fold's disease one bone earlier (§12): the
  // rips carry four REAL weighted twist bones (the probe — 34,485 vertices
  // touch one, 21,342 twist-dominant; the forearms split elbow/twist on 98
  // of 100 sources, the upper arms carry their WHOLE skin on the twist on
  // 56) and the MAP folds every one into its limb, so the layout's own
  // twist joints ship weightless and every twist driver moves empty bones
  // on the imported casts. Every twist bone the skin actually weighs maps
  // onto its own layout joint (scripts/lib/su-twist.mjs — weighted
  // presence, not the name: the exporter names Arm1 on rips it weighs
  // nothing on) and bakes its position from the source twist's bind —
  // mid-arm, not the synthesized offset — with the bind audit covering it
  // like any mapped bone. The shipped procedural path renders unchanged
  // (the twist joint is a rigid child of its limb — the same skinning
  // matrix either way; the stretch audit measures it) — what changes is
  // that the twist skin now follows twist drivers, as it followed the
  // source rig's own twist bones. Where no twist bone carries weights
  // (spiderham's mitt arms) nothing maps and the fold stands.
  {
    const weighted=new Set()
    {
      let cursor=0
      for(let v=0;v<nv;v++){
        for(let k=0;k<vcount[v];k++)
          if(wArr[vIdx[cursor+k*wStride+wtOff]]>0)weighted.add(jn[vIdx[cursor+k*wStride+wOff]])
        cursor+=vcount[v]*wStride
      }
    }
    for(const S of ['L','R']){
      const got=twistJointMap(weighted,S)
      const gotKeys=Object.keys(got)
      for(const [src,dst] of Object.entries(got))map[src]=dst
      if(gotKeys.length)console.log(c.id+': '+S+' twists -> '
        +gotKeys.map(k=>k.replace('Clown001','')+'='+got[k]).join(', '))
    }
  }
  // Some rips add a facial chain (Jaw, Jaw_grp, Tongue_a..d — the only
  // joints the family table misses anywhere in the drop). They fold into
  // the head, the same anchor the layout's own jaw/eye/mouth joints are
  // synthesized at; the fold is logged so a genuinely unknown joint can
  // never slip through silently.
  for(const j of jn)if(!map[j]){map[j]='head';c.folds=(c.folds??0)+1}
  if(c.folds)console.log(c.id+': folding',c.folds,'facial joints into head:',
    jn.filter(j=>!MAP[j]).join(','))
  const W={}
  for(const name of names){
    const [parent,x,y,z]=tree[name]
    const base=name.endsWith('_l')||name.endsWith('_r')?name.slice(0,-2):name
    const mapped=Object.entries(map).find(([,v])=>v===name)
    if(mapped){
      if(!bindP[mapped[0]])throw Error('bindP has no position for '+mapped[0]
        +' (mapped to '+name+')')
      W[name]=bindP[mapped[0]].clone()
    }
    else if(base==='root')W[name]=new T.Vector3(0,0,0)
    else{
      const key=SYNTH[base]??(fingerRe.test(base)?'hand':undefined)
      if(key===undefined)throw Error('No scale for '+name)
      W[name]=W[parent].clone().add(new T.Vector3(x,y,z).multiplyScalar(scale[key]))
    }
  }
  const local={}
  for(const name of names){
    const [parent]=tree[name]
    local[name]=W[name].clone();if(parent)local[name].sub(W[parent])
  }
  const order=names.slice()
  const newWorld=order.map(name=>{
    const chain=[];let cur=name
    while(cur){chain.unshift(cur);cur=tree[cur][0]}
    const m=new T.Matrix4().identity()
    for(const ch of chain)m.multiply(new T.Matrix4().makeTranslation(local[ch].x,local[ch].y,local[ch].z))
    return m
  })
  // Bind audit: the mapped bones' rebuilt world positions must reproduce
  // the source's bind exactly — the working map (the finger chains ride
  // in with the digit mapping), first reverse match per name, the same
  // rule the W loop uses, so audit and bake can never disagree.
  {
    let dev=0
    order.forEach((name,i)=>{
      const key=Object.keys(map).find(k=>map[k]===name)
      if(!key)return
      const src=bindP[key]
      const got=newWorld[i].elements
      dev=Math.max(dev,Math.abs(got[12]-src.x),Math.abs(got[13]-src.y),Math.abs(got[14]-src.z))
    })
    if(dev>1e-9)throw Error('Bind audit off by '+dev)
  }

  // --- Weights per POSITION vertex. ---
  const wOf=new Array(nv)
  {
    let cursor=0
    for(let v=0;v<nv;v++){
      const acc={}
      for(let k=0;k<vcount[v];k++){
        const name=map[jn[vIdx[cursor+k*wStride+wOff]]]
        acc[name]=(acc[name]??0)+wArr[vIdx[cursor+k*wStride+wtOff]]
      }
      cursor+=vcount[v]*wStride
      const top=Object.entries(acc).sort((a,b)=>b[1]-a[1]).slice(0,4)
      let sum=0;for(const [,w] of top)sum+=w
      wOf[v]=top.map(([n2,w])=>[order.indexOf(n2),w/sum])
    }
  }

  // --- Unweld: one mesh vertex per (position, normal, uv-in-cell) corner. ---
  const Q=[],N=[],UV=[],IX=[],posOf=[]
  const slotOf=new Map()
  for(const g of P.groups){
    const cell=cellOf(g),uw=texFiles.length>1?cellW/atlasW:0
    const pv=i=>g.pArr[g.tri[i]+g.inputs.VERTEX.offset]
    const pn=i=>g.pArr[g.tri[i]+g.inputs.NORMAL.offset]
    const pu=i=>g.pArr[g.tri[i]+g.inputs.TEXCOORD.offset]
    const uvA=sources[g.inputs.TEXCOORD.source].array
    for(let t=0;t<g.tri.length/3;t++)for(let cc=0;cc<3;cc++){
      // A mirrored source flips triangle winding: walk each triangle's
      // corners backwards so the faces still read front-side up.
      const i=t*3+(mirror?2-cc:cc)
      const u=uvA[pu(i)*2],vv=1-uvA[pu(i)*2+1]   // Collada V up -> glTF V down
      const mu=(cell*uw+u*(uw||1)).toFixed(6),mv=vv.toFixed(6)
      const key=pv(i)+'/'+pn(i)+'/'+mu+'/'+mv
      let slot=slotOf.get(key)
      if(slot===undefined){
        slot=Q.length/3
        slotOf.set(key,slot)
        const f=c.fit
        const p=fix([posA[pv(i)*3]*f.k,posA[pv(i)*3+1]*f.k,posA[pv(i)*3+2]*f.k+f.dz])
        Q.push(mirror?-p.x:p.x,p.y,p.z)
        const n=fix([norA[pn(i)*3],norA[pn(i)*3+1],norA[pn(i)*3+2]]).normalize()
        N.push(mirror?-n.x:n.x,n.y,n.z)
        UV.push(cell*uw+u*(uw||1),vv)
        posOf.push(pv(i))
      }
      IX.push(slot)
    }
  }
  const count=Q.length/3
  const newIdx=new Uint16Array(count*4),newWt=new Float32Array(count*4)
  let lost=0
  for(let v=0;v<count;v++){
    const top=wOf[posOf[v]]
    for(let k=0;k<4;k++){
      newIdx[v*4+k]=k<top.length?top[k][0]:0
      newWt[v*4+k]=k<top.length?top[k][1]:0
    }
    const s2=newWt[v*4]+newWt[v*4+1]+newWt[v*4+2]+newWt[v*4+3]
    if(Math.abs(s2-1)>.01)lost++
  }
  if(lost)throw Error(lost+' vertices lost weight in the rebind')

  // --- Fold audit: no vertex rides a joint the rig never articulates.
  // The 57-joint fold maps the SU collarbone onto shoulder_l/r and the SU
  // lower spine onto spine_01, and movement() never rotates either
  // (probe-stiffness.mjs: shoulder local <0.5°/s, spine_01 1.4°/s — the
  // same numbers on the native rook, so the slots are dormant by design).
  // Native packs carry 0.5-4.5% of their vertices there; the rips that
  // park 6-21% read welded shut through the shoulders and mid-torso. Each
  // affected corner's weight re-homes by geometry: nearer the upper-arm
  // joint rides the arm swing, nearer the ribcage rides the chest;
  // spine_01 splits between hip and spine_02 the same way. Weights re-merge,
  // re-top4 and re-normalize exactly like the position pass above.
  {
    const jIdx=Object.fromEntries(order.map((n,i)=>[n,i]))
    const CLAV=[jIdx.shoulder_l,jIdx.shoulder_r],SP1=jIdx.spine_01
    const domShare=idx=>{
      let d=0
      for(let v=0;v<count;v++){
        let best=0,bj=0
        for(let k=0;k<4;k++)if(newWt[v*4+k]>best){best=newWt[v*4+k];bj=newIdx[v*4+k]}
        if(idx.includes(bj))d++
      }
      return (d/count*100).toFixed(1)
    }
    const beforeClav=domShare(CLAV),beforeS1=domShare([SP1])
    let remapped=0
    for(let v=0;v<count;v++){
      let touches=false
      for(let k=0;k<4;k++){
        const j=newIdx[v*4+k]
        if(j===CLAV[0]||j===CLAV[1]||j===SP1){touches=true;break}
      }
      if(!touches)continue
      const p=new T.Vector3(Q[v*3],Q[v*3+1],Q[v*3+2])
      const wmap=new Map()
      for(let k=0;k<4;k++){
        const j=newIdx[v*4+k],w=newWt[v*4+k]
        if(w<=0)continue
        if(j===CLAV[0]||j===CLAV[1]){
          const side=j===CLAV[0]?'l':'r'
          const to=p.distanceTo(W['upperarm_'+side])<p.distanceTo(W.spine_03)
            ?jIdx['upperarm_'+side]:jIdx.spine_03
          wmap.set(to,(wmap.get(to)??0)+w)
        }else if(j===SP1){
          const to=p.distanceTo(W.spine_02)<p.distanceTo(W.hip)?jIdx.spine_02:jIdx.hip
          wmap.set(to,(wmap.get(to)??0)+w)
        }else wmap.set(j,(wmap.get(j)??0)+w)
      }
      const top=[...wmap.entries()].sort((a,b)=>b[1]-a[1]).slice(0,4)
      const sum=top.reduce((a,[,w])=>a+w,0)
      for(let k=0;k<4;k++){
        newIdx[v*4+k]=k<top.length?top[k][0]:0
        newWt[v*4+k]=k<top.length?top[k][1]/sum:0
      }
      remapped++
    }
    if(remapped)console.log(c.id+': fold audit re-homed '+remapped+'/'+count
      +' corners — clavicle dom '+beforeClav+'% -> '+domShare(CLAV)+'%, spine_01 dom '
      +beforeS1+'% -> '+domShare([SP1])+'%')
  }

  // --- Rope sockets: the drawn web starts at the hand bone's origin. ---
  // The player's exits (player/spider/index.js) and every crowd line read
  // [{point:(0,0,0),bone:hand_l/r,weight:1}] — the drawn line tracks the
  // hand bone while the VISUAL hand rides whatever its skin says. The
  // shipped packs hold their wrist disc on the wrong frame: probe-
  // terminal-follow measured 13 packs below 35% hand-follow inside the
  // .16×forearm disc — mania parks 96% of the disc on lowerarm, mary-jane
  // 76%, lasher 71%, and gwenom/agent-anti-venom park the disc on
  // lowerarm_twist — a rigid child of the forearm, so the hand mesh does
  // not track the wrist the rig articulates and the web visibly leaves
  // the hand in every swing. The fold audit's own move, one joint later
  // in the chain: a corner inside the wrist disc whose DOMINANT weight is
  // the lowerarm or its twist hands that share to the hand slot. Healthy
  // packs fire zero corners (their disc already reads hand-dominant), so
  // their bytes stand; at rest the skinned pose is identical whichever
  // bone of the rebuilt bind carries the corner (boneWorld×IBM = I), so
  // the change only shows where it should — the wrist's own articulation.
  {
    const RJ=Object.fromEntries(order.map((n,i)=>[n,i]))
    const discFollow=()=>{
      const out=[]
      for(const side of ['l','r']){
        const h=W['hand_'+side],fa=W['lowerarm_'+side]
        if(!h||!fa){out.push(null);continue}
        const r=.16*h.distanceTo(fa)
        let hand=0,n=0
        for(let v=0;v<count;v++){
          const dx=Q[v*3]-h.x,dy=Q[v*3+1]-h.y,dz=Q[v*3+2]-h.z
          if(dx*dx+dy*dy+dz*dz>=r*r)continue
          n++
          let best=0,bj=-1
          for(let k=0;k<4;k++)if(newWt[v*4+k]>best){best=newWt[v*4+k];bj=newIdx[v*4+k]}
          if(bj===RJ['hand_'+side])hand++
        }
        out.push(n?+(100*hand/n).toFixed(1):null)
      }
      return out
    }
    const before=discFollow()
    let ropeFixed=0
    for(const side of ['l','r']){
      const h=W['hand_'+side],fa=W['lowerarm_'+side]
      if(!h||!fa)continue
      const r=.16*h.distanceTo(fa),H=RJ['hand_'+side]
      const L=new Set([RJ['lowerarm_'+side],RJ['lowerarm_twist_'+side]])
      for(let v=0;v<count;v++){
        const dx=Q[v*3]-h.x,dy=Q[v*3+1]-h.y,dz=Q[v*3+2]-h.z
        if(dx*dx+dy*dy+dz*dz>=r*r)continue
        let best=0,bj=-1
        for(let k=0;k<4;k++)if(newWt[v*4+k]>best){best=newWt[v*4+k];bj=newIdx[v*4+k]}
        if(!L.has(bj))continue
        const wmap=new Map()
        for(let k=0;k<4;k++){
          const j=newIdx[v*4+k],w=newWt[v*4+k]
          if(w<=0)continue
          const to=L.has(j)?H:j
          wmap.set(to,(wmap.get(to)??0)+w)
        }
        const top=[...wmap.entries()].sort((a,b)=>b[1]-a[1]).slice(0,4)
        const sum=top.reduce((a,[,w])=>a+w,0)
        for(let k=0;k<4;k++){
          newIdx[v*4+k]=k<top.length?top[k][0]:0
          newWt[v*4+k]=k<top.length?top[k][1]/sum:0
        }
        ropeFixed++
      }
    }
    const after=discFollow()
    if(ropeFixed)console.log(c.id+': rope sockets re-homed '+ropeFixed+'/'+count
      +' corners — hand follow in the wrist disc '
      +before[0]+'%/'+before[1]+'% -> '+after[0]+'%/'+after[1]+'%')
  }
  const slotsSet=new Set(newIdx)
  if(Math.max(...newIdx)>=order.length)throw Error('A slot index is out of range')

  // --- Assemble the glTF document. ---
  await Promise.all([MeshoptEncoder.ready,MeshoptDecoder.ready])
  const doc=new Document()
  const root=doc.getRoot()
  const buffer=doc.createBuffer('data')
  const accPos=doc.createAccessor('pos').setType('VEC3').setArray(new Float32Array(Q)).setBuffer(buffer)
  const accNrm=doc.createAccessor('nrm').setType('VEC3').setArray(new Float32Array(N)).setBuffer(buffer)
  const accUv=doc.createAccessor('uv').setType('VEC2').setArray(new Float32Array(UV)).setBuffer(buffer)
  const accIdx=doc.createAccessor('idx').setType('SCALAR')
    .setArray(count<65536?new Uint16Array(IX):new Uint32Array(IX)).setBuffer(buffer)
  const material=doc.createMaterial('suit')
  const tex=doc.createTexture('suit').setImage(atlas).setMimeType('image/jpeg')
  material.setBaseColorTexture(tex).setBaseColorFactor([1,1,1,1])
  const idxNew=doc.createAccessor('joints').setType('VEC4').setArray(newIdx).setBuffer(buffer)
  const wtNew=doc.createAccessor('weights').setType('VEC4').setArray(newWt).setBuffer(buffer)
  const mesh=doc.createMesh(c.id).addPrimitive(
    doc.createPrimitive().setAttribute('POSITION',accPos)
      .setAttribute('NORMAL',accNrm).setAttribute('TEXCOORD_0',accUv)
      .setAttribute('JOINTS_0',idxNew).setAttribute('WEIGHTS_0',wtNew)
      .setIndices(accIdx).setMaterial(material).setMode(4))
  const nodes={}
  for(const name of order){
    const n=doc.createNode(name)
    n.setTranslation([local[name].x,local[name].y,local[name].z])
    nodes[name]=n
  }
  for(const name of order){
    const [parent]=tree[name]
    if(parent)nodes[parent].addChild(nodes[name])
  }
  const ibmOut=new Float32Array(order.length*16)
  order.forEach((name,i)=>newWorld[i].clone().invert().toArray(ibmOut,i*16))
  const ibmNew=doc.createAccessor('binds').setType('MAT4').setArray(ibmOut).setBuffer(buffer)
  const skinNew=doc.createSkin('rig').setInverseBindMatrices(ibmNew)
  for(const name of order)skinNew.addJoint(nodes[name])
  const scene=doc.createScene(c.id)
  scene.addChild(nodes.root)
  // The mesh node carries the character's name: the native player keeps it
  // on the player's root for the UI (src/player/native/index.js).
  scene.addChild(doc.createNode(c.name).setMesh(mesh).setSkin(skinNew))
  doc.setLogger(new Logger(Logger.Verbosity.ERROR))
  await doc.transform(prune(),dedup(),unpartition(),
    meshopt({encoder:MeshoptEncoder,level:'high',quantizePosition:16,quantizeNormal:12,quantizeTexcoord:15}))
  scene.addChild(doc.createNode('native-person'))
  const io=new NodeIO().registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder})
  const bytes=Buffer.from(await io.writeBinary(doc))
  const end=20+bytes.readUInt32LE(12)
  const descriptor=JSON.parse(bytes.subarray(20,end).toString())
  const bin=bytes.subarray(end+8)
  if(descriptor.meshes.length!==1||descriptor.skins?.length!==1||
    descriptor.animations?.length)throw Error('Unexpected native pack')
  if(!descriptor.nodes.some(n=>n.name==='native-person'))throw Error('No marker node')
  const jnOut=descriptor.skins[0].joints.map(i=>descriptor.nodes[i].name)
  if(jnOut.length!==order.length||!jnOut.includes('hip'))throw Error('Unexpected joints: '+jnOut.length)
  const index=Buffer.from(JSON.stringify({paintings:[],descriptor}))
  const header=Buffer.alloc(4)
  header.writeUInt32LE(index.length)
  const pack=Buffer.concat([header,index,bin])
  await mkdir(OUT,{recursive:true})
  await writeFile(OUT+'/'+c.id+'.bin',pack)
  console.log('Native',c.id,Math.round(pack.length/1024)+' KiB |',c.name,'|',
    count,'verts,',texFiles.length+(texFiles.length>1?' cells':' cell'),',',
    slotsSet.size,'slots')
  return {id:c.id,name:c.name,kiB:Math.round(pack.length/1024),verts:count}
}

// --- Build. ---
const wanted=process.argv.slice(2)
const list=wanted.length?chars.filter(ch=>wanted.includes(ch.id)):chars
if(wanted.length&&!list.length)throw Error('No such su id: '+wanted.join(', '))
const done=[],failed=[]
for(const c of list){
  try{done.push(await build(c))}
  catch(e){failed.push({id:c.id,name:c.name,err:String(e).slice(0,220)});
    console.log('FAIL',c.id,'—',String(e).slice(0,220),'\n',e.stack?.split('\n').slice(1,4).join('\n'))}
}
console.log('built',done.length,'of',list.length,'| failed',failed.length)
if(failed.length)for(const f of failed)console.log('  FAIL',f.id,'-',f.err)
await writeFile(OUT+'/su-roster.json',
  JSON.stringify({built:done.map(({id,name})=>({id,name})),failed},null,1))
console.log('roster written ->',OUT+'/su-roster.json')
if(failed.length)process.exitCode=1
