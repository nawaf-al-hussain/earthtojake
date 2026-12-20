// Evening sky — verbatim port of the original's "Hour of the swifts" sky
// shader: two painted backdrops (sundown / east) rolled onto the dome and
// blended along a soft crescent that follows the sun, plus sun disc glow,
// horizon blush and the anti-sun cool wash. Paintings are the extracted
// originals loaded from /paintings/.
import * as THREE from "three";

// Shared sun direction — matches the original world uniforms (0.26, 0.225, -0.94).
export const SUN_DIR = new THREE.Vector3(0.26, 0.225, -0.94).normalize();

async function loadPainting(url) {
  const blob = await (await fetch(url)).blob();
  const bmp = await createImageBitmap(blob);
  const tex = new THREE.Texture(bmp);
  tex.flipY = true; // createImageBitmap not flipped; shader expects standard UV
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

export async function loadSkyTextures() {
  const [sundown, east] = await Promise.all([
    loadPainting("/paintings/sundown.webp"),
    loadPainting("/paintings/east.webp"),
  ]);
  return { sundown, east };
}

const SKY_FRAG = /* glsl */ `
uniform float time,night,paint;
uniform sampler2D dye,leeward;
uniform vec3 sun;
varying vec3 direction;
float skySeed(vec3 p) {
  p=fract(p*vec3(.1142,.1031,.1227));
  p+=dot(p,p.yzx+29.17);
  return fract((p.x+p.y)*p.z);
}
vec3 twilight(vec3 d,float h) {
  if(h<.074)return vec3(0.);
  vec3 field=d*148.;
  vec3 cell=floor(field);
  float spark=skySeed(cell);
  vec3 b=fract(field)-.5;
  float pin=1.-smoothstep(.032,.122,length(b));
  float light=pin*smoothstep(.9,.996,spark)*smoothstep(.076,.345,h);
  vec3 lunar=normalize(vec3(.692,.246,.761));
  vec3 dl=d-lunar;
  float dist=length(dl);
  float glow=.165*exp(-dist*10.)+.29*exp(-dist*47.);
  vec3 sphere=dl/.0179;
  sphere-=lunar*sqrt(max(0.,1.-dot(sphere,sphere)));
  float lit=smoothstep(-.09,.12,dot(sphere,sun));
  float bands=sin(1620.*dl.x+3070.*dl.y)*.023+cos(892.*dl.z-1051.*dl.y)*.037;
  float face=(1.-smoothstep(.017,.0187,dist))*(.115+(.89+bands)*lit);
  return vec3(.449,.638,.96)*(glow+light*.72)+vec3(1.18,1.12,1.04)*face;
}
void main(){
  vec3 ray=normalize(direction);
  vec2 east=ray.xz/max(length(ray.xz),.001);
  float arc=atan(east.x,-east.y);
  float height=asin(clamp(ray.y,-1.,1.));
  float glowDir=dot(east,normalize(sun.xz));
  float west=smoothstep(-.29,.66,glowDir);
  float starward=dot(ray,normalize(vec3(sun.x,.156,sun.z)));
  float h=smoothstep(-.12,.94,height);
  // The two paintings meet along a soft crescent that follows the sun.
  // Let the highest cirrus slide just a little faster than the cloud bank.
  float u0=.414+arc*.229+.016*sin(.025*time)*(1.+h);
  float v0=.136+.90*(1.-exp(-3.76*max(-.08,height)))+.017*sin(4.*arc+.022*time);
  vec2 unroll=vec2(u0,clamp(v0,.015,.996));
  float skyway=atan(-east.x,east.y);
  vec2 u2=vec2(.445+.224*skyway+.027*sin(.018*time),clamp(.014+1.32*height,.015,.997));
  vec3 back=texture2D(leeward,u2).rgb;
  float cloud=dot(back,vec3(.31,.56,.13));
  vec3 direct=texture2D(dye,unroll).rgb;
  vec3 celadon=mix(vec3(.96,.674,.68),vec3(.239,.292,.585),smoothstep(-.02,.83,height));
  vec3 cool=mix(celadon,back*vec3(.92,.934,1.03)+vec3(.07,-.021,.028),.78);
  vec3 zenith=vec3(.117,.167,.406);
  direct=mix(direct,zenith,smoothstep(.382,.88,height));
  vec3 air=mix(cool,direct,west);
  air=mix(air,zenith,smoothstep(.817,1.445,height));
  float clouds=(mix(cloud,dot(direct,vec3(.31,.56,.13)),west)-.45)*(1.-smoothstep(.54,1.05,height));
  float nightPhase=max(0.,glowDir);
  vec3 evening=mix(vec3(.214,.314,.572)+vec3(.279,.103,.052)*pow(nightPhase,4.),vec3(.025,.071,.203),smoothstep(-.055,.413,height));
  evening+=vec3(.222,.166,.287)*clouds*(1.-.71*h);
  evening+=vec3(.116,.049,.101)*back.r*back.r*(1.-h)*(1.-west);
  evening+=vec3(.068,.005,.082)*smoothstep(-.8,.87,east.x)*(1.-h);
  evening-=vec3(.064,.043,0.)*smoothstep(.045,.23,height)*(1.-h);
  if(night>.001)evening+=twilight(ray,height);

  // A narrow peach wash still catches the underside of the cloud bank.
  float horizonLight=smoothstep(-.08,.038,height)*(1.-smoothstep(.066,.558,height));
  float key=smoothstep(.06,.24,height);
  float rose=(1.-.83*west)*horizonLight;
  float warmth=clamp(.51+2.1*(back.r-back.b),.0,1.);
  vec3 blush=(mix(vec3(.135,-.068,-.067),vec3(.183,-.115,-.126),warmth)*rose+
    (.35+.45*west)*vec3(.089,-.043,-.054)*horizonLight);
  air+=.83*blush*(.94-.34*key);
  air=mix(air,evening,night);
  float disc=1.-smoothstep(.000115,.000148,1.-starward);
  vec3 sunset=exp((starward-1.)*19.)*vec3(.223,.117,.068)
    +exp((starward-1.)*85.)*vec3(.406,.195,.055)
    +exp((starward-1.)*570.)*vec3(.531,.34,.116);
  air+=(sunset+disc*vec3(1.88,1.70,1.27))*(1.-night);
  vec3 real=mix(vec3(.982,.716,.572),vec3(.29,.47,.73),smoothstep(-.04,.65,height));
  real+=vec3(.9,.65,.37)*(pow(max(0.,starward),70.)+disc);
  air=mix(real*(1.-.66*night),air,paint);
  air=mix(air,vec3(.26,.227,.446)*(1.-.68*night),1.-smoothstep(-.16,.012,height));
  gl_FragColor=vec4(air,1.);
}
`;

export function makeSky(textures) {
  const mat = new THREE.ShaderMaterial({
    name: "Hour of the swifts",
    uniforms: {
      time: { value: 0 },
      night: { value: 0 }, // dusk uniform drives the star phase; sundown keeps 0
      paint: { value: 1 },
      dye: { value: textures.sundown },
      leeward: { value: textures.east },
      sun: { value: SUN_DIR.clone() },
    },
    vertexShader: /* glsl */ `
      varying vec3 direction;
      void main(){
        direction=position;
        vec4 p=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);
        gl_Position=p.xyww;
      }
    `,
    fragmentShader: SKY_FRAG,
    side: THREE.BackSide,
    depthWrite: false,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 32), mat);
  sky.name = "Evening sky";
  sky.frustumCulled = false;
  return sky;
}

// Analytical air / aerial perspective — verbatim port of the original fog
// shader. Returns GLSL snippet defining `vec3 air(vec3 rgb, vec3 worldPoint)`.
// Expects the calling shader to declare uniforms: sun (vec3), night (float).
export const AIR_GLSL = /* glsl */ `
vec3 air(vec3 rgb, vec3 worldPoint){
  vec3 rayB = worldPoint - cameraPosition;
  float reachB = length(rayB);
  rayB *= 1./max(.025,reachB);
  vec2 azB = rayB.xz*inversesqrt(dot(rayB.xz,rayB.xz)+.00001);
  float westB = dot(azB,normalize(sun.xz))*smoothstep(.025,.682,length(rayB.xz));
  float forwardB = clamp(westB*.5+.5,0.,1.);
  float sunsetB = pow(forwardB,4.);
  float haloB = pow(max(0.,dot(rayB,normalize(vec3(sun.x,.115,sun.z)))),9.);
  float roofB = smoothstep(-21.,34.,min(worldPoint.y,(worldPoint.y+cameraPosition.y)*.5));
  float lowerB = 1.-smoothstep(-25.,5.,worldPoint.y);
  // A vertical drop through a canyon sees a thinner column of dusty
  // air than a horizontal view spanning the same distance.
  float deckB = smoothstep(24.,287.,cameraPosition.y);
  float towerB = deckB*(1.-smoothstep(1080.,2850.,reachB));
  float diveB = smoothstep(.13,.92,-rayB.y);
  float columnB = max(0.,reachB-4.5)*(1.-.475*smoothstep(.41,1.,-rayB.y));
  float distanceB = columnB*(1.-towerB*(.41+.24*diveB));
  float horizonB = smoothstep(42.,510.,reachB);
  float depthB=distanceB*(.00357+lowerB*.00228+sunsetB*.00104)/(1.+distanceB*.00129);
  float hazeB = 1.-exp(-depthB*(1.-.235*towerB));
  float acrossB=smoothstep(-.46,.64,rayB.x);
  vec3 eastB = mix(vec3(.286,.483,.628),vec3(.383,.36,.639),acrossB);
  vec3 glowB = mix(eastB,vec3(.72,.42,.496),sunsetB);
  glowB = mix(glowB, vec3(.877,.48,.546),sunsetB*roofB);
  glowB = mix(glowB,vec3(.54,.629,.825)+vec3(.42,.045,-.16)*sunsetB,horizonB*(.55+.42*roofB));
  glowB = mix(glowB, mix(vec3(.256,.4,.547),vec3(.407,.307,.524),acrossB),lowerB*.57);
  glowB += vec3(.202,.174,.133)*haloB*(.25+roofB*.75);
  vec3 darkB = mix(vec3(.095,.102,.249),vec3(.235,.208,.45),roofB);
  darkB += vec3(.28,.105,.024)*haloB;
  vec3 fogB = mix(glowB,darkB,night);
  // From the observation deck the open air above a roof is clear.
  // Pools of cold light gather between the rows below. Separate the
  // illuminated upper stories from those pools, even a mile away.
  float layerB = smoothstep(-36.,345.,worldPoint.y+.155*reachB);
  float rakeB = smoothstep(.27,.99,westB);
  vec3 inkB = mix(vec3(.072,.139,.335),vec3(.172,.107,.295),acrossB);
  vec3 highB = mix(vec3(.274,.486,.742),vec3(.501,.347,.632),acrossB);
  vec3 shadeB = mix(inkB,highB,.12+.85*layerB);
  vec3 rimB = mix(vec3(.203,.132,.315),vec3(.814,.325,.418),layerB);
  vec3 sunsetAirB = mix(shadeB,rimB,rakeB);
  sunsetAirB += vec3(.366,.196,.067)*haloB*(.14+.86*layerB);
  vec3 indigoB = mix(vec3(.044,.061,.194),vec3(.12,.158,.375),layerB);
  indigoB += vec3(.223,.071,.041)*haloB;
  fogB=mix(fogB,mix(sunsetAirB,indigoB,night),deckB*(1.-smoothstep(1170.,2670.,reachB)));
  float glimmerB=smoothstep(.45,1.31,max(rgb.r,max(rgb.g,rgb.b)));
  float preserveB=.17*clamp(max(rgb.r,max(rgb.g,rgb.b))-1.,0.,1.);
  preserveB+=glimmerB*towerB*(.295+.35*night);
  vec3 washedB = mix(rgb,fogB,hazeB*(1.-preserveB));
  return washedB;
}
`;
