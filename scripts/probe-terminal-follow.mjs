// The terminal-follow probe: do the packs' hands and feet follow the bones
// the web rope and the foot solvers track?
//
// The rope starts at the hand_l/hand_r bone ORIGIN (player/spider/index.js —
// exits = [{point:(0,0,0),bone,weight:1}]), and the crowd's lines read the
// same sockets through pattern(). The visual hand follows whatever joint its
// skin weights name. If the wrist-area mesh is dominated by the forearm (or
// the bone origin sits away from the mesh's wrist), the drawn line leaves
// the hand the moment the rig articulates the wrist — "web not attaching to
// hands" — and the hand reads welded to the forearm — "arms are stiff".
// The same test at the ankle answers "feet are stiff" and the walk's sole
// tracking. No probe measured any of this: probe-fold-scan aggregates the
// whole arm chain (hand+lowerarm+upperarm as one), probe-stiffness measures
// bone motion, not mesh follow.
//
// Per pack, in bind pose, world space, scale-free:
//   hand_l/hand_r:
//     Lfa     forearm length (lowerarm origin → hand origin)
//     follow% of vertices within .16×Lfa of the wrist whose TOP weight is
//             hand_l/r — the share of the visual hand that rides the hand
//             bone (native ≈ 60-90 expected; parked-on-forearm ≈ <40)
//     park%   top weight lowerarm_l/r (the welded-hand signature)
//     drift   |wrist origin − centroid(hand-dominated verts)| / Lfa — the
//             bone-origin-vs-mesh placement error the rope inherits
//   foot_l/foot_r: same against lowerleg, radius .3×foot length
//     (foot length = foot origin → ball origin, lowerleg×.28 if no ball)
//   arm/leg per-slot dominant shares (upperarm/lowerarm/hand/…), the
//     chain-level number fold-scan could not see past
//   proportions: arm/leg/spine lengths and pelvis spread / (hip→foot),
//     Claude's fix-2 table input, gwen as the 1.0 reference
//
// Usage: node scripts/probe-terminal-follow.mjs [ids…]   (default: every pack)
import {readFile, readdir, writeFile} from 'node:fs/promises'
import {NodeIO} from '@gltf-transform/core'
import {ALL_EXTENSIONS} from '@gltf-transform/extensions'
import {MeshoptEncoder,MeshoptDecoder} from 'meshoptimizer'
import * as T from 'three'

await Promise.all([MeshoptEncoder.ready,MeshoptDecoder.ready])
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder})

function glb(pack){
  const nl=pack.readUInt32LE(0)
  const {descriptor}=JSON.parse(pack.subarray(4,4+nl).toString())
  const bin=pack.subarray(4+nl)
  const jsonStr=Buffer.from(JSON.stringify(descriptor))
  const jp=Buffer.concat([jsonStr,Buffer.alloc((4-jsonStr.length%4)%4,0x20)])
  const bp=Buffer.concat([bin,Buffer.alloc((4-bin.length%4)%4)])
  const total=12+8+jp.length+8+bp.length
  const out=Buffer.alloc(total)
  out.write('glTF',0,'ascii');out.writeUInt32LE(2,4);out.writeUInt32LE(total,8)
  out.writeUInt32LE(jp.length,12);out.write('JSON',16,'ascii');jp.copy(out,20)
  const off=20+jp.length
  out.writeUInt32LE(bp.length,off);out.write('BIN\0',off+4,'ascii');bp.copy(out,off+8)
  return out
}

const V=T.Vector3, Q=T.Quaternion, M=T.Matrix4
const originOf=(nodes,name)=>{
  const n=nodes.get(name); if(!n)return null
  const m=new M().fromArray(n.getWorldMatrix())
  return new V().setFromMatrixPosition(m)
}
const dist=(a,b)=>a?a.distanceTo(b):NaN

const rows=[]
const ids=process.argv.slice(2).length?process.argv.slice(2)
  :(await readdir('out/people')).filter(f=>f.endsWith('.bin')).map(f=>f.slice(0,-4))
