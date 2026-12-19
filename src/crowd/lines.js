import * as T from 'three'

// Other players' lines, all in one draw: each instance is a straight stroke
// from a hand to its anchor, widened on screen to at least a pixel or so,
// silver in the rope's colour with an indigo edge, as the player's own line
// is painted (game/fiber/nib.js).
const vertexShader=/*glsl*/`
uniform vec4 viewport;
attribute vec2 corner;   // along 0..1, side -1..1
attribute vec3 from;
attribute vec3 to;
attribute vec4 tint;     // rope colour, fade
varying vec3 vTint;
varying vec2 vStroke;
void main(){
  vec4 a=projectionMatrix*viewMatrix*vec4(from,1.), b=projectionMatrix*viewMatrix*vec4(to,1.);
  // Keep both ends in front of the camera.
  if(a.w<.1)a=mix(a,b,(.1-a.w)/max(1e-4,b.w-a.w));
  if(b.w<.1)b=mix(b,a,(.1-b.w)/max(1e-4,a.w-b.w));
  vec2 sa=a.xy/a.w*viewport.zw, sb=b.xy/b.w*viewport.zw;
  vec2 dir=normalize(sb-sa+vec2(1e-5,0.));
  vec2 side=vec2(-dir.y,dir.x);
  vec4 p=mix(a,b,corner.x);
  float scale=clamp(viewport.w/900.,.83,1.85);
  float metres=.014*projectionMatrix[1][1]*.5*viewport.w/max(.1,p.w);
  float radius=max(.7*scale,min(2.6*scale,metres));
  vStroke=vec2(corner.y*(radius+1.),radius);
  vTint=tint.rgb;
  gl_Position=p;
  gl_Position.xy+=side*corner.y*(radius+1.)*2.*p.w/viewport.zw;
  gl_Position.z*=1.;
  vStroke.x*=step(.001,tint.a);
}`
const fragmentShader=/*glsl*/`
varying vec3 vTint;
varying vec2 vStroke;
void main(){
  float d=abs(vStroke.x), r=vStroke.y;
  float core=clamp(r+.5-d,0.,1.);
  float edge=clamp(r+1.2-d,0.,1.)-core;
  float a=core+.7*edge;
  if(a<.01)discard;
  vec3 c=mix(vec3(.105,.065,.218),vTint*vec3(.78,.86,1.02),core/max(a,.001));
  gl_FragColor=vec4(c,a);
}`

export function lines(ctx,limit){
  const geometry=new T.InstancedBufferGeometry()
  geometry.setAttribute('corner',new T.BufferAttribute(new Float32Array([0,-1,0,1,1,-1,1,1]),2))
  geometry.setAttribute('position',new T.BufferAttribute(new Float32Array(12),3))
  geometry.setIndex([0,2,1,1,2,3])
  const stride=10
  const data=new Float32Array(limit*stride)
  const buffer=new T.InstancedInterleavedBuffer(data,stride).setUsage(T.DynamicDrawUsage)
  geometry.setAttribute('from',new T.InterleavedBufferAttribute(buffer,3,0))
  geometry.setAttribute('to',new T.InterleavedBufferAttribute(buffer,3,3))
  geometry.setAttribute('tint',new T.InterleavedBufferAttribute(buffer,4,6))
  geometry.instanceCount=0
  const viewport=new T.Vector4()
  const material=new T.ShaderMaterial({name:'Crowd lines',vertexShader,fragmentShader,uniforms:{viewport:{value:viewport}},
    transparent:true,depthTest:true,depthWrite:false,side:T.DoubleSide})
  const mesh=new T.Mesh(geometry,material)
  mesh.name='Crowd lines'
  mesh.frustumCulled=false
  mesh.renderOrder=11
  mesh.onBeforeRender=renderer=>renderer.getCurrentViewport(viewport)
  return {mesh,data,stride,
    commit(n){
      geometry.instanceCount=n
      mesh.visible=n>0
      if(!n)return
      buffer.clearUpdateRanges()
      buffer.addUpdateRange(0,n*stride)
      buffer.needsUpdate=true
    },
    dispose(){geometry.dispose();material.dispose()}}
}
