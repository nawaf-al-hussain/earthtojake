import { Mesh, ShaderMaterial, Shape, ShapeGeometry, Vector2 } from 'three'
import { west, north, deck } from './plan.js'
import { line, tide } from './basin.js'
import { rippling, trail } from '../../river/currents.js'

// The rings a swimmer leaves on the lake: those of the river, laid over the
// painted water as light strokes. Nothing is drawn while nobody is in it.
export function rings(ctx) {
  const shape = new Shape(line.map(([x,z]) => new Vector2(x,-z)))
  const uniforms = {time:ctx.u.time,night:ctx.u.night,...trail(ctx)}
  const material = new ShaderMaterial({uniforms,transparent:true,depthWrite:false,
    vertexShader:/*glsl*/`
varying vec2 at;
void main() {
  vec4 p = modelMatrix*vec4(position,1.);
  at = p.xz;
  gl_Position = projectionMatrix*viewMatrix*p;
}`,
    fragmentShader:/*glsl*/`
varying vec2 at;
uniform float time, night;
float soft(float x) { return exp2(-x*x); }
float stripe(float x, float width, float blur) {
  return 1.-smoothstep(width-blur,width+blur,abs(x));
}
${rippling}
void main() {
  float chop = .5*sin(at.x*2.3+sin(at.y*1.7+time)*1.4)*sin(at.y*2.9-time*.8);
  float wet = ripple(at,chop,0.);
  if (wet < .01) discard;
  gl_FragColor = vec4(mix(vec3(.93,1.,.88),vec3(.4,.6,.78),night),min(.8,wet*.75));
}`})
  const mesh = new Mesh(new ShapeGeometry(shape),material)
  mesh.name = 'Lake rings'
  mesh.rotation.x = -Math.PI/2
  mesh.position.set(west,deck+tide+.03,north)
  mesh.renderOrder = 7
  mesh.visible = false
  ctx.scene.add(mesh)
  ctx.tick(() => {
    const a = ctx.action
    mesh.visible = a?.water > deck && (a.mode === 'swim' || a.splashAge < 2.8)
  })
}
