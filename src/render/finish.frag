uniform sampler2D film, depths, aura1, aura2, aura3, aura4;
uniform sampler2D shafts;
uniform sampler2D reflected;
uniform mat4 invProj;
uniform vec2 shaftPx;
uniform vec2 stepSize;
uniform float nearZ,farZ,focus,paint,night,vision,inkLoad;
uniform vec3 sunRay;
uniform vec4 press,extra,burst,dash,panel;
// The motion family's own gains (render/look.js): the strokes' (x) and
// the impressions' (y) — the menu's Print page switches both.
uniform vec2 trace;
// Noir's own uniform (render/look.js): the amount (x), the letterbox's
// bar (y), the grain's seed (z) and the projector's flicker (w).
uniform vec4 noir;
// The suit grades' own uniform (render/look.js): the venom charge (x),
// Spider-2099 (y) and the symbiote (z), one switch each, the fourth
// channel spare.
uniform vec4 suit;
// The weather's own uniform (render/look.js): the shower's amount (x),
// the fall clock (y, held under a reduced-motion request), the gust's
// breath (z), w spare. Zeros while the Print page's Rain switch is off.
uniform vec4 weather;
varying vec2 point;
vec4 filmDepths;
float actorMask;
// How much of this pixel is a shaft of light laid over the scenery.
float beamMask;

