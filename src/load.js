import {Texture,NoColorSpace} from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {MeshoptDecoder} from 'meshoptimizer/decoder'
import {loadPack} from './delivery.js'
import {perf} from './perf.js'
import {capped,sized} from './render/budget.js'

async function painting(name,bytes,map=new Texture(),share=1){
  // ImageBitmap applies the UV flip at decode time. Sample the painting's
  // display RGB and straight alpha directly in the scene shaders.
  let image=await createImageBitmap(new Blob([bytes],{type:'image/webp'}),{
    imageOrientation:'flipY',colorSpaceConversion:'none',premultiplyAlpha:'none'
  })
  // A painting sent at a share of its size (render/budget.js) is resized
  // from the decoded one, whose size is not known before.
  const [resizeWidth,resizeHeight]=sized(image.width,image.height,share)
  if(resizeWidth<image.width||resizeHeight<image.height){
    const full=image
    image=await createImageBitmap(full,{resizeWidth,resizeHeight,resizeQuality:'high',
      colorSpaceConversion:'none',premultiplyAlpha:'none'})
    full.close()
  }
  map.image=image
  map.name=name
  map.flipY=false
  map.colorSpace=NoColorSpace
  map.needsUpdate=true
  return map
}

// Supply the internal glTF buffer directly to Three's dependency cache.
async function model(descriptor,block,low,sheets){
  const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
  loader.register(parser=>({
    name:'scene-buffer',
    beforeRoot(){
      parser.cache.add('buffer:0',Promise.resolve(block))
      // Resize only the scan during decode. Leave the sky and art at full detail.
      if(low)parser.textureLoader.setOptions?.({
        premultiplyAlpha:'none',resizeWidth:1024,resizeHeight:1024,resizeQuality:'high'
      })
    }
  }))
  const asset=await loader.parseAsync(descriptor,'')
  // The parser holds the pack's block, and all it read from it, for as long
  // as it is held. Nothing asks it again once the scene is made.
  asset.parser=null
  // A loader that decodes through an image element takes no options, and
  // handed the light tier the scan at full size, four times the texels:
  // there it is resized after the decode.
  if(low)asset.scene.traverse(o=>{
    for(const m of [o.material??[]].flat())capped(sheets,m.map,1024)
  })
  return asset
}

// A person other than Rook: a pack of their own, with no paintings. The
// pack's index may carry a manifest (the spider bake embeds one): it rides
// the loaded asset so the player can reconcile the bank at boot.
export async function person(id,progress=()=>{}){
  const parts=__PEOPLE__[id]
  if(!parts)throw new Error('Unknown person')
  const file=await loadPack(parts,progress)
  const size=new DataView(file).getUint32(0,true)
  const {descriptor,manifest}=JSON.parse(new TextDecoder().decode(new Uint8Array(file,4,size)))
  const asset=await model(descriptor,file.slice(4+size),false)
  if(manifest)asset.manifest=manifest
  return asset
}

// sheets: the painted sheets' shares on this page (render/budget.js).
export async function load(progress=()=>{},low=false,targets={},sheets=null){
  const file=await loadPack(__SCENE_PARTS__,progress)
  const fetched=perf.span('scene download')
  const size=new DataView(file).getUint32(0,true)
  const {paintings,descriptor}=JSON.parse(new TextDecoder().decode(new Uint8Array(file,4,size)))
  let offset=4+size,finished=0
  // A painting whose target is null is one this city never draws: its bytes
  // are passed over, not decoded.
  const wanted=paintings.filter(([name])=>targets[name]!==null).length
  const maps=paintings.flatMap(([name,length])=>{
    const bytes=new Uint8Array(file,offset,length)
    offset+=length
    if(targets[name]===null)return []
    return painting(name,bytes,targets[name],sheets?.share(name)).then(map=>{
      progress(.71+.15*++finished/wanted)
      return map
    })
  })

  const [asset,sky,...others]=await Promise.all([model(descriptor,file.slice(offset),low,sheets),...maps])
  const art=Object.fromEntries(others.map(map=>[map.name,map]))
  progress(1)
  perf.span('scene decode',fetched)
  return {asset,sky,art}
}
