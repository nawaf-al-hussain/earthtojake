import { lake, isle, shore, tau, cuts } from './plan.js'

// The lake as something to swim in. Heights are from the lawn. The streets
// under the terrace leave a thin slab above them, so the bed there is only
// as low as a swimmer needs; between the streets two pools take a dive.
export const tide = .16, bed = -.7, pool = -1.4
const steps = 24, strip = 3, bank = 4.2

// The kerb's own line: the water ends where it stands.
export const line = Array.from({length:steps},(_,i) => shore(tau*i/steps))

// The stretches of a row of the plan that lie in the water.
function across(z) {
  const xs = []
  for (let i = 0; i < steps; i++) {
    const [a,b] = line[i], [c,d] = line[(i+1)%steps]
    if (b > z !== d > z) xs.push(a+(c-a)*(z-b)/(d-b))
  }
  return xs.sort((a,b) => a-b)
}
export function afloat(x, z) {
  if (Math.abs(z-lake.z) > lake.rz+8 || Math.abs(x-lake.x) > lake.rx+10) return false
  let inside = false
  for (const u of across(z)) if (u < x) inside = !inside
  return inside
}

// What is dug out of the terrace: rows of rectangles that cover the water,
// a little wider than it. The bank fills them in again up to the kerb.
const dug = []
{
  const near = Math.min(...line.map(([,z]) => z)), far = Math.max(...line.map(([,z]) => z))
  for (let z = near; z < far; z += strip) {
    const end = Math.min(far,z+strip)
    const xs = [...across(z+1e-6),...across(end-1e-6),...line.filter(([,v]) => v >= z && v <= end).map(([x]) => x)]
    dug.push([Math.min(...xs),z,Math.max(...xs),end])
  }
}
// Clear of the island, the streets and the bank.
const pools = [[87,120,133,cuts.z[1][0]],[84,cuts.z[1][1],isle.x-isle.r-1.5,180]]

const shared = ([a,b,c,d], [l,n,r,f]) => {
  const rect = [Math.max(a,l),Math.max(b,n),Math.min(c,r),Math.min(d,f)]
  return rect[2]-rect[0] > 1e-6 && rect[3]-rect[1] > 1e-6 ? rect : null
}

// Split one slab of the terrace, [left, near, right, far], into what stays
// as it was and the bed of the lake: [rect, top].
export function excavate(rect, carve, earth) {
  let dry = [rect]
  const out = []
  for (const row of dug) {
    const wet = shared(rect,row)
    if (!wet) continue
    dry = carve(dry,wet)
    let shallow = [wet]
    if (earth) for (const p of pools) {
      const deep = shared(wet,p)
      if (!deep) continue
      shallow = carve(shallow,deep)
      out.push([deep,pool])
    }
    for (const r of shallow) out.push([r,bed])
  }
  return [...dry.map(r => [r,0]),...out]
}

// The kerb stands in the water with the lawn behind it. A swimmer pulls up
// onto it as onto a pier, and a walker steps over it and in.
export function banks(park) {
  for (let i = 0; i < steps; i++) {
    const [a,b] = line[i], [c,d] = line[(i+1)%steps]
    const x = (a+c)*.5, z = (b+d)*.5, w = Math.hypot(c-a,d-b), yaw = Math.atan2(b-d,c-a)
    // Outward from the water.
    let u = (d-b)/w, v = (a-c)/w
    if (u*(x-lake.x)+v*(z-lake.z) < 0) { u = -u; v = -v }
    const s = park.at(x,z)
    s.solid(x,(.34+bed)*.5,z,w+.3,.34-bed,.6,yaw,{tag:'pier',grip:false,roof:false})
    s.solid(x+u*bank*.5,bed*.5,z+v*bank*.5,w+1.1,-bed,bank,yaw)
  }
}