for(const id of ids){
  try{
    const pack=await readFile('out/people/'+id+'.bin')
    const doc=await io.readBinary(glb(pack))
    const root=doc.getRoot()
    const skin=root.listSkins()[0]
    const nodes=new Map(skin.listJoints().map(n=>[n.getName(),n]))
    const prim=root.listMeshes()[0].listPrimitives()[0]
    const idx=prim.getAttribute('JOINTS_0').getArray()
    const wtA=prim.getAttribute('WEIGHTS_0')
    const wnorm=wtA.getNormalized()
    const wt=wnorm?Float32Array.from(wtA.getArray(),w=>w/255):wtA.getArray()
    const pa=prim.getAttribute('POSITION')
    const pos=pa.getArray()
    // gltf-transform: the normalized flag is getNormalized() (the .normalized
    // property is undefined — the page's loader reads the same flag as true).
    const norm=pa.getNormalized()?(pa.getArray().constructor.name==='Uint8Array'?127.5:pa.getArray().constructor.name==='Int8Array'?127:32767):1
    // The mesh node's world frame: the vertex positions' own space → world.
    // The pack's single mesh+skin node (unpartitioned), e.g. 'Agent Venom'.
    const meshNode=root.listNodes().find(n=>n.getMesh()&&n.getMesh().listPrimitives().includes(prim))
    const mm=new M().fromArray(meshNode.getWorldMatrix())
    const count=pa.getCount()
    const jn=skin.listJoints().map(n=>n.getName())
    const slot=new Map(jn.map((n,i)=>[n,i]))
    const P=i=>new V(pos[i*3]/norm,pos[i*3+1]/norm,pos[i*3+2]/norm).applyMatrix4(mm)

    // Joint origins in MESH BIND space — from the skin's inverse bind
    // matrices, not the joint nodes' rest transforms. The rig's node rest is
    // the canonical A-pose frame (hand_l at y≈1.15, hip y≈0.92); the mesh's
    // bind space is the rip's own centered frame (hand_l y≈0.32, feet y≈-0.84)
    // — the IBMs are the bridge the runtime skins through. The rope/mesh
    // consistency (does the drawn line land on the visual hand) lives exactly
    // here: a vertex follows its dominant bone's world delta, so the visual
    // hand tracks the hand bone iff the vertices at the hand's BIND origin
    // are dominated by that bone, and the rope's inherited drift is the
    // bone's bind origin vs those vertices' centroid — both in bind space.
    const ibmA=skin.getInverseBindMatrices()?.getArray()
    const bindOrigin=name=>{
      const j=jn.indexOf(name); if(j<0||!ibmA)return null
      return new V().setFromMatrixPosition(new M().fromArray(ibmA,16*j).invert())
    }
    const O={};for(const n of ['hip','spine_03','upperarm_l','lowerarm_l','hand_l',
      'upperarm_r','lowerarm_r','hand_r','upperleg_l','lowerleg_l','foot_l','ball_l',
      'upperleg_r','lowerleg_r','foot_r','ball_r','shoulder_l','shoulder_r'])
      O[n]=bindOrigin(n)
    // Dominant joint per vertex + bind positions of interest.
    const dom=new Int32Array(count)
    const pWrist=[O.hand_l,O.hand_r], pAnkle=[O.foot_l,O.foot_r]
    const nearWrist=[[],[]], nearAnkle=[[],[]], toeRegion=[[],[]]
    const handCent=[[0,0,0],[0,0,0]], footCent=[[0,0,0],[0,0,0]]
    let handDomN=[0,0], footDomN=[0,0]
    const slotDom={}, slotMass={}
    const DIG=['thumb','index','middle','ring','pinky'].flatMap(f=>
      ['01','02','03'].map(k=>f+'_'+k))
    const Lfa=[dist(O.lowerarm_l,O.hand_l),dist(O.lowerarm_r,O.hand_r)]
    const Lfoot=[dist(O.foot_l,O.ball_l??O.lowerleg_l),dist(O.foot_r,O.ball_r??O.lowerleg_r)]
    const rW=[.16*Lfa[0],.16*Lfa[1]], rA=[.3*Lfoot[0],.3*Lfoot[1]]
    // The toe mass rides distal of the ankle: the region is the ball's own
    // neighbourhood (the ankle-adjacent disc reads lowerleg for everyone,
    // natives included — the wrong test).
    const pToe=[O.ball_l??null,O.ball_r??null]
    const rT=[.5*Lfoot[0],.5*Lfoot[1]]
    const centroid=(acc,n)=>[acc[0]/n,acc[1]/n,acc[2]/n]
    const v=new V()
    for(let i=0;i<count;i++){
      let top=-1,topW=-1
      for(let k=0;k<4;k++){
        const w=wt[i*4+k];if(w<=0)continue
        const j=idx[i*4+k]
        slotMass[jn[j]]=(slotMass[jn[j]]??0)+w
        if(w>topW){topW=w;top=j}
      }
      dom[i]=top
      const dn=jn[top]??''
      slotDom[dn]=(slotDom[dn]??0)+1
      v.copy(P(i))
      for(let s=0;s<2;s++){
        const w=pWrist[s]
        if(w&&v.distanceTo(w)<rW[s]){
          nearWrist[s].push(i)
          if(dn==='hand_'+(s?'r':'l')){handDomN[s]++
            handCent[s][0]+=v.x;handCent[s][1]+=v.y;handCent[s][2]+=v.z}
        }
        const t=pToe[s]
        if(t&&v.distanceTo(t)<rT[s]){
          toeRegion[s].push(i)
        }
      }
    }
    const row={id,vertices:count}
    if(process.env.DIGDEBUG)console.log(id,'DIG sample:',DIG.slice(0,3),
      'slotDom digit keys:',Object.keys(slotDom).filter(k=>/thumb|index|middle|ring|pinky/.test(k)).length,
      'thumb_01_l dom:',slotDom['thumb_01_l'],'hand_l dom:',slotDom['hand_l'],
      'jn has thumb_01_l:',jn.includes('thumb_01_l'),'idx max:',Math.max(...idx),'jn.len:',jn.length)
    // Proportions (fix-2 input) read the rig's NODE rest — the frame the
    // procedural rig's IK targets and stride math actually drive — all over
    // hip→foot = 1. The bind-space origin above is the mesh's own frame.
    const R=name=>originOf(nodes,name)
    const body=(R('hip')&&R('foot_l'))?R('hip').distanceTo(R('foot_l')):NaN
    const pct=(a,b)=>b.length?+(100*a/b.length).toFixed(1):0
    for(let s=0;s<2;s++){
      const S=s?'r':'l', hand='hand_'+S, fore='lowerarm_'+S, foot='foot_'+S, leg='lowerleg_'+S
      const hc=handDomN[s]?centroid(handCent[s],handDomN[s]):null
      const fc=footDomN[s]?centroid(footCent[s],footDomN[s]):null
      row['hand'+S+'_follow']=pct(handDomN[s],nearWrist[s])
      row['hand'+S+'_discn']=nearWrist[s].length
      row['hand'+S+'_park']=pct(nearWrist[s].filter(i=>jn[dom[i]]===fore).length,nearWrist[s])
      row['hand'+S+'_drift']=hc&&O[hand]?+(dist(O[hand],new V(...hc))/Lfa[s]).toFixed(3):NaN
      // Toe follow: of the ball-neighbourhood vertices, the share dominated
      // by the ball (the bend's follower) vs parked on foot/lowerleg.
      row['ball'+S+'_dom']=pct(toeRegion[s].filter(i=>jn[dom[i]]==='ball_'+S).length,toeRegion[s])
      // Digit follow: vertices dominated by any of the 15 finger slots vs
      // the hand itself (both numbers — pct is array-based, divide here).
      const digN=DIG.reduce((a,d)=>a+(slotDom[d+'_'+S]??0),0)
      row['digits'+S+'_dom']=+(100*digN/(digN+(slotDom[hand]??0)||1)).toFixed(1)
    }
    // Per-slot dominant shares, arm and leg chains — twists included: the
    // rig writes the twist bones to carry the forearm's roll; a pack whose
    // twist slots hold no skin reads a rigid forearm screwed to the elbow.
    for(const s of ['upperarm','lowerarm','hand','foot','ball','upperleg','lowerleg',
      'upperarm_twist','lowerarm_twist','upperleg_twist','lowerleg_twist'])
      for(const S of ['l','r'])
        row[s+'_'+S+'_dom']=+((slotDom[s+'_'+S]??0)/count*100).toFixed(1)
    // Proportions (fix-2 input), all over hip→foot = 1.
    const seg=(a,b)=>{const x=R(a),y=R(b);return x&&y?x.distanceTo(y):NaN}
    row['arm_len']=+(((seg('shoulder_l','upperarm_l')+seg('upperarm_l','lowerarm_l')+seg('lowerarm_l','hand_l'))/body)).toFixed(2)
    row['leg_len']=+(((seg('upperleg_l','lowerleg_l')+seg('lowerleg_l','foot_l'))/body)).toFixed(2)
    const ul=R('upperleg_l'),ur=R('upperleg_r')
    row['spread']=ul&&ur?+(ul.distanceTo(ur)/body).toFixed(2):NaN
    row['torso']=+((seg('hip','spine_03'))/body).toFixed(2)
    // Rest-pose arm abduction: the rig rest's shoulder→elbow direction.
    const ua=R('upperarm_l'),la=R('lowerarm_l')
    const ud=ua&&la?new V().subVectors(la,ua).normalize():null
    row['arm_rest_deg']=ud?+(T.MathUtils.radToDeg(Math.asin(ud.y))).toFixed(0):NaN
    rows.push(row)
  }catch(e){rows.push({id,error:e.message})}
}
rows.sort((a,b)=>(a.handl_follow??99)-(b.handl_follow??99))

