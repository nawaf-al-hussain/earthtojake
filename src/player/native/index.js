// The native player: any pack re-rigged onto the game's own skeleton
// (scripts/gwen-native.mjs — see docs/NATIVE-MODELS.md) plays through the
// spider player's machinery, which is the game's own procedural character
// with the suit shaded from the pack's diffuse map. The marker node
// 'native-person' discriminates these packs from tailored scan packs, as
// 'spider-native' does for his. Alex Ross and both Miles Morales packs
// retired 2026-12-26 on the owner's call (docs/NATIVE-MODELS.md §10).
import * as T from 'three'
import {makeSpiderPlayer} from '../spider/index.js'

export function isNative(asset){
  return !!asset?.scene?.getObjectByName('native-person')
}

export function makeNativePlayer(asset,shared={},look={}){
  // The pack's own mesh node carries the character's name ('Spider-Gwen',
  // 'Miles Morales'); keep it on the player's root for the UI.
  const mesh=asset.scene.getObjectByProperty('isSkinnedMesh',true)
  const name=mesh?.parent?.name??mesh?.name??'Native'
  const player=makeSpiderPlayer(asset,shared,look)
  player.root.name=name
  // The same read-only probe the spider player mounts, under ?nativeprobe=1:
  // the skin slots as the page's own loader decoded them, which is the
  // authority over any offline decode.
  if(typeof location!=='undefined'&&location.search.includes('nativeprobe')){
    const m=asset.scene.getObjectByProperty('isSkinnedMesh',true)
    const bindCheck=()=>{
      const slots={}
      const si=m.geometry.getAttribute('skinIndex').array
      const sw=m.geometry.getAttribute('skinWeight').array
      const names=m.skeleton.bones.map(b=>b.name)
      for(let i=0;i<si.length;i++)
        if(sw[i]>0.01)slots[names[si[i]]]=(slots[names[si[i]]]??0)+1
      return {slots,count:Object.keys(slots).length}
    }
    window.__native={root:player.root,name,bindCheck}
  }
  return player
}