float meters(vec2 p){
  float d=texture2D(depths,p).r;
  #ifdef USE_REVERSED_DEPTH_BUFFER
  return nearZ*farZ/(farZ*d+nearZ*(1.-d));
  #else
  return nearZ*farZ/(farZ*(1.-d)+nearZ*d);
  #endif
}
float gray(vec3 c){return dot(c,vec3(.265,.61,.125));}
vec4 litAir(vec2 uv, float d) {
  vec4 v=texture2D(shafts,uv);
  float ratio=1./(1.+820.*(v.z-d)*(v.z-d));
  return vec4(v.rg,1.,v.a)*ratio;
}
vec3 scatterLight(vec3 color, vec2 uv, float z) {
  if(z>3200. || paint<.001)return color;
  vec3 ray=normalize((invProj*vec4(uv*2.-1.,0.,1.)).xyz);
  float incidence=max(0.,dot(ray,sunRay));
  float glow=pow(incidence,7.);
  vec2 w=shaftPx*.691;
  float d=z/(z+66.);
  vec4 s=litAir(uv+w,d)+litAir(uv-w,d)
    +litAir(uv+vec2(w.x,-w.y),d)+litAir(uv+vec2(-w.x,w.y),d);
  vec3 spans=s.xyw/max(1.05,s.z);
  float scatter=(.058+.28*glow+.062*pow(incidence,55.))*(1.-.76*smoothstep(110.,765.,z));
  vec3 tint=vec3(1.,.701,.364)*spans.x-vec3(.198,.103,.017)*spans.y;
  vec3 light=scatter*tint*(1.-.867*clamp(color,0.,1.));
  vec3 occluded=color*max(vec3(.63),1.-vec3(.52,.59,.472)*spans.z*(1.-actorMask*.79));
  vec3 glowMap=texture2D(reflected,uv).rgb;
  vec3 inkLight=glowMap*(.243+.84*night)*(.34+.89*color);
  // Keep strong areas of dark blue between pools of light, including
  // the near faces of towers. A few lit floors should carry the drawing.
  float above=smoothstep(94.,628.,z)*night*(1.-actorMask);
  vec3 plate=occluded*(1.-vec3(.26,.165,.057)*above);
  return plate+light*(1.-night)*(1.-actorMask)*smoothstep(1.6,6.,z)+
    inkLight*(1.-.64*actorMask)*(1.-clamp(color*.72,0.,1.));
}
float hash(vec2 p){
  vec3 q  = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973));
  q+=dot(q,q.yzx + 33.33);
  return fract((q.x+q.y)*q.z);
}
/* water */
/* gesture */
/* contact */
vec3 filmic(vec3 col){
  vec3 x = max(vec3(0.),col-.729);
  return min(col,vec3(.729))+x/(1.+x*3.44);
}
// Spider Noir (the menu's Print page): the picture in black and white, a
// 1930s print. The tone is taken on the whole finished picture — print on
// or off — and it is shaped only under the filmic knee, meeting it with
// one slope, so the highlights keep the roll-off they already had and the
// knee stays seamless. A soft toe, never a clip: the blacks fall away
// without banding against the 8-bit output.
float noirCurve(float x){
  const float K=.729;
  float t=clamp(x/K,0.,1.),u=1.-t;
  return x+K*t*u*u*(1.9*t-.55);
}
vec3 noirGrade(vec3 col){
  if(noir.x<=0.)return col;
  float y=clamp(gray(col),0.,16.);
  vec3 mono=noirCurve(y)*vec3(1.02,1.,.96);
  // After dark the indigo sits deeper than a print can hold: lift the
  // hour a little, so dusk keeps its greys instead of crushing to black.
  mono*=1.+.07*night;
  return mix(col,mono,noir.x);
}
// The film itself, laid over the toned picture: two sizes of grain, mixed
// into a rough triangle and weighted to the mid-tones, stepping at the
// projector's shutter on the seed the CPU sends; the flicker rides the
// same uniform; a ±half-step dither keeps the 8-bit output honest. The
// grain and the deeper corners ride the player's own Grain and Vignette
// switches (extra.y/z, the menu's Print page) — noir adds nothing the
// player has switched off. The bars cut the projector gate's frame.
vec3 noirFilm(vec3 c,vec2 uv,vec2 px){
  if(noir.x<=0.)return c;
  vec2 o=noir.z*vec2(37.,17.);
  float n=hash(px+o)+hash(floor(px/2.3)+o.yx+19.)-1.;
  float l=clamp(gray(c),0.,1.);
  float mids=1.-.6*abs(2.*l-1.);
  float g=n*.045*extra.y*mids;
  float vig=1.-.2*extra.z*smoothstep(.25,.707,length(uv-.5));
  vec3 f=c*vig*noir.w+g;
  f+=(hash(px+o+3.1)-.5)/255.;
  c=mix(c,f,noir.x);
  if(noir.y>.001){
    float d=min(uv.y,1.-uv.y);
    c*=mix(1.,smoothstep(noir.y-.003,noir.y+.003,d),noir.x);
  }
  return clamp(c,0.,1.);
}
// The suit grades (game/input/print.js): three modes that colour the
// finished picture before noir's tone is taken over it, so noir stays a
// pure black-and-white print whatever suit stands under it. Each is one
// slope-continuous read — smoothsteps on the channels' leads, one mix by
// the switch — never a clip: the additions fade before the filmic knee
// can catch them, and at zero each returns the picture untouched.
// Venom charge: Miles's mode. Every blue that leads its channels lifts
// toward the electric, out to where the knee catches it; the spider's
// reds run hotter over the suit; the street's shade cools a step.
vec3 venomGrade(vec3 col,float a){
  if(a<=0.)return col;
  float lead=smoothstep(.004,.1,col.b-max(col.r,col.g));
  float ember=smoothstep(.004,.1,col.r-max(col.g,col.b));
  vec3 charged=col*(vec3(.94,.985,1.09)+vec3(.07,.04,-.11)*ember)
    +vec3(-.028,.036,.115)*lead;
  charged.r+=.19*ember*(1.-smoothstep(.64,1.02,col.r));
  charged*=1.-.05*smoothstep(.3,.64,gray(col));
  return mix(col,charged,a);
}
// Spider-2099: the future's grade. The picture steps into Nueva York's
// deep blue — the reds and greens give a little, the blues deepen — and
// where the light lands it lands hot, a magenta edge over the highlights;
// the blacks fall a hair further, into the night's own ultramarine.
vec3 neonGrade(vec3 col,float a){
  if(a<=0.)return col;
  float l=gray(col);
  vec3 cooled=col*vec3(.9,.955,1.13);
  float hot=smoothstep(.42,.8,l);
  cooled+=vec3(.085,0.,-.012)*hot+vec3(0.,0.,.04)*(1.-smoothstep(.3,.72,l));
  return mix(col,cooled,a);
}
// Symbiote: the black suit's grade. The colour drains toward the suit's
// own darkness — contrast hardens and the mids fall — and only the
// spider's red keeps its voice, the rest greys; what light remains takes
// a cold rim. The fall is a multiply on a clamped curve: nothing bands,
// nothing clips.
vec3 symbioteGrade(vec3 col,float a){
  if(a<=0.)return col;
  float keep=smoothstep(.01,.14,col.r-max(col.g,col.b));
  vec3 dark=max(vec3(0.),(col-.46)*1.2+.42);
  dark=mix(vec3(gray(dark)),dark,.62+.38*keep);
  dark*=1.+.07*(1.-smoothstep(.55,1.,gray(dark)));
  return mix(col,dark,a);
}
vec3 suitGrade(vec3 col){
  col=venomGrade(col,suit.x);
  col=neonGrade(col,suit.y);
  return symbioteGrade(col,suit.z);
}
// The shower, drawn (the Print page's Rain switch, render/look.js on the
// weather uniform): the falling rain as the print would carry it — short
// dashes of the fall, each sheet at its own distance in front of the
// lens, the field keyed on the world so a pan does not drag the rain,
// every sheet kept behind whatever stands nearer than it (the scene's own
// depth is the mask). The strokes take their light from the lamps' veil —
// the shower shows where the shoplights and the signs do, a cool ink
// elsewhere — and the far city takes a faint sheet instead of strokes.
// Under a reduced-motion request the fall clock stands (weather.y, held
// by look.js): the strokes are there, none of them moves. Off, one
// compare, and the picture is the one this pass always drew.
// One dash of the fall, in its own cell: a stroke off the cell's middle
// at the cell's own offset, a head and a tail to it, and a sparse hash of
// cells drawn at all. The field's own scroll carries the fall — the
// pattern is keyed on the world, so the camera's pan does not drag it.
float dropSheet(vec2 f,float seed){
  vec2 id=floor(f),g=fract(f)-.5;
  float h=hash(id+seed);
  float x=g.x+h*.62-.31;
  float line=1.-smoothstep(.05,.13,abs(x));
  float y=fract(g.y+h);
  float dash=smoothstep(.02,.16,y)*(1.-smoothstep(.42,.66,y));
  return line*dash*step(.4,h);
}
vec3 rainfall(vec3 col,vec2 p,float z,vec3 veil){
  if(weather.x<=.001||z>=2600.)return col;
  vec3 view=normalize((invProj*vec4(p*2.-1.,0.,1.)).xyz);
  float t=weather.y;
  // The lamp light the strokes cross, as a weight: cool ink where the
  // night is bare, the lamp's own warmth where the veil is lit.
  float lamp=clamp(gray(veil)*1.6,0.,1.);
  vec3 ink=mix(vec3(.42,.52,.74),vec3(1.06,.94,.78),lamp);
  // Three sheets of the fall, near strokes big and few, far ones fine:
  // each at its own distance in front of the lens, each kept behind
  // whatever stands nearer than it (the scene's own depth is the mask),
  // all off the figure.
  float keep=smoothstep(1.1,2.6,z)*(1.-actorMask);
  for(int i=0;i<3;i++){
    float d=i==0?3.4:i==1?8.5:18.;
    if(z<=d)break;
    vec3 w=(world*vec4(view*d,1.)).xyz;
    float pace=i==0?14.5:i==1?11.:8.5;
    vec2 f=vec2(w.x*.83+w.z*.55,w.y)*vec2(i==0?2.2:i==1?3.6:5.2,2.1);
    f.y-=t*pace;
    f.x+=f.y*.18;
    float seed=i==0?0.:i==1?17.31:34.62;
    float s=dropSheet(f,seed)*(i==0?.5:i==1?.38:.26);
    col=mix(col,ink,keep*s*weather.x);
  }
  // The far sheet: past the strokes the shower is a falling haze that
  // cools the city behind it, gone by the sky's own depth.
  float far=weather.x*.045*smoothstep(60.,240.,z)*(1.-smoothstep(1500.,2500.,z));
  return mix(col,vec3(.30,.37,.55),far);
}
vec3 scan(vec2 p, float z) {
  vec2 px=stepSize;
  float wide=length(p-.5)*1.31;
  float outOf= smoothstep(max(9.,focus*2.3),min(280.,max(80.,focus*26.)),z);
  float tooNear = 1.-smoothstep(focus*.14,focus*.62,z);
  float d = min(1.,outOf+tooNear);
  // Nothing goes soft away from the focal plane. Its colour plates slip
  // out of register instead: red one way, blue the other, the drawing
  // doubled where it is nearest the lens.
  float slip=(.07+1.31*d+1.9*tooNear*tooNear+wide*wide*.53)*press.y;
  float gap=clamp(slip*paint,0.,4.4);
  vec2 offset=vec2(gap*min(1.3,1./(stepSize.y*930.)),.17*gap)*px;
  vec4 center=texture2D(film,p);
  // Zero is the runner, one is scenery. Light spills add only RGB so
  // their transparent margins cannot cut holes in a moving drawing.
  actorMask=clamp(1.-center.a,0.,1.);
  beamMask=clamp(center.a-1.,0.,1.);
  vec3 c=center.rgb;
  vec4 l=texture2D(film,p-offset), r=texture2D(film,p+offset);
  // A plate of the street never prints over the figure in front of it.
  float keep=step(.5,center.a);
  l.rgb=mix(l.rgb,c,max(beamMask,keep*(1.-step(.5,l.a))));
  r.rgb=mix(r.rgb,c,max(beamMask,keep*(1.-step(.5,r.a))));
  vec3 printed=mix(c,vec3(l.r,.64*c.g+.18*(l.g+r.g),r.b),.76);
  // However much light a shaft adds it stays its own colour, never
  // burnt out to white: the brightest plate is held and the others follow.
  if(beamMask>.001)printed*=1./max(1.,mix(1.,max(max(printed.r,printed.g),printed.b)*.88,beamMask));
  return printed;
}
// Drawn accents for the big moments, redrawn twelve times a second.
// Each is a few lines of ink around a point of the picture.
vec3 flourishes(vec3 col,vec2 p,float grain){
  float aspect=stepSize.y/stepSize.x;
  float open=1.-actorMask;
  if(burst.w>.001){
    // A catch: a jagged star thrown out from the anchor, hollow and thinning.
    vec2 d=(p-burst.xy)*vec2(aspect,1.);
    float r=length(d),a=atan(d.y,d.x)*(13./6.2832);
    float frame=floor(burst.z*4.);
    float ray=floor(a+frame*.37),tip=abs(fract(a+frame*.37)-.5)*2.;
    float jag=hash(vec2(ray,frame+3.));
    float reach=(.035+.085*sqrt(burst.z))*(.6+.55*burst.w);
    float star=reach*(.42+tip*(.5+.9*jag));
    float fade=(1.-burst.z)*(1.-burst.z)*min(1.,burst.w);
    float pen=.0026+.004*(1.-burst.z);
    float line=1.-smoothstep(pen,pen*1.8,abs(r-star));
    float red=1.-smoothstep(pen,pen*1.8,abs(r-star-.0052));
    float blue=1.-smoothstep(pen,pen*1.8,abs(r-star+.0052));
    float flecks=step(.58,jag)*(1.-smoothstep(.1,.22,1.-tip))*step(star*1.25,r)*step(r,star*(1.5+.6*jag));
    col=mix(col,vec3(1.25,.16,.42),.8*red*fade*open);
    col=mix(col,vec3(.1,.86,1.2),.8*blue*fade*open);
    col=mix(col,vec3(1.5,1.42,1.2),max(line,flecks)*fade*open);
  }
  if(dash.w>.001){
    // A rush: short strokes thrown out in threes and fours from the
    // point we are heading for, each bunch one colour of the press.
    // The middle of the view, where the next mark is read, stays clear.
    vec2 d=(p-dash.xy)*vec2(aspect,1.);
    float r=length(d),a=atan(d.y,d.x)*(72./6.2832);
    float frame=floor(time*12.);
    float ray=floor(a),across=abs(fract(a)-.5);
    float bunch=floor(ray*.25);
    float h=hash(vec2(ray,frame)),g=hash(vec2(ray+31.,frame));
    float c=hash(vec2(bunch+19.,frame));
    float from=.44+.32*hash(vec2(bunch+7.,frame))+.05*g;
    float along=(r-from)/(.06+.15*h);
    float body=smoothstep(0.,.3,along)*(1.-smoothstep(.5,1.,along));
    float width=(.0011+.003*g)*body;
    float line=step(.58,hash(vec2(bunch,frame)))*step(.22,h)*step(0.,along)*step(along,1.)*
      (1.-smoothstep(width,width+.0014,across*r*(6.2832/72.)));
    vec3 tint=c<.34?vec3(1.42,1.3,1.08):c<.6?vec3(.3,1.08,1.45):c<.84?vec3(1.45,.28,.6):vec3(.07,.04,.2);
    float clear=smoothstep(.2,.36,length((p-.5)*vec2(aspect,1.)));
    col=mix(col,tint,.82*line*min(1.,dash.w)*open*clear);
  }
  if(panel.w>.001){
    // A hard landing: wedges of light spring from the feet and a flat
    // ring runs out along the ground.
    vec2 d=(p-panel.xy)*vec2(aspect,1.);
    float r=length(d),a=atan(d.y,d.x)*(30./6.2832);
    float frame=floor(panel.z*3.);
    float ray=floor(a+frame*.41),across=abs(fract(a+frame*.41)-.5);
    float h=hash(vec2(ray,frame+11.));
    float fade=(1.-panel.z)*(1.-panel.z)*min(1.,panel.w);
    float inner=.06+.2*panel.z+.07*h;
    float body=smoothstep(inner,inner+.1,r)*(1.-smoothstep(inner+.1,inner+.2+.2*h,r));
    float wedge=step(.55,h)*smoothstep(0.,.08,body)*(1.-smoothstep(.0,.0045*body+.0005,across*r*(6.2832/30.)))*
      step(inner,r)*step(-.02,d.y+.3*abs(d.x));
    float ring=length(d*vec2(1.,2.9));
    float wave=.07+.45*panel.z;
    float shock=(1.-smoothstep(.004,.011,abs(ring-wave)))*step(.35,hash(vec2(floor(a*.5),frame)));
    float plain=step(panel.z,.34)*min(1.,panel.w);
    col=mix(col,mix(vec3(.16,.07,.38),vec3(1.3,.5,.36),smoothstep(.2,.5,gray(col))),.26*plain*open);
    col=mix(col,vec3(1.5,1.36,1.02),max(wedge*.9,shock)*fade*open);
  }
  return col;
}
/* actor */
void main(){
  vec2 p=point;
  float z=meters(p);
  vec3 col=scan(p,z);
  if(loadOnWall>.001)col=palmShadows(col,p,z);
  if(rainy && z<36. && paint>.001)col=wetPaper(col,p,z);
  vec3 veil=texture2D(aura1,p).rgb*.13+texture2D(aura2,p).rgb*.24+
     texture2D(aura3,p).rgb*.32+texture2D(aura4,p).rgb*.35;
  float y=gray(col);
  vec2 px=stepSize;
  vec2 coord=gl_FragCoord.xy;
  float grain=hash(coord);
  if(paint>.001)col=rush(col,p,z,grain);
  // Edge registration. Keep line weight on the foreground of a depth step.
  // One pen for every screen: its width is a share of the picture's
  // height, never less than a pixel.
  float nib=clamp(stepSize.x>stepSize.y?.00091/stepSize.x:.00091/stepSize.y,.95,2.2);
  vec2 ix=px*vec2(1.04,1.15)*nib;
  vec2 ex=vec2(ix.x,0.),ey=vec2(0.,ix.y);
  vec4 Z=vec4(meters(p-ex),meters(p+ex),meters(p-ey),meters(p+ey));
  filmDepths=Z;
  float edges=max(max(Z.x,Z.y),max(Z.z,Z.w))/max(.05,z)-1.;
  // A flat wall is a straight line in reciprocal depth, so the second
  // difference is zero across it and jumps where two faces meet.
  // The corner that points at us catches light. The one that turns
  // away, and every outline, takes ink.
  vec4 R=1./max(Z,vec4(.05));
  float fold=(R.x+R.y+R.z+R.w-4./max(.05,z))*z/(stepSize.y*1.1*nib);
  float behind=step(min(min(Z.x,Z.y),min(Z.z,Z.w)),z*.985);
  float reach=1.-smoothstep(26.,92.,z);
  // The contour is heaviest on the side away from the sun.
  vec2 away=-sunRay.xy*inversesqrt(dot(sunRay.xy,sunRay.xy)+.0001);
  vec4 step4=smoothstep(vec4(.07),vec4(.3),Z/max(.05,z)-1.);
  float lee=dot(step4,.4+.6*max(vec4(0.),vec4(-away.x,away.x,-away.y,away.y)));
  float outline=min(1.,lee)*(1.-smoothstep(38.,120.,z));
  float crease=smoothstep(.34,.8,fold)*(1.-behind)*reach*step(edges,.07);
  float arris=smoothstep(.3,.75,-fold)*(1.-behind)*reach*step(edges,.07);
  float figure=actorMask*(1.-smoothstep(2.,26.,z));
  crease=mix(crease,smoothstep(1.3,3.2,fold)*(1.-behind),figure);
  arris*=1.-figure;
  if(figure>.01){
    // The runner is drawn with a finer rule than the street. A step of
    // a few centimetres is a line, so an arm reads against the body, a
    // hand against the leg and the jaw against the collar.
    float grainSize=z*2.*invProj[1].y*stepSize.y*nib;
    float least=max(.032,5.*grainSize);
    vec4 gap=smoothstep(vec4(least),vec4(least*2.4),Z-z);
    float limb=dot(gap,.45+.55*max(vec4(0.),vec4(-away.x,away.x,-away.y,away.y)));
    outline=max(outline,min(1.,limb)*figure);
  }
  // Press harder in shade and lift the pen in full light.
  float pen=mix(1.,.34,smoothstep(.3,.72,y))*(.82+.18*grain);
  float inking=press.x*clamp(outline*(.5+.5*reach)+.7*crease,0.,1.)*mix(pen,1.22,.7*figure);
  float glint=press.x*arris*smoothstep(.16,.5,y)*(1.-night)*(1.-actorMask);
  vec2 q=coord*clamp(1100.*px.y,.68,1.4);
  mat2 tilt=mat2(.765,.644,-.644,.765);
  vec2 page=tilt*q;
  float screen=length(fract(page*.199)-.5);
  float dots=(1.-smoothstep(.192,.34,screen))-.205;
  float mid=.15+.85*smoothstep(.025,.27,y);
  vec3 ink = mix(vec3(.022,.021,.078),col*.36,.43);
  vec3 work=scatterLight(mix(col,ink,inking*.74)+glint*col*vec3(.62,.34,.2),p,z);
  // The grain and the vignette are the player's switches too (extra.y/z,
  // the menu's Print page): zero, the picture is clean of them.
  work+=vec3(.95,.81,1.)*(grain-.5)*((.016+.010*mid)*extra.y);
  vec2 vignette=p*(1.-p)*4.;
  float corner=1.-pow(max(.0,vignette.x*vignette.y),.36);
  work*=1.-.19*corner*extra.z;
  work+=vec3(.014,.003,.021)*corner;
  // The halo of a lamp is printed through a screen: solid at the lamp,
  // breaking into dots as it fades.
  float halo=gray(veil);
  float raster=mix(1.,.5+1.3*smoothstep(-.12,.2,dots+.4*halo),press.w*smoothstep(.02,.1,halo)*(1.-smoothstep(.2,.6,halo))*step(z,3000.));
  veil=mix(vec3(halo),veil,1.+.5*press.w)*raster;
  work+=veil*(.39+.12*night)*(1.-.36*clamp(work,0.,1.));
  work=(work-.42)*vec3(1.047,1.049,1.06)+vec3(.429,.431,.429);
  work=mix(vec3(gray(work)),work,1.011);
  // Cool the shadow side as the warm window lights stretch into strokes.
  // Leave the paper whites, sky and figure out of this pass.
  float press=(.21+.79*inkLoad)*(1.-actorMask)*smoothstep(2.,12.,z)*(1.-smoothstep(150.,720.,z));
  float shadow=1.-smoothstep(.28,.67,gray(work));
  work=mix(work,work*vec3(1.12,1.12,1.12)-vec3(.068,.058,.042)*shadow,press);

  // Preserve the hue of every practical and the cool cast of shadow.
  float tint=gray(work);
  float clip=1.-smoothstep(.43,.88,tint);
  float element=(1.-.68*actorMask)*(1.-smoothstep(580.,2710.,z));
  float band=.585*element*(1.-.14*night);
  work=mix(vec3(tint),work,1.+.097*band);
  work+=band*(work-vec3(.412,.407,.325))*vec3(.13,.12,.127)*(.63+.37*clip);

  // The figure's own ink at speed and after dark is the player's switch
  // too (extra.w, the menu's Print page).
  float hold=inkLoad*extra.w*smoothstep(.055,.81,night);
  if(hold>.01){
    float light=gray(work);
    // Cyan reflections and pools of ultramarine between them.
    float dusk=.842*hold*(1.-actorMask)*(1.-smoothstep(285.,710.,z));
    float lamp=smoothstep(.253,.781,light);
    float opal=smoothstep(.025,.19,work.b-work.r);
    vec3 stroke=vec3(.018,.064,.117)*opal*(.38+.62*smoothstep(.34,.72,work.b));
    vec3 indigo=work*vec3(.689,.765,.864)+vec3(-.013,-.004,-.012);
    vec3 cyan=vec3(.027,.213,.303)*opal*(1.-.52*smoothstep(.65,1.05,light));
    indigo+=stroke*(.34+.88*lamp);
    vec3 back=mix(indigo,work+cyan,lamp);
    work=mix(work,back,dusk);
    float edge=smoothstep(.101,.412,work.b-work.r)*smoothstep(.463,.866,work.b);
    work+=vec3(-.095,.106,.072)*dusk*edge;
    // Preserve the warm collar but darken the planes behind it.
    float figure=actorMask*hold*.986;
    float orange=smoothstep(.02,.33,work.r-work.g);
    float pen=1.-smoothstep(.16,.6,light);
    work*=1.-figure*pen*(1.-orange*.69)*vec3(.26,.3,.32);
    work+=figure*orange*vec3(.064,.012,.0);
  }
  work=edgeActor(work,p,z);
  work=impressionInk(work,p,q,dots,grain);
  if(extra.x>.001)work=flourishes(work,p,grain);
  col=mix(col,work,paint);
  // The shower prints over the finished picture and under the grades:
  // the suits colour what it drew and noir tones the whole, so the rain
  // keeps the print's own order.
  col=rainfall(col,p,z,veil);
  // The suit grade colours the finished picture first; noir's tone is
  // taken over whatever it shaped, so noir stays a pure print. Nothing of
  // either stands when the switches are off: a compare each, then the
  // pass as it always was.
  col=filmic(noirGrade(suitGrade(max(col,vec3(0.)))));
  col=noirFilm(col,p,gl_FragCoord.xy);
  gl_FragColor=vec4(col,1.);
}
