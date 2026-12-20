uniform vec3 sun;
uniform float time,wind,paint,night;
#ifdef PIGMENT_TABLE
uniform highp usampler2D pigmentTable;
uniform highp int pigmentOffset;
attribute float pigmentKey;
#elif defined(USE_COLOR_ALPHA)
// A colour of four numbers (render/pad.js, folded): the surface's kind is
// its fourth byte, and glow and shade are shine. With FOLDED_CELL (the far
// tier), that byte and the normal's fourth (bearing) are kind + 16 * cell.
attribute vec2 shine;
#ifdef FOLDED_CELL
attribute vec4 bearing;
#endif
#else
attribute vec3 surface;
#endif
varying vec3 vPoint, vForm, vTint, vSurface, vBoard;
varying vec2 vCard;
/* bend declarations */
void main(){
  mat4 m = modelMatrix;
#if defined(USE_COLOR_ALPHA) && !defined(PIGMENT_TABLE)
#ifdef FOLDED_CELL
  int folded=int(color.a*255.+.5)+256*int(bearing.w*127.+.5);
  vec3 surface=vec3(float(folded&15),shine);
  float cell=float(folded>>4);
#else
  vec3 surface=vec3(floor(color.a*255.+.5),shine);
#endif
#endif
#ifdef PIGMENT_TABLE
  int ink=pigmentOffset+int(pigmentKey);
  uvec4 row=texelFetch(pigmentTable,ivec2(ink&511,ink>>9),0);
  vec3 form=vec3(unpackSnorm2x16(row.x),unpackSnorm2x16(row.y).x);
  vec3 pigment=vec3(uvec3(row.w,row.w>>8,row.w>>16)&255u)*(1./255.);
  vec3 surface=vec3(unpackHalf2x16(row.y).y,unpackHalf2x16(row.z));
#else
  vec3 form=normal;
  vec3 pigment=color.rgb;
#endif
#ifdef USE_INSTANCING
  m *= instanceMatrix;
#endif
#ifdef USE_INSTANCING_COLOR
  pigment *= instanceColor;
#endif
  vec4 world = m*vec4(position,1.);
  vec3 wp = world.xyz;
  mat3 basis = mat3(m);
  vec3 norm = normalize(basis*(form/max(vec3(.0000001),vec3(dot(basis[0],basis[0]),dot(basis[1],basis[1]),dot(basis[2],basis[2])))));
  vec2 vUv=uv;
  /* bend */
  vPoint=wp;
#ifdef IN_MOTION
  vBoard=position;
#else
  vBoard=world.xyz;
#endif
  vCard=vUv;
  vForm=norm;
  vTint=pigment;
  vSurface=surface;
  gl_Position=projectionMatrix*viewMatrix*vec4(wp,1.);
}
