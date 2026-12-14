export const sat = `
vec3 dressedStone(Bay g, vec3 wall, vec3 stone, vec3 metal, float sunward,
                  float grain, float range, vec3 incident) {
  vec2 q=g.q, h=g.halfSize, pix=g.pixel;
  float foot=q.y+h.y;
  float head=q.y-h.y;
  float edge=abs(q.x)-h.x;
  float pier=vCourse.x*.5-abs(q.x);
  float belt=min(foot+vCourse.z,vCourse.y-vCourse.z-foot);
  float motif=vSash.w;
  float headWidth=faceAA(.136-edge,pix.x);
  float span=faceAA(.036-edge,pix.x);
  float local=1.-smoothstep(92.,201.,range);

  if(g.kind==6 || g.kind==7) {
    // Cast shadow beneath a folded aluminium lip. On the glass boxes
    // the enamelled slab edge holds a second, darker strip of sky.
    bool tower=g.kind==7;
    if(tower) {
      wall=wall*vec3(.47,.53,.61)+vec3(.034,.049,.091)*(1.-night*.54);
      wall+=vec3(.018,.012,.039)*step(.5,fract(motif*.13+g.cell.x*.217));
      wall*=1.-.41*stroke(pier,.085,pix.x);
    } else {
      wall*=.87+.17*faceAA(-foot-.29,pix.y);
      wall*=1.-.29*stroke(pier,.046,pix.x);
    }
    if(local>0.) {
      float joint=stroke(belt,tower?.068:.035,pix.y);
      float crest=stroke(foot+.048,.096,pix.y);
      float seam=max(stroke(foot+.12,.049,pix.y),stroke(head-.045,.09,pix.y));
      float rim=stroke(pier-.025,.029,pix.x);
      wall=mix(wall,metal*(.89+.28*sunward),local*max(crest,.65*joint));
      wall*=1.-local*(.33*seam+.18*joint);
      wall+=local*(rim+.55*stroke(foot+.013,.026,pix.y))*stone*.33;
    }
    return wall;
  }

  if(g.kind==3) {
    // Relief in three planes. Pilasters stand proud of oxidised panels.
    // Buildings with close-set lights use tall flutes, the broader panels
    // hold brass sunbursts or a small diamond in chased copper.
    float pilaster=faceAA(.138-pier,pix.x);
    float dado=faceAA(.04-edge,pix.x);
    wall*=.77+.24*faceAA(edge-.045,pix.x)+.15*pilaster;
    float repeated=vDye.a==2.?.68:vDye.a==3.?.49:.84;
    vec3 alloy=metal*(.689+.235*grain)+stone*.056;
    wall=mix(wall,alloy,dado*repeated);
    wall*=1.-.33*stroke(edge-.078,.125,pix.x);
    if(local>0.) {
      float flute=stroke(pier-.19,.054,pix.x)+stroke(pier-.266,.031,pix.x);
      float fluteLight=stroke(pier-.148,.041,pix.x)+stroke(pier-.234,.026,pix.x);
      wall*=1.-.29*flute*local;
      wall+=stone*local*(.17*fluteLight+.24*stroke(edge-.115,.043,pix.x));
      float depth=foot<0.?-foot:vCourse.y-foot;
      float unit=vCourse.y-2.*h.y;
      float tier=g.cell.y+step(.0,foot);
      float u=abs(q.x)/h.x;
      float t=depth/unit;
      vec3 brass=stone*vec3(1.08,.87,.56)+vec3(.09,.049,.021)*sunward;
      float cove=stroke(t-.5,.81,pix.y/unit)*faceAA(-edge-.112,pix.x);
      wall*=1.-cove*local*(.23-.14*t);
      wall+=brass*local*stroke(t-.127,.023,pix.y/unit)*.24*dado;
      float rib=stroke(mod(abs(q.x)+.092,.184)-.092,.032,pix.x);
      float margin=stroke(edge+.082,.044,pix.x);
      float gold=margin;
      float tiny=max(pix.x,pix.y);
      bool ornament=mod(tier-2.,max(3.,vOrder.y))==0. || tier==vBays.y-2.;
      if(ornament && vDye.a==1.) {
        float fan=stroke(depth-(.20+.43*u)*unit,.069,tiny);
        float ridge=stroke(depth-(.33+.44*u)*unit,.043,tiny);
        float reeding=rib*faceAA(t-.23-.44*u,pix.y/unit)*.46;
        gold=max(gold,max(fan,max(ridge,reeding)));
      } else if(ornament && vDye.a==3.) {
        float jewel=abs(q.x)+.83*abs(depth-.5*unit);
        float facet=faceAA(.124-jewel,tiny);
        float bezel=stroke(jewel-.267,.042,tiny);
        float stem=stroke(q.x,.065,pix.x)*faceAA(jewel-.289,tiny);
        gold=max(gold,max(stem,max(facet,bezel)));
      } else if(vDye.a==2.) {
        float line=stroke(abs(q.x)-.226,.061,pix.x);
        gold=max(gold,line*stroke(t-.5,.761,pix.y/unit)*.61);
      } else {
        gold=max(gold,rib*(ornament?.54:.22));
        wall*=1.-rib*dado*local*.16;
      }
      wall=mix(wall,brass,gold*dado*local*(.31+.49*step(.35,fract(.77*motif))));
      wall+=brass*stroke(edge-.035,.029,pix.x)*local*.61;
    }
    return wall;
  }

  // A thin fieldstone course supporting each run of hotel rooms. Mill
  // piers are deeper and carry a shadow down their unlit edge.
  if(g.kind==2) {
    float strip=faceAA(.275-pier,pix.x);
    wall*=.94+.097*strip;
    wall*=1.-local*stroke(pier-.274,.081,pix.x)*(.19+.11*sign(q.x)*incident.x);
  } else if(g.kind==5 || g.kind==4) {
    float transit=g.kind==5?3.:5.;
    float crossBand=step(mod(g.cell.y,transit),.5);
    float height=foot+vCourse.z;
    float slab=stroke(height-.127,.177,pix.y);
    if(g.kind==4) slab*=step(.32,fract(motif*.19));
    wall=mix(wall,stone*.9,slab*(.34+.41*crossBand));
    wall*=1.-.14*stroke(height-.036,.044,pix.y)*local;
    if(g.kind==5 && motif>101.) {
      float narrow=faceAA(.123-pier,pix.x);
      wall=mix(wall,stone*.93,narrow*.67);
      wall*=1.-.23*stroke(pier-.14,.071,pix.x);
    }
  }

  // Bed and hood. The short dark line below a lintel or sill is also
  // visible from underneath, where a real projecting piece hides its top.
  float bed=g.kind==2?.13:.16;
  float sill=stroke(foot+bed*.5,bed,pix.y)*headWidth;
  float header=stroke(head-.096,.192,pix.y)*headWidth;
  vec3 cut=stone*(.92+.16*grain);
  if(g.arc>0.) {
    // Wedge stones have individual joints. The last joint vanishes into
    // the horizontal coursing below the spring of the arch.
    float spring=head+g.arc;
    float radial=max(pix.x,pix.y);
    float width=g.kind==8?.218:.159;
    float down=g.kind==8?foot+.06:head+.38;
    header=stroke(g.distanceToEdge-width*.5,width,radial)*faceAA(down,radial);
    if(header>0. && local>0.) {
      float phi=atan(q.x,max(.001,spring));
      float cell=(g.kind==8?4.138:5.411)*phi;
      float joint=abs(fract(cell+.5)-.5);
      float seams=stroke(joint-.5,.059,radial*(g.kind==8?3.2:2.5));
      float block=stroke(mod(foot+.19,.38)-.19,.024,pix.y);
      float incised=mix(block,seams,step(0.,spring));
      cut*=1.+local*(.09*(fract(floor(cell+.5)*.373)-.5)-.41*incised);
      cut+=stone*stroke(g.distanceToEdge-.17,.031,radial)*local*.23;
    }
  } else {
    if(g.kind==2) cut=mix(cut,metal,.41);
    if(g.kind==4) header*=.41;
    if(g.kind==1 && motif<130.) header*=.66;
  }
  float shadow=stroke(foot+bed+.059,.127,pix.y)*headWidth;
  wall*=1.-(.25+.16*sunward)*shadow;
  wall=mix(wall,cut,.83*header);
  wall=mix(wall,stone*(.89+.21*grain),sill);
  if(local>0.) {
    float lip=headWidth*stroke(foot+.015,.037,pix.y);
    float line=headWidth*stroke(foot+bed-.021,.031,pix.y);
    wall+=stone*lip*local*(.16+.26*sunward);
    wall*=1.-line*local*.29;
    if(g.kind==1 || g.kind==5 || g.kind==8) {
      float keystone=faceAA(.098+.24*head-abs(q.x),pix.x)*stroke(head-.132,.268,pix.y);
      float top=stroke(head-.231,.055,pix.y)*faceAA(.195-edge,pix.x);
      if(g.arc>0.) top=0.;
      wall=mix(wall,stone*1.059,local*(.7*keystone+.43*top));
      wall*=1.-stroke(head-.151,.027,pix.y)*headWidth*local*.16*step(g.arc,.001);
    }
    if(g.kind==2) {
      float rivet=length(vec2(edge-.031,head-.092));
      wall*=1.-.49*faceAA(.038-rivet,max(pix.x,pix.y))*local;
    }
    // Stripes of salts leached through old masonry below each drip edge.
    float plume=abs(edge-.074+.046*grain);
    float water=1.-smoothstep(.018,.156,plume);
    water*=clamp(-foot-bed,0.,.45)*(.85-grain);
    wall*=1.-.53*water*paint*local;
    wall+=vec3(.019,.018,.045)*span*max(.0,-foot)*local*paint;
  }
  return wall;
}
`;
export const aat = `
// A second, larger order of construction. The distance parts of the
// painted pier and belt stay visible beyond the projecting masonry.
vec3 cladding(Bay g, vec3 brick, vec3 cut, vec3 rail, vec3 colour, float wash) {
  float x=abs(g.q.x);
  float side=x-g.halfSize.x;
  float channel=faceAA(.114-side,g.pixel.x);
  float stage=floor(g.cell.y/max(2.,vOrder.y));
  float group=floor(g.cell.x/max(2.,vOrder.x));
  float cadence=fract(vSash.w*.433);
  float dye=fract(group*.381+stage*.722+cadence);
  float attic=step(vBays.y-1.,g.cell.y);
  float end=step(min(g.cell.x,vBays.x-g.cell.x-1.),.01);
  float block=step(.54,fract(cadence+group*.469));
  float storey=step(.49,fract(stage*.551+cadence));
  float corner=step(min(g.cell.x,vBays.x-g.cell.x-1.),1.51);
  float painted=vDye.a==.0 ? storey : vDye.a==1. ? block : vDye.a==2. ? corner : block*storey;
  if(g.kind==6 || g.kind==7) {
    float panel=g.kind==6?.53:.34;
    return mix(brick,colour,panel*painted)*mix(.82,1.096,dye);
  }
  if(g.kind==3) {
    // The double-width terminal piers of the taller limestone towers.
    brick=mix(brick,cut,.32*end);
    brick=mix(brick,colour,.43*painted);
    return brick*(.81+.19*end+.118*dye);
  }
  vec3 wall=mix(brick,colour,.405*painted)*(.82+.215*dye);
  if(g.kind==1) {
    float cove=faceAA(.096-side,g.pixel.x);
    float wing=faceAA(.36-side,g.pixel.x);
    wall*=.97+.05*wing-.09*cove;
    if(cadence>.43) wall=mix(wall,cut,.29*attic);
    if(g.cell.y==.0) wall=mix(wall,cut,.21);
  } else if(g.kind==2) {
    // The brick on the old infill panels has been replaced at different
    // times. A little exposed masonry peeps through the pale limewash.
    float panel=faceAA(.228-side,g.pixel.x);
    float pigment=smoothstep(.53,.631,dye-.43*wash);
    wall=mix(wall,cut*.81,pigment*panel*.36);
    wall*=1.-panel*(.15+.08*(1.-attic));
  } else if(g.kind==8) {
    // A single round-headed recess unites the windows of several floors.
    // Terracotta on the spandrels, pale window seats in the loggia.
    float plane=faceAA(.19-side,g.pixel.x);
    if(g.arc>0. && g.q.y>.0) {
      plane=faceAA(.198-g.distanceToEdge,max(g.pixel.x,g.pixel.y));
    }
    float joint=stroke(side-.214,.064,g.pixel.x);
    wall*=1.-.28*plane;
    wall=mix(wall,rail,(.265+.25*storey)*channel);
    wall+=cut*.082*joint;
    if(attic>.5 || g.cell.y<.5) wall=mix(wall,cut,.345*(1.-plane));
  } else if(g.kind==5) {
    // Two or three intervening floors to each stone sill band.
    wall=mix(wall,cut,(.076+.36*end+.31*attic)*(1.-.66*channel));
    wall*=1.-(.13+.25*block)*channel;
  } else {
    // Clinker and pale ceramic inserts on the later apartment blocks.
    float ribbon=faceAA(.31-side,g.pixel.x);
    if(cadence<.58) wall=mix(wall,cut,.47*block);
    else wall=mix(wall,rail,.72*block*ribbon);
    wall*=1.-.121*channel;
  }
  return wall;
}

// The blind stair or goods lift keeps the same floor levels as the rooms
// to either side. A vertical strip of wire glass or a stamped grille.
vec3 serviceBay(Bay g, vec3 wall, vec3 cut, vec3 rail, bool plant, float grain) {
  vec2 pix=g.pixel;
  vec2 point=abs(g.q);
  bool goods=g.kind==2 || plant || g.kind==7 || g.kind==6;
  float width=goods?g.halfSize.x:.231*vCourse.x;
  float height=goods?g.halfSize.y*.72:g.halfSize.y*.777;
  float x=point.x-width, y=point.y-height;
  float edge=faceAA(.14-x,pix.x);
  float hood=stroke(y-.079,.151,pix.y)*edge;
  if(plant) wall=mix(wall,rail,.69);
  else wall=mix(wall,rail,.34*faceAA(.31-x,pix.x));
  wall*=1.-.278*stroke(x-.167,.064,pix.x);
  float cover=faceAA(-x,pix.x)*faceAA(-y,pix.y);
  vec3 shade=rail*.56;
  if(goods) {
    float louvre=fract((g.q.y+height)*7.57);
    float blade=stroke(louvre-.77,.272,pix.y*7.57);
    shade=mix(rail*.45,cut*.48,blade);
    shade*=1.-.42*stroke(g.q.x,.065,pix.x);
    if(!plant && g.kind==2 && mod(g.cell.y,3.)>.5) {
      // Bricked-up portals with the old steel sill still in place.
      shade=mix(wall,cut,.189);
      shade*=.82+.18*smoothstep(.0,.2,min(-x,-y));
    }
  } else {
    // Fluted glass next to the stair. The landing cuts across the two
    // lights at different heights. A hidden strip lamp warms one side.
    float lamp=smoothstep(.39,.81,fract(g.cell.y*.383+vSash.w*.173));
    float rise=g.q.y/height;
    float edgeX=abs(point.x-.369*width)-.208*width;
    float slot=faceAA(-edgeX,pix.x)*faceAA(-y-.119,pix.y);
    float landing=rise+.478*sign(g.q.x);
    float shadow=smoothstep(-.22,.19,landing);
    float heat=lamp*(.44+.35*night)*(.68+.31*shadow+.29*grain);
    vec3 smoked=mix(vec3(.093,.149,.25),vec3(.97,.603,.36),heat);
    smoked+=vec3(.059,.081,.139)*(.65+rise)+cut*.121;
    float reed=stroke(mod(point.x,.049)-.0245,.017,pix.x);
    smoked*=.64+.23*shadow+.13*reed+.41*grain;
    float crosspiece=stroke(g.q.y-.28*height,.048,pix.y);
    shade=rail*(.65+.29*grain)+.052*wall;
    shade=mix(shade,smoked,slot*(1.-crosspiece));
    shade*=1.-.31*stroke(edgeX-.027,.042,pix.x);
    shade+=cut*(.21*stroke(y+.094,.036,pix.y)+.153*stroke(edgeX-.054,.027,pix.x));
  }
  shade*=.71+.29*smoothstep(.0,.154,min(-x,-y));
  wall=mix(wall,shade,cover);
  return mix(wall,cut*.83,hood*.9);
}

vec3 masonryOrder(Bay g, vec3 wall, vec3 material, vec3 cut, vec3 rail,
                  float sunward, float range, vec3 incident) {
  vec2 pix=g.pixel;
  bool modern=g.kind==7||g.kind==6;
  float detail=1.-smoothstep(79.,183.,range);
  float column=g.cell.x+step(.0,g.q.x);
  float side=vCourse.x*.5-abs(g.q.x);
  float tier=g.cell.y+step(.0,g.q.y);
  float offset=g.q.y-sign(g.q.y)*vCourse.y*.5;
  bool ends=column==0. || column==vBays.x;
  bool upright=vOrder.x>0. && (ends || mod(column,max(1.,vOrder.x))==0.);
  bool last=tier==vBays.y-1. || tier==1.;
  bool crossing=vOrder.y>0. && tier>.0 && tier<vBays.y &&
    (mod(tier,max(1.,vOrder.y))==0. || (vBays.y>=5. && last));
  vec3 recess=vTint*vec3(.29,.25,.46)+vec3(.017,.018,.062);
  recess*=1.-.44*night;
  float rayLength=sunward/max(.31,incident.z);
  float overhang=min(.39,(vCourse.x-2.*g.halfSize.x)*.285);
  if(upright) {
    float width=modern?max(.056,overhang):overhang;
    float rim=side-width;
    float face=stroke(side,width*2.,pix.x);
    float bevel=stroke(rim+.041,.084,pix.x);
    float flank=step(.0,incident.x*g.q.x);
    float contact=.44*(1.-smoothstep(.005,.16+pix.x,rim));
    float shadow=faceAA(.33*rayLength*abs(incident.x)-rim,pix.x)*flank*sunward;
    wall=mix(wall,min(wall,recess),max(contact,.78*shadow));
    float heft=g.kind==8?.57:g.kind==2?.19:.36;
    vec3 pier=modern?rail:mix(material,cut,heft);
    float sideLight=sign(-g.q.x)*incident.x*sunward;
    pier+=cut*bevel*(.07+.56*sideLight);
    if(detail>0. && !modern) {
      float groove=stroke(rim+.102,.037,pix.x);
      float block=stroke(mod(vPoint.y,.676)-.336,.031,pix.y);
      pier*=1.-detail*(.22*groove+.173*block);
    }
    wall=mix(wall,pier,face);
  }
  if(crossing) {
    float cap=modern?.101:(last?.209:.164);
    float band=stroke(offset,cap*2.,pix.y);
    float underneath=-offset-cap;
    float shade=faceAA(.247*rayLength*incident.y+.067-underneath,pix.y);
    float feather=1.-smoothstep(.0,.26+pix.y,underneath);
    float contact=max(shade*.76,feather*.32)*faceAA(underneath,pix.y);
    wall=mix(wall,min(wall,recess),contact);
    vec3 ledge=modern?rail:mix(material,cut,last?.81:.54);
    float reveal=stroke(offset+.019,.052,pix.y);
    float gloss=stroke(offset-cap+.032,.056,pix.y);
    ledge*=1.-.39*reveal-.12*step(offset,.0);
    ledge+=cut*(.21+.24*sunward)*gloss;
    if(last && !modern && detail>0.) {
      float tooth=stroke(mod(g.q.x,.238)-.119,.109,pix.x);
      ledge*=1.-.27*tooth*detail*stroke(offset+.107,.123,pix.y);
    }
    wall=mix(wall,ledge,band);
  }
  return wall;
}
`;
export const iat = `
vec3 sashes(Bay g, vec3 glass, vec2 q, vec2 uv, float edge, vec3 cut, vec3 rail,
            vec3 sampleKey, float lamp, float sunward) {
  vec2 pix=g.pixel, radius=g.halfSize;
  vec2 border=abs(q)-radius;
  float ink=mix(pix.y,pix.x,step(border.y,border.x));
  if(g.arc>0. && q.y>radius.y-g.arc) ink=max(pix.x,pix.y);
  float frame=g.kind==7?.027:g.kind==2?.056:.082;
  float edgeBand=faceAA(edge+frame,ink);
  float bead=stroke(edge+frame,.026,ink);
  float outer=stroke(edge+.018,.032,ink);
  vec3 hardware=rail*.86;
  float bars=.0;
  float glint=.0;
  float trim=vSash.w;
  float detail=1.-smoothstep(.068,.193,max(pix.x,pix.y));
  float cover=fract(sampleKey.x*8.43+sampleKey.y*12.37);

  if(g.kind==2) {
    // Steel casements. An occasional replacement pane has a different
    // thickness or a greenish tint. The centre rail opens as a unit.
    vec2 panes=max(vec2(3.,2.),round(radius*vec2(2.86,2.59)));
    vec2 spacing=2.*radius/panes;
    vec2 offset=(fract(uv*panes+.5)-.5)*spacing;
    float patched=fract(dot(floor(uv*panes),vec2(.38,.687))+sampleKey.z);
    vec3 opal=mix(vec3(.084,.143,.213),vec3(.159,.224,.312),sampleKey.x);
    float resin=step(.916,patched);
    glass=mix(glass,opal+.146*cut+.28*lamp,resin*.72);
    glass*=.936+.118*fract(patched*4.6);
    float railWidth=.029+.026*step(abs(q.y),.62);
    bars=max(stroke(offset.x,.039,pix.x),stroke(offset.y,railWidth,pix.y));
    glint=max(stroke(offset.x-.014,.014,pix.x),stroke(offset.y-.018,.013,pix.y));
    hardware*=.68;
  } else if(g.kind==1 || g.kind==4) {
    // Double-hung sashes. Small lights above an unbroken lower pane on
    // one run of houses, a sliding pair with an off-centre meeting stile
    // on the later blocks.
    if(g.kind==1) {
      float raised=sampleKey.y>.866 ? min(.31,.21*radius.y) : 0.;
      float meeting=q.y+.027-raised;
      bars=stroke(meeting,.074,pix.y);
      glint=stroke(meeting-.024,.022,pix.y);
      if(raised>0.) {
        float lower=q.y+radius.y-raised;
        glass*=.38+.62*faceAA(lower,pix.y);
        bars=max(bars,stroke(lower,.084,pix.y));
      }
      if(trim<88.) {
        float fan=faceAA(meeting,pix.y);
        float mullion=stroke(abs(q.x)-radius.x/3.,.031,pix.x);
        bars=max(bars,fan*max(mullion,stroke(q.y-radius.y*.48,.035,pix.y)));
      } else if(trim<152.) {
        bars=max(bars,stroke(q.x,.043,pix.x));
      }
    } else {
      float grille=q.x+(trim<110.?0.:.226)*radius.x;
      bars=stroke(grille,.069,pix.x);
      glint=stroke(grille-.023,.015,pix.x);
      float transom=stroke(q.y-radius.y*.41,.049,pix.y);
      bars=max(bars,transom*faceAA(grille,pix.x));
    }
    if(trim>195.) hardware=mix(hardware,cut,.49);
  } else if(g.kind==6) {
    // Usually three panes to one office module.
    float post=abs(q.x)-radius.x*(trim<92.?.0:.3333333);
    float bar=q.y-radius.y*.57;
    bars=max(stroke(post,.059,pix.x),stroke(bar,.043,pix.y));
    glint=max(stroke(post-.023,.017,pix.x),stroke(bar-.016,.018,pix.y));
  } else if(g.kind==8 && g.arc>0.) {
    float spring=q.y-radius.y+radius.x;
    float diagonal=abs(q.x)-spring;
    float spokes=stroke(diagonal*.7071,.041,.71*(pix.x+pix.y))*faceAA(spring,pix.y);
    bars=max(spokes,max(stroke(spring,.083,pix.y),stroke(q.x,.066,pix.x)));
    if(trim>98.) {
      float ring=length(vec2(q.x,spring))-.39*radius.x;
      bars=max(bars,stroke(ring,.044,ink)*faceAA(spring,pix.y));
    }
    glint=stroke(spring-.023,.023,pix.y);
  } else if(g.kind!=7) {
    float post=g.kind==5?q.x:abs(q.x)-radius.x*.421;
    float transom=q.y-radius.y*(g.kind==5?.49:.63);
    bars=max(stroke(post,.052,pix.x),stroke(transom,.061,pix.y));
    glint=stroke(transom-.024,.018,pix.y);
  }

  if((g.kind==4 || g.kind==5 || g.kind==6 || g.kind==7) && cover>.68) {
    float drop=(cover-.684)*2.63;
    float selvedge=q.y-radius.y+drop*(2.*radius.y)+.014*q.x;
    float shade=faceAA(selvedge,pix.y);
    vec3 cloth=mix(cut,rail,.39)*(.64+.43*sampleKey.y);
    cloth+=lamp*vec3(.36,.19,.08);
    float hinge=stroke(mod(selvedge,.061)-.031,.019,pix.y);
    cloth*=1.-.22*hinge*detail;
    glass=mix(glass,cloth,shade*.77);
    glass*=1.-.46*stroke(selvedge-.006,.027,pix.y);
  }
  float edgeShade=1.-smoothstep(.0,.104,-edge-frame);
  glass*=1.-.24*edgeShade;
  vec3 accent=cut*(.12+.23*sunward);
  vec3 framed=mix(glass,hardware,max(edgeBand,bars));
  framed*=1.-.29*bead;
  framed+=accent*(outer+glint)*(.56+.44*detail);
  return framed;
}
`;
export const rat = `
// Rooms on a landing take their light from three related draws. First
// the shift on the whole floor, then the household, then the window.
vec3 tickets(vec2 address, uint building) {
  uint h=(building<<16u)+(uint(address.y)<<8u)+uint(address.x)+1297u;
  h^=h>>16u; h*=0x7feb352du;
  h^=h>>15u; h*=0x846ca68bu;
  h^=h>>16u;
  return vec3(h&255u,(h>>8u)&255u,(h>>16u)&255u)/256.;
}

vec3 streetLight(Bay g, vec3 p, vec3 N, vec3 ray, float sunward, float local, float grain) {
  float west=max(0.,dot(ray,sun));
  float flare=west*west; flare*=flare; flare*=flare;
  float haze=smoothstep(-.24,.67,ray.y);
  vec3 sky=mix(vec3(.63,.425,.57),vec3(.31,.545,.829),haze);
  sky+=vec3(.56,.146,-.089)*west*west;
  vec3 shadowSky=mix(vec3(.225,.139,.36),vec3(.097,.162,.336),haze);
  sky=mix(sky,shadowSky,night);

  // Two vertical sections through the city in the direction of the
  // reflected ray. The first section runs just inside the opposite block.
  float inv=1./max(.29,dot(ray,N));
  float depth=mix(28.,34.,abs(N.x));
  vec3 nearWall=p+ray*(depth*inv);
  vec3 distantWall=nearWall+ray*(77.*inv);
  vec3 violet=vec3(.122,.117,.236);
  float horizon=smoothstep(-25.,69.,nearWall.y-31.);
  vec3 street=mix(violet,sky,horizon);
  if(local>0.) {
    vec2 atlas=avenueGrid.zw;
    vec2 origin=avenueGrid.xy;
    vec4 district=textureLod(avenueMap,(origin+nearWall.xz)*atlas,0.);
    float height=district.a*510.-22.;
    float cover=smoothstep(-.96,1.34,height-nearWall.y);
    vec3 house=violet+district.rgb*vec3(.19,.14,.218);
    float borrowed=max(0.,-dot(sun,N));
    house+=district.rgb*vec3(.29,.114,.041)*borrowed*(1.-night);
    #ifndef SHORT_VIEW
    if(g.kind==6 || g.kind==7) {
      vec4 row=textureLod(avenueMap,(origin+distantWall.xz)*atlas,0.);
      float mask=smoothstep(-2.,2.,row.a*510.-22.-distantWall.y);
      street=mix(street,vec3(.20,.175,.345)+row.rgb*vec3(.22,.139,.19),mask*.92*local);
      // Horizontal strokes are the strip windows across the avenue.
      float phase=fract(dot(district.rgb,vec3(3.,5.,9.)));
      float rail=abs(fract(nearWall.y*.27+phase)-.5);
      house*=.83+.17*smoothstep(.26,.36,rail+.067*grain);
      house+=vec3(.23,.077,.014)*stroke(nearWall.y-height+.5,.69,.76)*borrowed;
    }
    #endif
    street=mix(street,house,cover*local);
  }
  float lamp=flare*flare;
  float flash=lamp*lamp; flash*=flash;
  street+=vec3(.93,.34,.097)*(flare*.34+lamp*.7+flash*1.34)*sunward*(1.+grain*.54);
  return street*mix(vec3(1.),vec3(.57,.69,.9),night);
}

// The painted view sits beyond the sash. When the eye moves, the room
// shifts behind the glazing. Fold the margins into side and soffit planes.
vec3 backWall(Bay g, vec2 pane, vec2 slope, vec3 chance, vec2 gx, vec2 gy) {
  float choice=fract(chance.y*11.5+chance.z*4.15);
  float row=5.;
  if(g.kind==1) row=floor(3.*choice);
  if(g.kind==4 && choice>.23) row=3.;
  if(g.kind==2) row=4.;
  if(g.kind==3 && choice>.64) row=2.;
  if(g.kind==6) row=6.;
  if(g.kind==7) row=7.;
  // Walk the twelve scenes in a different direction on each elevation.
  // A shift of three or four places per floor keeps repeat appearances
  // out of the same group of windows, even along a fully lit landing.
  float direction=mod(vSash.w,2.)<1.?1.:-1.;
  float stride=mod(vSash.w,4.)<2.?5.:7.;
  float col=mod((g.cell.x*direction+floor(g.cell.y*3.29))*stride+vCourse.w,12.);
  vec2 mirror=vec2(chance.z<.5?-1.:1.,1.);
  vec2 depth=clamp(slope,-2.4,2.4)*(.19+.22*chance.y);
  vec2 point=(pane*.94-depth)/max(vec2(.2),2.*g.halfSize);
  vec2 excess=max(vec2(.0),abs(point)-.5);
  vec2 uv=.5+(clamp(point,-.5,.5)-sign(point)*min(.24*excess,.19))*mirror;
  vec2 atlas=vec2(1./12.,1./8.);
  vec2 room=(vec2(col,row)+(4.+104.*uv)/112.)*atlas;
  vec2 scale=.90*mirror/vBays.zw;
  vec3 inks=textureGrad(roomPlate,room,atlas*clamp(gx*scale,-.137,.137),
    atlas*clamp(gy*scale,-.137,.137)).rgb;
  // Close to two of the apartment paintings the source of light moves.
  // Caustics on the aquarium in glassRiver, then the changing light of
  // the television in lastShow. Use the mirrored room coordinates.
  if((row==1. && col==3.) || (row==3. && col==10.)) {
    float nearPane=1.-smoothstep(.022,.061,max(g.pixel.x,g.pixel.y));
    float t=time+chance.x*15.7;
    if(row==1.) {
      vec2 tank=abs((uv-vec2(.611,.41))*vec2(2.56,4.91));
      float water=1.-smoothstep(.78,1.,max(tank.x,tank.y));
      float ribbon=.5+.5*sin(27.*uv.x+5.*uv.y+t+1.71*sin(uv.y*12.-.94*t));
      water*=smoothstep(.091,.381,inks.g-inks.r);
      inks+=nearPane*water*vec3(.142,.206,.165)*(ribbon*ribbon-.33);
    } else {
      vec2 box=abs((uv-vec2(.69,.535))*vec2(3.82,6.71));
      float show=1.-smoothstep(.82,1.56,max(box.x,box.y));
      float tint=.5+.28*sin(.773*t)+.22*sin(1.437*t);
      vec3 wash=mix(vec3(.712,.819,1.176),vec3(1.214,1.17,.831),tint);
      inks*=mix(vec3(1.),wash,nearPane*(.24+.76*show));
    }
  }
  inks*=1.-.56*smoothstep(0.,.153,max(excess.x,excess.y));
  return inks;
}

vec3 reflectRoom(Bay g, vec3 stone, vec3 metal, vec3 N, vec3 eye,
                 float sunward, float grain, float range, float vista, vec2 gx, vec2 gy) {
  bool tower=g.kind==7, office=g.kind==6;
  bool business=tower||office;
  float clear=tower?1.:(office?.58:.0);
  float local=1.-smoothstep(108.,223.,range);
  float cover=max(g.pixel.x/vCourse.x,g.pixel.y/vCourse.y);
  float blur=smoothstep(.36,.96,cover);
  float individual=1.-smoothstep(.79,1.51,cover);
  uint seed=uint(vCourse.w);
  vec3 window=tickets(g.cell,seed);
  vec3 storey=tickets(vec2(121.,g.cell.y),seed>>8u);
  float suite=tower?5.:(office?3.:2.);
  vec2 lease=vec2(floor((g.cell.x+floor(storey.y*suite))/suite),g.cell.y);
  vec3 company=tickets(lease,seed^0xc32du);
  float rank=mix(company.r,window.g,business?.17:.68);
  float late=smoothstep(.84,.974,storey.r)*(business?.51:.18);
  rank+=late+.025+.103*night+.067*(storey.g-.5);
  float blackout=smoothstep(.056,.136,storey.r);
  float lit=smoothstep(.684,.845,rank)*blackout;
  float dim=smoothstep(.469,.667,rank)*blackout;
  float heat=mix(.246*dim+.754*lit,.124+.121*night,blur*(1.-.34*vista*individual));
  float cool=smoothstep(business?.41:.797,business?.592:.958,company.b);
  // Preserve the occupied floors and individual lights at a distance.
  // Let the tiny paintings themselves fade to one average colour.
  float cosine=max(.12,dot(eye,N));
  float rim=1.-cosine;
  vec2 pane=g.q;
  vec3 room=vec3(.516,.371,.334);
  float painting=(1.-smoothstep(307.,457.,range))*(1.-blur);
  if(painting>0. || local>0.) {
    vec2 axis=vec2(dot(eye,vec3(N.z,0.,-N.x)),eye.y);
    vec2 slope=axis/cosine;
    float depth=mix(g.kind==2?.31:.251,.027,clear);
    pane-=depth*slope*local;
    room=mix(room,backWall(g,pane,slope,window,gx,gy),painting);
  }
  float bulb=clamp((dot(room,vec3(.375,.5,.125))-.506)*2.14,0.,1.);
  vec3 candle=mix(vec3(1.18,1.063,.94),vec3(.72,1.123,1.49),cool);
  vec3 dark=mix(vec3(.143,.193,.398),vec3(.074,.129,.274),night);
  vec3 inside=room*(dark+candle*heat*(.876+.73*bulb));
  inside+=vec3(.024,.017,.047)+vec3(.11,.038,.017)*sunward*(.31+.44*window.b);
  vec3 lens=normalize(N+vec3(N.z,.0,-N.x)*vBend);
  vec3 ray=reflect(-eye,lens);
  vec3 reflection=streetLight(g,vPoint,lens,ray,sunward,local,grain);
  float silver=.183+.464*clear+.243*rim*rim+.136*(window.b-.5);
  silver=min(.94,silver*(.81+.37*storey.b))*(1.-.58*heat);
  if(business) reflection*=mix(vec3(1.),vTint*1.31+.17,.56);
  vec3 finish=mix(inside,reflection,silver);
  finish+=paint*grain*vec3(.091,.082,.12)*(.7+clear);
  float milky=smoothstep(.56,.87,mix(company.g,window.x,business?.26:.61));
  float sheen=milky*(.44+.56*storey.b)*(1.-heat)*(1.-.79*night);
  vec3 sheenColor=mix(vec3(.143,.262,.397),vec3(.479,.244,.241),company.b+.19*sunward);
  finish+=sheenColor*sheen*(.83-.34*clear);
  if(local>0.) {
    vec2 uv=pane/(2.*g.halfSize)+.5;
    float opening=bayEdge(g,pane);
    float inset=faceAA(-opening,max(g.pixel.x,g.pixel.y));
    vec3 reveal=(vTint*vec3(.234,.196,.395)+vec3(.014,.012,.056))*(1.-.36*night);
    reveal*=.79+.31*smoothstep(.0,.163,opening)+.24*grain;
    float side=step(g.halfSize.x-abs(pane.x),g.halfSize.y-abs(pane.y));
    float rake=mix(sign(-pane.y)*sun.y,sign(-pane.x)*dot(sun,vec3(N.z,0.,-N.x)),side);
    reveal+=stone*max(.0,rake)*sunward*.58;
    vec3 framed=sashes(g,finish,pane,uv,opening,stone,metal,window,heat,sunward);
    finish=mix(finish,mix(reveal,framed,inset),local);
  }
  if(!business && vDye.a<=1.) {
    // Shared jamb of a paired opening, or a slender chase either side
    // of a tall light. Both belong to the wall in front of the sashes.
    float x=abs(g.q.x), pixel=g.pixel.x;
    bool twin=vDye.a==1.;
    float halfWidth=g.halfSize.x;
    float jamb=twin ? min(.133,.147*halfWidth)-x : x-.815*halfWidth;
    float post=twin ? stroke(x,min(.266,.294*halfWidth),pixel) :
      stroke(x-.9075*halfWidth,.185*halfWidth,pixel);
    float side=twin ? sign(g.q.x) : -sign(g.q.x);
    float bevel=stroke(jamb-.026,.056,pixel);
    vec3 trim=mix(stone,metal,g.kind==2?.86:g.kind==3?.45:.25);
    float key=dot(sun,vec3(N.z,.0,-N.x))*side*sunward;
    trim*=.84+.11*grain+bevel*(.16+.51*key);
    finish*=1.-.46*stroke(jamb+.044,.106,pixel);
    finish=mix(finish,trim,post);
  }
  if(vista>.0) {
    vec3 roomGlow=mix(vec3(.849,.419,.18),vec3(.262,.671,.977),cool);
    float catchLight=heat*(.61+.84*(window.r-.5)*individual);
    finish*=1.-.28*vista;
    finish+=roomGlow*(vista*catchLight*(1.25-.49*night));
    finish+=vWard.rgb*vista*sheen*.45*individual;
  }
  return finish;
}
`;
export const cat = `
vec3 districtWall(vec3 wall, vec2 field, float sunward, vec3 eye, vec3 normal) {
  float rise=smoothstep(-8.,115.,vPoint.y);
  float warmth=clamp(.48+field.x*1.84+.42*(vWard.w-.5),.0,1.);
  vec3 group=mix(vec3(.027,.151,.307),vec3(.543,.148,.126),warmth);
  vec3 body=mix(vWard.rgb,group,.39);
  float glint=max(.0,dot(reflect(-eye,normal),sun));
  glint*=glint; glint*=glint;
  float daylight=1.-night;
  float weight=.62+.36*rise+.52*(vWard.w-.5)+.85*field.y;
  vec3 pigment=body*(.63+.82*sunward)*(.49+.51*daylight);
  vec3 shade=(wall*.84+pigment-.167)*weight;
  vec3 gold=vec3(.862,.469,.195)+vWard.rgb*.37;
  shade+=gold*glint*(.39+.61*rise)*daylight;
  return max(vec3(.024,.021,.067),shade);
}

// A run of light crosses adjoining bays. A glancing view sees a whole
// floor at once, so let that floor take over from individual tenants.
vec3 floorLight(Bay g, vec2 field, float aperture, vec2 lost) {
  uint seed=uint(vCourse.w);
  bool office=g.kind==6 || g.kind==7;
  vec3 storey=tickets(vec2(121.,g.cell.y),seed>>8u);
  float size=office?6.:3.;
  vec2 lease=vec2(floor((g.cell.x+floor(storey.y*size))/size),g.cell.y);
  vec3 run=tickets(lease,seed^0xca72u);
  float openLate=smoothstep(.713,.863,mix(run.r,storey.r,office?.49:.27));
  openLate*=smoothstep(.18,.39,storey.r);
  float landing=.735*smoothstep(.79,.936,storey.r);
  openLate=mix(openLate,landing,lost.x*.64);
  run=mix(run,storey,lost.x*.58);
  float blue=smoothstep(office?.35:.68,office?.52:.89,run.b-.43*field.x);
  vec3 amber=mix(vec3(1.61,.593,.18),vec3(1.62,1.092,.614),run.g);
  vec3 cold=mix(vec3(.395,.576,1.237),vec3(.549,1.331,1.62),storey.b);
  vec3 glow=mix(amber,cold,blue);
  glow=mix(glow,office?vec3(.76,.91,1.13):vec3(1.18,.69,.47),lost.y);
  float height=2.*g.halfSize.y;
  float stem=stroke(g.q.y+.19*height,.36*height,g.pixel.y);
  float lit=stem*.76+.43*aperture;
  float marks=mix(openLate,.116,lost.y);
  float intensity=.72+.32*vWard.w+.51*field.y;
  return glow*(intensity*marks*lit*(1.-.41*night));
}
`;
export const fat = `
uniform sampler2D roomPlate, avenueMap, plaster;
uniform vec4 avenueGrid;
flat in vec4 vBays, vCourse, vStone, vSash, vMural, vDye, vWard;
flat in vec3 vOrder;
varying float vBend;

struct Bay {
  int kind;
  vec2 cell;
  vec2 q;
  vec2 pixel;
  vec2 halfSize;
  float arc;
  float distanceToEdge;
};

float faceAA(float d, float pixel) {
  return clamp(.5+d/pixel,0.,1.);
}

float stroke(float d, float width, float pixel) {
  return clamp(.5+(.5*width-abs(d))/pixel,0.,min(1.,width/pixel));
}

float bayEdge(Bay g, vec2 q) {
  vec2 clip=abs(q)-g.halfSize;
  float d=max(clip.x,clip.y);
  if(g.arc>0.) {
    vec2 arch=vec2(q.x,max(.0,q.y-g.halfSize.y+g.arc));
    d=max(d,length(arch)-g.arc);
  }
  return d;
}
`;
export const lat = `
{
  // The print begins on the uncut wall. Each house carries a wash of
  // colour across storeys, from the roof to the splash line at the foot.
  vec2 gx=dFdx(vCard), gy=dFdy(vCard);
  vec2 pitch=vCourse.xy;
  vec2 footprint=max(vec2(.0003),abs(gx)+abs(gy));
  vec2 pixel=max(vec2(.0003),footprint*pitch);
  vec2 offset=vec2(.131,.321)*vSash.w;
  vec4 rain=texture2D(strokeSheet,page*vec2(.153,.0071)+offset);
  vec2 brushScale=vec2(.023,.017)+fract(offset)*vec2(.013,.012);
  // The same weather reaches round corners and up through setbacks.
  vec2 stains=vec2(dot(p.xz,vec2(.91,.81)),p.y+dot(p.xz,vec2(.127,-.161)));
  vec3 plate=texture2D(plaster,stains*brushScale+offset.yx).rgb;
  float grain=(rain.g-.5)*.92+(b.a-.5)*.31+(s.r-.5)*.48;
  float weather=(rain.r-.5)*.41+grain*.33+(s.b-.5)*.19+(plate.r-.505)*.84;
  float wet=1.-smoothstep(-19.1,-16.6,p.y+grain*.86);
  float eave=(vBays.y-vCard.y)*pitch.y;
  float airLight=smoothstep(-18.,39.,p.y);
  float heightTone=smoothstep(-.4,.98,vCard.y/max(1.,vBays.y));
  vec3 grade=mix(vec3(.679,.721,.89),vec3(1.012,1.,.987),.66*airLight+.34*heightTone);
  int style=int(vStone.w)&15;
  float age=style==6||style==7?.34:style==3?.71:1.;
  float salt=smoothstep(.586,.778,plate.b+.25*grain);
  float old=smoothstep(.24,.64,plate.g+.42*grain-.17*(w.r-.5));
  vec3 dye=vDye.rgb*(irradiance+brightness*sunColor)+.62*bounce;
  lit=mix(lit,dye,age*paint*(.084+.551*old));
  lit*=grade*(1.+weather*age*paint);
  lit+=vec3(.163,.051,-.046)*weather*age*paint;
  lit+=vec3(.11,.096,.081)*salt*age*paint*(.56+brightness);
  lit*=1.-.21*wet-.23*(1.-smoothstep(.31,.94,eave));
  lit+=vec3(.012,.012,.061)*wet;
  float start=vCard.y*pitch.y;
  if(p.y< -11.9 && abs(start)<.26) {
    lit*=1.-.34*stroke(start+.102,.173,pixel.y);
    lit+=lit*stroke(start-.034,.079,pixel.y)*.22;
  }
  float vista=smoothstep(224.,561.,dist);
  vec2 field=texture2D(strokeSheet,p.xz/vec2(2180.,1810.)+vec2(.291,.212)).ra-.5;
  if(vista>.0) lit=mix(lit,districtWall(lit,field,brightness,eye,N),vista);
  float design=vStone.w;
  vec2 lot=floor(vCard);
  bool mural=all(greaterThanEqual(lot,vMural.xy)) && all(lessThan(lot,vMural.zw));
  if(design>.5 && !mural && vCard.y>=0.) {
    Bay g;
    g.kind=style;
    g.cell=lot;
    // Worn stone at the jambs, but the sliding rails remain level.
    float chip=.027*(b.g-.5)+.019*(rain.b-.5);
    vec2 setting=.5*pitch*vBays.zw;
    g.halfSize=setting+chip*age*paint;
    g.pixel=pixel;
    g.q=(fract(vCard)-vec2(.5,0.))*pitch;
    g.q.y-=setting.y+vCourse.z;
    g.arc=.0;
    if(g.kind==8) {
      bool course=mod(lot.y+1.,max(1.,vOrder.y))==0. && lot.y<vBays.y-2.;
      if(design<16. || lot.y==0. || lot.y==vBays.y-1. || course) g.arc=g.halfSize.x;
    } else if(design>16. && lot.y>vBays.y-1.5) {
      float rise=min(.319,g.halfSize.x*.378);
      g.arc=(g.halfSize.x*g.halfSize.x+rise*rise)/max(.012,2.*rise);
    }
    g.distanceToEdge=.0;
    g.distanceToEdge=bayEdge(g,g.q);
    vec2 hole=clamp(.5+(g.halfSize-abs(g.q))/pixel,0.,1.);
    if(g.arc>0.) hole.y=min(hole.y,faceAA(-g.distanceToEdge,max(pixel.x,pixel.y)));
    // A pixel wider than a bay receives the average coverage of that
    // axis. Keep the long horizontal strokes until the storeys merge too.
    vec2 lost=smoothstep(vec2(.28),vec2(.91),footprint);
    hole=mix(hole,vBays.zw,lost);
    float aperture=hole.x*hole.y;
    vec3 skylight=(irradiance+brightness*sunColor)*grade;
    vec3 stone=vStone.rgb*skylight+bounce*.58+glints*.22;
    vec3 metal=vSash.rgb*skylight+bounce*.41+glints*.42;
    float sunward=bright*solid;
    vec3 incident=vec3(dot(vec3(N.z,.0,-N.x),sun),sun.y,face);
    bool plant=(g.kind==6 || g.kind==7) && vBays.y>14. && vOrder.y>0. &&
      mod(vBays.y-lot.y,2.*max(1.,vOrder.y))==3. && lot.y>2.;
    // At the smaller render size a fine line falls below a pixel sooner.
    float range=dist;
    #ifdef SHORT_VIEW
    range*=1.36;
    #endif
    vec3 wall=lit;
    if(lot.x==vOrder.z || plant) {
      lit=serviceBay(g,lit,stone,metal,plant,grain);
    } else {
      if(aperture<.999) {
        lit=cladding(g,lit,stone,metal,dye*grade,weather);
        lit=dressedStone(g,lit,stone,metal,sunward,grain,range,incident);
      }
      if(aperture>.001) {
        vec3 room=reflectRoom(g,stone,metal,N,eye,sunward,grain,range,vista,gx,gy);
        lit=mix(lit,room,aperture);
      }
    }
    lit=masonryOrder(g,lit,wall,stone,metal,sunward,range,incident);
    if(vista>.0 && !plant && lot.x!=vOrder.z) {
      lit+=vista*floorLight(g,field,aperture,lost);
    }
  }
}
`;;
