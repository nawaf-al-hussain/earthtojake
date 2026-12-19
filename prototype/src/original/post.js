// Post pipeline — verbatim port of the original's Ist renderer:
//   1. scene -> half-float film RT (MSAA + depth texture)
//   2. six-level aura (bloom) pyramid, each level blurred by the Ast kernel
//      (seeded threshold on the first level: only true lights bloom)
//   3. shafts pass (wst): warm/cool air integration along the sun ray through
//      the solar_city depth map + horizon-based occlusion + borough bounce,
//      written to a two-attachment buffer (shafts + reflected)
//   4. composite (Lst): depth-aware scan, veil from the aura pyramid,
//      scatterLight god rays, halftone dots, vignette, press and filmic curve
import * as THREE from "three";
import { Ig, E61, se1, ie, dm, Te, Uy } from "./three-shim.js";
import { yY, lk } from "./three-shim.js";
import { In1, Ast, wst, Lst } from "./glsl/post.js";
import { S$ } from "./glsl/common.js";

function strip(sub) {
  // drop the subsystem calls whose data doesn't exist in this build
  return sub
    .replace("if(loadOnWall>.001)col=palmShadows(col,p,z);", "")
    .replace("if(rainy && z<36. && paint>.001)col=wetPaper(col,p,z);", "")
    .replace("if(paint>.001)col=rush(col,p,z,grain);", "")
    .replace("work=edgeActor(work,p,z);", "")
    .replace("work=impressionInk(work,p,q,dots,grain);", "")
    .replace("/* water */", "")
    .replace("/* gesture */", "")
    .replace("/* contact */", "")
    .replace("/* actor */", "");
}

export function createPost({ renderer, scene, camera, u, low = false }) {
  const float = renderer.capabilities.isWebGL2 && renderer.capabilities.maxTextureSize ? yY : yY;
  const samples = low ? 0 : Math.min(4, renderer.capabilities.maxSamples);
  const depthType = THREE.UnsignedIntType;

  const film = new Ig(1, 1, {
    type: float,
    depthTexture: new E61(1, 1, depthType),
    samples,
  });
  const aura = [2, 4, 8, 16, 32, 64].map(() => new Ig(1, 1, { type: float, depthBuffer: false }));
  const shafts = new Ig(1, 1, { depthBuffer: false, count: 2 });

  const quad = new dm(2, 2);
  const screenCam = new se1(-1, 1, 1, -1, 0, 1);

  const shared = {
    ...u,
    depths: Uy(film.depthTexture),
    nearZ: Uy(camera.near),
    farZ: Uy(camera.far),
    invProj: Uy(camera.projectionMatrixInverse),
    world: Uy(camera.matrixWorld),
  };

  // ---- aura blur (verbatim Ast) ----
  const blurMat = new Te({
    vertexShader: In1,
    fragmentShader: Ast,
    depthTest: false,
    depthWrite: false,
    uniforms: { source: Uy(null), footprint: Uy(new THREE.Vector2()), seed: Uy(false) },
  });
  const blitter = new ie(quad, blurMat);
  blitter.frustumCulled = false;

  // ---- shafts pass (verbatim wst) ----
  const shaftMat = new Te({
    vertexShader: In1,
    defines: { SOLAR_SHAFT_TAPS: low ? 7 : 14, LIGHT_SAMPLES: low ? 5 : 10 },
    fragmentShader: wst.replace("/* shadows */", () => S$),
    depthTest: false,
    depthWrite: false,
    uniforms: { ...shared, streetLight: engineStreetLight(u) },
  });
  const shaftQuad = new ie(quad, shaftMat);
  shaftQuad.frustumCulled = false;

  // ---- composite (verbatim Lst minus the missing subsystems) ----
  const compMat = new Te({
    vertexShader: In1,
    fragmentShader: strip(Lst),
    depthTest: false,
    depthWrite: false,
    defines: low ? { SHORT_TRACE: 1 } : {},
    uniforms: {
      ...shared,
      film: Uy(film.texture),
      stepSize: Uy(new THREE.Vector2()),
      shafts: Uy(shafts.textures[0]),
      reflected: Uy(shafts.textures[1]),
      shaftPx: Uy(new THREE.Vector2()),
      aura1: Uy(aura[1].texture),
      aura2: Uy(aura[2].texture),
      aura3: Uy(aura[3].texture),
      aura4: Uy(aura[5].texture),
    },
  });
  const compQuad = new ie(quad, compMat);
  compQuad.frustumCulled = false;

  function engineStreetLight() {
    return u.streetLight ?? { value: null };
  }

  function resize(w, h) {
    film.setSize(w, h);
    aura.forEach((rt, i) => rt.setSize(Math.max(1, w >> (i + 1)), Math.max(1, h >> (i + 1))));
    const div = low ? 5 : 3;
    shafts.setSize(Math.ceil(w / div), Math.ceil(h / div));
    compMat.uniforms.shaftPx.value.set(1 / shafts.width, 1 / shafts.height);
    compMat.uniforms.stepSize.value.set(1 / w, 1 / h);
  }

  function expose() {
    renderer.setRenderTarget(film);
    renderer.render(scene, camera);
    let src = film;
    for (const rt of aura) {
      blurMat.uniforms.source.value = src.texture;
      blurMat.uniforms.seed.value = src === film;
      const spread = (blurMat.uniforms.seed.value ? 0.86 : 1.14) / src.width;
      blurMat.uniforms.footprint.value.set(spread, (blurMat.uniforms.seed.value ? 0.86 : 1.14) / src.height);
      renderer.setRenderTarget(rt);
      renderer.render(blitter, screenCam);
      src = rt;
    }
    if (u.paint.value > 0.001) {
      renderer.setRenderTarget(shafts);
      renderer.render(shaftQuad, screenCam);
    }
    renderer.setRenderTarget(null);
    renderer.render(compQuad, screenCam);
  }

  return { expose, resize, film, aura, shafts };
}
