// Sunset sky dome + sun disk — original shader code, palette matched to the reference look.
import * as THREE from "three";

export function makeSky() {
  const geo = new THREE.SphereGeometry(900, 24, 16);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      top: { value: new THREE.Color("#18152f") },
      mid: { value: new THREE.Color("#5a2e5e") },
      horizon: { value: new THREE.Color("#ff5367") },
      glowDir: { value: new THREE.Vector3(-0.62, 0.16, 0.77).normalize() }, // toward the sun
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 top; uniform vec3 mid; uniform vec3 horizon; uniform vec3 glowDir;
      varying vec3 vDir;
      void main() {
        float h = clamp(vDir.y * 0.5 + 0.5, 0.0, 1.0);
        vec3 col = mix(horizon, mid, smoothstep(0.42, 0.62, h));
        col = mix(col, top, smoothstep(0.6, 0.95, h));
        float sunAmount = pow(max(dot(normalize(vDir), normalize(glowDir)), 0.0), 6.0);
        col += vec3(1.0, 0.62, 0.35) * sunAmount * 0.55;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const sky = new THREE.Mesh(geo, mat);
  sky.frustumCulled = false;
  return sky;
}

export function makeSunSprite() {
  const dir = new THREE.Vector3(-0.62, 0.16, 0.77).normalize().multiplyScalar(820);
  const geo = new THREE.CircleGeometry(46, 32);
  const mat = new THREE.MeshBasicMaterial({ color: "#ffd98a", fog: false, transparent: true, opacity: 0.95 });
  const sun = new THREE.Mesh(geo, mat);
  sun.position.copy(dir);
  sun.lookAt(0, 0, 0);
  return sun;
}
