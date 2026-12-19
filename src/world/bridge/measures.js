// The Brooklyn Bridge's own measures, shared by all that builds it.
import { route } from './crossing.js'

// Local X crosses the deck. Chainage s increases toward Manhattan along -Z.
export const span = 343 * Math.SQRT2, skew = .72
export const anchors = [-243,span+270], farEnd = 882
export const grade = s => 13-.000041*(s-span/2)**2
export const at = (x,h,s) => [x,grade(s)+h,-s]

// The walk across, where the bridge is open to it: its route, where it
// ends and lands on the island, and the grade of the way down between
// the two. wire: the bridge's lines and lamps. civic: whether the landing
// has its pavilion and plaza.
export function walk(frame,wire,{end,civic}) {
  const path={...route(frame,grade,span),at,wire,anchor:anchors[1],end,landing:1010,civic}
  const slope=-.000082*(path.end-span/2), length=path.landing-path.end
  const top=grade(path.end), bend=(top+length*slope+13.76)/(length*length)
  path.exitGrade=s=>top+(s-path.end)*(slope-bend*(s-path.end))
  return path
}
