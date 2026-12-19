import { Te, J2 } from "./three-shim.js";
import { eat, nat } from "./painters.js";
import { ll, S$, Knt, Z$1 } from "./glsl/common.js";
import { sat, aat, iat, rat, cat, fat, lat } from "./glsl/facade.js";
import { bE } from "./engine.js";
function dat(t, o) {
  const e = t.material({
    name: "Windows above the avenue",
    side: J2,
    uniforms: {
      roomPlate: { value: bE(t, eat) },
      plaster: { value: bE(t, nat) },
      avenueMap: { value: o.map },
      avenueGrid: { value: o.grid },
    },
    bendDecl: `
      attribute vec4 bays, section, limestone, sash, structure, skylineInk;
      flat out vec4 vBays, vCourse, vStone, vSash, vMural, vDye, vWard;
      flat out vec3 vOrder;
      varying float vBend;
    `,
    bend: `
      vBays=vec4(bays.xy,bays.zw/255.);
      vWard=skylineInk/255.;
      vCourse=vec4(section.xyz/256.,section.w);
      bool mural=limestone.w>=32.;
      bool arc=!mural && structure.w>.0;
      vStone=vec4(limestone.rgb/255.,mod(limestone.w,32.));
      vSash=vec4(sash.rgb/255.,sash.w);
      float key=fract(sash.w*.3187);
      vec3 wash=key<.25 ? vec3(.174,.428,.453) : key<.5 ? vec3(.895,.748,.552) :
        key<.75 ? vec3(.707,.263,.211) : vec3(.273,.297,.452);
      vDye=vec4(wash,floor(sash.w/64.));
      vMural=mural?structure:vec4(.0);
      vOrder=mural?vec3(.0,.0,-1.):vec3(structure.xy,arc?-1.:structure.z-1.);
      vBend=arc?(uv.x/bays.x-structure.z/255.)*(structure.w/32.):.0;
    `,
    aerial: ll + fat + aat + sat + iat + rat + cat,
    finish: lat,
  });
  return (t.low && (e.defines.SHORT_VIEW = 1), e);
}

export { dat };
