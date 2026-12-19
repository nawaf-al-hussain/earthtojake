// A phone's or tablet's graphics card gets a big pass in portions. Everything
// drawn into one target otherwise reaches it as a single piece of work, and
// a browser gives up the page's graphics when one piece takes too long or
// fails. The draws, their order and the picture stay the same.
export const portion=2e6

// The vertices one draw of an object reads, over all its copies.
export function vertices(o,geometry,group){
  const {index,attributes,drawRange}=geometry
  const all=Math.min(index?.count??attributes.position?.count??0,drawRange.count)
  const copies=o.isInstancedMesh?o.count:
    geometry.isInstancedBufferGeometry?Math.min(geometry.instanceCount??Infinity,geometry._maxInstanceCount??1):1
  return Math.min(all,group?.count??Infinity)*copies
}

// For onAfterRender: hands over what was drawn so far once it is a portion.
export function inPortions(size=portion){
  let drawn=0
  return function(renderer,scene,camera,geometry,material,group){
    drawn+=vertices(this,geometry,group)
    if(drawn<size)return
    drawn=0
    renderer.getContext().flush()
  }
}
