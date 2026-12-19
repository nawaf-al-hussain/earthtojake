import { Sphere, Vector3 } from 'three'

// Stationary items are grouped about one city block at a time. Each
// query returns the same scratch list in street order, including on seek.
// An item is a record with its place (x, z, and y if it has one), or, where
// a map has too many to keep a record of each, a number of the caller's
// own, filed at the x and z given with it.
export function nearby(reach,padding) {
  const pitch=88, grid=new Map(), view=[], point=new Vector3()
  function add(item,x=item.x,z=item.z) {
    const key=256*Math.floor(z/pitch)+Math.floor(x/pitch)
    let cell=grid.get(key)
    if(!cell) {
      cell={bounds:new Sphere(),cutoff:0,items:[]}
      grid.set(key,cell)
    }
    const {bounds,items}=cell
    if(items.length) bounds.radius-=padding
    bounds.expandByPoint(point.set(x,item.y??-18.2,z))
    cell.cutoff=(bounds.radius+reach)**2
    bounds.radius+=padding
    items.push(item)
  }
  function visible(eye,frustum) {
    const left=Math.floor((eye.x-reach)/pitch),right=Math.floor((eye.x+reach)/pitch)
    const last=Math.floor((eye.z+reach)/pitch)
    view.length=0
    for(let row=Math.floor((eye.z-reach)/pitch);row<=last;row++) {
      for(let k=256*row+left;k<=256*row+right;k++) {
        const cell=grid.get(k)
        if(cell && eye.distanceToSquared(cell.bounds.center)<=cell.cutoff &&
            frustum.intersectsSphere(cell.bounds)) view.push(cell.items)
      }
    }
    return view
  }
  return {add,visible}
}
