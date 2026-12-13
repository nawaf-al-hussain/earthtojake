// Sunset sky dome + sun disk — original shader code, palette matched to the
// golden-hour reference: hot orange horizon on the sun side, violet-to-indigo
// above, and a cool teal dusk falling on the anti-sun side.
import * as THREE from "three";

// Shared sun direction — keep sky glow, sun mesh and scene lights consistent.
export const SUN_DIR = new THREE.Vector3(-0.62, 0.2, 0.77).normalize();

export function makeSky() {
  const geo = new THREE.SphereGeometry(900, 32, 20);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      top: { value: new THREE.Color("#221a4e") },
      mid: { value: new THREE.Color("#7a3f78") },
      horizon: { value: new THREE.Color("#ff7050") },
      cool: { value: new THREE.Color("#3c4a76") },
      glowDir: { value: SUN_DIR.clone() },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 top; uniform vec3 mid; uniform vec3 horizon; uniform vec3 cool;
      uniform vec3 glowDir;
      varying vec3 vDir;
      void main() {
        float h = clamp(vDir.y * 0.5 + 0.5, 0.0, 1.0);
        vec3 col = mix(horizon, mid, smoothstep(0.40, 0.58, h));
        col = mix(col, top, smoothstep(0.56, 0.92, h));

        // cool dusk falling on the anti-sun side
        vec3 anti = normalize(vec3(-glowDir.x, glowDir.y * 0.4, -glowDir.z));
        float away = pow(max(dot(vDir, anti), 0.0), 2.5);
        col = mix(col, cool, away * 0.45 * (1.0 - smoothstep(0.35, 0.8, h)));

        // wide warm bloom + hot core around the sun
        float sunA = pow(max(dot(vDir, normalize(glowDir)), 0.0), 4.0);
        col += vec3(1.0, 0.55, 0.28) * sunA * 0.75;
        float sunA2 = pow(max(dot(vDir, normalize(glowDir)), 0.0), 30.0);
        col += vec3(1.0, 0.88, 0.62) * sunA2 * 0.55;

        // stylized flat cloud bands across the sunset
        float b1 = exp(-pow((h - 0.472) * 150.0, 2.0));
        float b2 = exp(-pow((h - 0.515) * 210.0, 2.0));
        float bandLight = pow(max(dot(vDir, normalize(glowDir)), 0.0), 2.0);
        vec3 bandCol = mix(vec3(0.30, 0.16, 0.30), vec3(0.85, 0.42, 0.30), bandLight);
        col = mix(col, bandCol, b1 * 0.55);
        col = mix(col, bandCol * 0.8, b2 * 0.4);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const sky = new THREE.Mesh(geo, mat);
  sky.frustumCulled = false;
  return sky;
}

function haloTexture() {
  const S = 256;
  const cv = document.createElement("canvas");
  cv.width = cv.height = S;
  const ctx = cv.getContext("2d");
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, "rgba(255,240,200,0.85)");
  g.addColorStop(0.25, "rgba(255,190,120,0.38)");
  g.addColorStop(0.6, "rgba(255,130,80,0.12)");
  g.addColorStop(1, "rgba(255,110,70,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function makeSunSprite() {
  const group = new THREE.Group();
  const dir = SUN_DIR.clone().multiplyScalar(820);

  // additive halo
  const halo = new THREE.Mesh(
    new THREE.PlaneGeometry(340, 340),
    new THREE.MeshBasicMaterial({
      map: haloTexture(),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    })
  );
  halo.position.copy(dir);
  halo.lookAt(0, 0, 0);
  group.add(halo);

  // hot core
  const core = new THREE.Mesh(
    new THREE.CircleGeometry(42, 32),
    new THREE.MeshBasicMaterial({ color: "#fff3c8", fog: false })
  );
  core.position.copy(dir);
  core.lookAt(0, 0, 0);
  group.add(core);

  group.name = "sun";
  return group;
}