const NATIVE=new Set(['gwen','ghost','iron','spider'])
const f=r=>String(r??'—').padStart(6)
console.log('packs:',rows.length,'| ranked by hand_l follow% (wrist-region vertices whose top weight is the hand bone)')
console.log('pack'.padEnd(30),'hL_fol  hL_park hL_drf  hR_fol  digL%   ballL%  armL%  lowL%  handL% spread torso rest°')
for(const r of rows.slice(0,30))
  console.log((r.id+(NATIVE.has(r.id)?' *':'')).padEnd(30),
    f(r.handl_follow),f(r.handl_park),f(r.handl_drift),f(r.handr_follow),
    f(r.digitsl_dom),f(r.balll_dom),
    f(r.upperarm_l_dom),f(r.lowerarm_l_dom),f(r.hand_l_dom),
    f(r.spread),f(r.torso),f(r.arm_rest_deg))
const natives=rows.filter(r=>NATIVE.has(r.id)&&!r.error)
const su=rows.filter(r=>!NATIVE.has(r.id)&&!r.error)
if(natives.length){
  const med=a=>{const s=[...a].filter(x=>x!=null&&!Number.isNaN(x)).sort((x,y)=>x-y);return s.length?s[Math.floor(s.length/2)]:null}
  console.log('\nnative baseline:',natives.map(r=>`${r.id}: hand ${r.handl_follow}% park ${r.handl_park}% drift ${r.handl_drift} digits ${r.digitsl_dom}% ball ${r.balll_dom}%`).join('\n  '))
  console.log(`\nSU medians: handL follow ${med(su.map(r=>r.handl_follow))}% (native ${med(natives.map(r=>r.handl_follow))}%), `+
    `handL park ${med(su.map(r=>r.handl_park))}% (native ${med(natives.map(r=>r.handl_park))}%), `+
    `handL drift ${med(su.map(r=>r.handl_drift))} (native ${med(natives.map(r=>r.handl_drift))}), `+
    `digitsL ${med(su.map(r=>r.digitsl_dom))}% (native ${med(natives.map(r=>r.digitsl_dom))}%), `+
    `ballL ${med(su.map(r=>r.balll_dom))}% (native ${med(natives.map(r=>r.balll_dom))}%)`)
  // Rope risk counts only populated discs: an empty disc (chibi-class
  // meshes keep no vertices within .16×forearm of the wrist) has no
  // parked mass — the mesh hand and the rope both track the hand bone,
  // and the follow% there is a division by zero, not a defect.
  const rope=su.filter(r=>(r.handl_discn>0&&r.handl_follow<35)||(r.handr_discn>0&&r.handr_follow<35))
  const emptyDisc=su.filter(r=>(r.handl_discn??0)===0||(r.handr_discn??0)===0)
  const mitt=su.filter(r=>(r.digitsl_dom??0)<5)
  const toe=su.filter(r=>(r.balll_dom??0)<10||(r.ballr_dom??0)<10)
  console.log('rope-risk packs (populated wrist disc, hand follow <35%):',rope.length,'—',rope.slice(0,18).map(r=>r.id).join(', ')+(rope.length>18?` +${rope.length-18} more`:''))
  console.log('empty-disc packs (no vertices in the wrist disc — metric reads 0, no mass parked):',emptyDisc.length,'—',emptyDisc.slice(0,10).map(r=>r.id).join(', ')+(emptyDisc.length>10?` +${emptyDisc.length-10} more`:''))
  console.log('mitt packs (digit-dominated share of hand mass <5%):',mitt.length,'—',mitt.slice(0,20).map(r=>r.id).join(', ')+(mitt.length>20?` +${mitt.length-20} more`:''))
  console.log('toe-mass packs (ball share of toe region <10%):',toe.length,'—',toe.slice(0,14).map(r=>r.id).join(', ')+(toe.length>14?` +${toe.length-14} more`:''))
  // Proportion outliers (fix-2 table input): |ratio − gwen| where gwen is 1.
  const gw=natives.find(r=>r.id==='gwen')
  if(gw){
    for(const k of ['arm_len','leg_len','spread','torso']){
      const out=su.filter(r=>r[k]!=null&&Math.abs(r[k]/gw[k]-1)>.18)
      console.log(`proportion outliers ${k} (gwen ${gw[k]}, ±18%): ${out.length} — `+
        out.slice(0,10).map(r=>`${r.id} ${r[k]}`).join(', ')+(out.length>10?` +${out.length-10} more`:''))
    }
  }
}
const fails=rows.filter(r=>r.error)
if(fails.length)console.log('\nERRORS:',fails.map(r=>r.id+': '+r.error).join(' | '))
await writeFile('out/probe-terminal-follow.json',JSON.stringify({at:new Date().toISOString(),rows},null,1))
console.log('\nfull table -> out/probe-terminal-follow.json')
