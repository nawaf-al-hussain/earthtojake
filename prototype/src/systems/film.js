// Final film pass — ports the original's post look: the filmic shoulder
// (filmic()), film grain, a soft vignette, and a gentle warm-shadow cast,
// applied in linear HDR before OutputPass encodes sRGB.
import * as THREE from "three";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";

const FilmShader = {
  uniforms: {
    tDiffuse: { value: null },
    exposure: { value: 1.0 },
    time: { value: 0 },
    amount: { value: 1.0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float exposure;
    uniform float time;
    uniform float amount;
    varying vec2 vUv;

    float hash(vec2 p) {
      vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973));
      q += dot(q, q.yzx + 33.33);
      return fract((q.x + q.y) * q.z);
    }

    // the original's filmic shoulder
    vec3 filmic(vec3 col) {
      vec3 x = max(vec3(0.), col - .729);
      return min(col, vec3(.729)) + x / (1. + x * 3.44);
    }

    void main() {
      vec4 src = texture2D(tDiffuse, vUv);
      vec3 col = src.rgb * exposure;

      // hold the paper whites: bloom already lifted the lights
      col = filmic(col);

      // vignette (original corner falloff)
      vec2 p = vUv;
      vec2 v = p * (1. - p) * 4.;
      float corner = 1. - pow(max(0., v.x * v.y), .36);
      col *= 1. - .19 * corner * amount;
      col += vec3(.014, .003, .021) * corner * amount;

      // film grain, stronger in the mids (original mix)
      float g = hash(gl_FragCoord.xy + fract(time) * 61.7);
      float lum = dot(col, vec3(.265, .61, .125));
      float mid = .15 + .85 * smoothstep(.025, .27, lum);
      col += vec3(.95, .81, 1.) * (g - .5) * (.016 + .010 * mid) * amount;

      // ---- original post chain: contrast pivot, press shadows, chroma band ----
      // (port of the film pass maths that sets the original's value structure)
      col = (col - .42) * vec3(1.047, 1.049, 1.06) + vec3(.429, .431, .429);
      float lum2 = dot(col, vec3(.265, .61, .125));
      col = mix(vec3(lum2), col, 1.011);

      // cool the shadow side; keep the warm windows out of it
      float press = .35 * smoothstep(2., 12., length(col)) ;
      float shadowM = 1. - smoothstep(.28, .67, dot(col, vec3(.265, .61, .125)));
      col = mix(col, col * 1.12 - vec3(.068, .058, .042) * shadowM, clamp(press, 0., 1.));

      // preserve hue: slight chroma band
      float tint = dot(col, vec3(.265, .61, .125));
      float clip = 1. - smoothstep(.43, .88, tint);
      float band = .585 * .55;
      col = mix(vec3(tint), col, 1. + .097 * band);
      col += band * (col - vec3(.412, .407, .325)) * vec3(.13, .12, .127) * (.63 + .37 * clip);

      gl_FragColor = vec4(col, src.a);
    }
  `,
};

export function makeFilmPass() {
  return new ShaderPass(FilmShader);
}
