// Collectible coins + pickup logic — original code.
import * as THREE from "three";

export class Coins {
  constructor(spots) {
    this.group = new THREE.Group();
    this.items = [];
    const geo = new THREE.TorusGeometry(0.36, 0.12, 8, 20);
    const mat = new THREE.MeshStandardMaterial({
      color: "#ffd76e",
      emissive: new THREE.Color("#ff9d3c"),
      emissiveIntensity: 2.2,
      metalness: 0.85,
      roughness: 0.3,
    });
    this.mat = mat;
    this._inst = new THREE.InstancedMesh(geo, mat, Math.max(spots.length, 1));
    this._inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this._m4 = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._e = new THREE.Euler();
    this._s = new THREE.Vector3(1, 1, 1);
    this._p = new THREE.Vector3();

    spots.forEach((s, i) => {
      this.items.push({ pos: s.clone(), taken: false });
    });
    this._sync();
    this.group.add(this._inst);
    this.count = this.items.length;
    this.taken = 0;
  }

  _sync(t = 0) {
    this.items.forEach((c, i) => {
      if (c.taken) {
        this._m4.makeScale(0, 0, 0);
      } else {
        this._p.copy(c.pos);
        this._p.y += Math.sin(t * 2 + i * 1.7) * 0.15;
        this._e.set(0, t * 2.2 + i, 0);
        this._q.setFromEuler(this._e);
        this._m4.compose(this._p, this._q, this._s);
      }
      this._inst.setMatrixAt(i, this._m4);
    });
    this._inst.instanceMatrix.needsUpdate = true;
  }

  update(t, playerPos, onPickup) {
    for (const c of this.items) {
      if (c.taken) continue;
      const dx = playerPos.x - c.pos.x;
      const dy = playerPos.y + 0.9 - c.pos.y;
      const dz = playerPos.z - c.pos.z;
      if (dx * dx + dy * dy + dz * dz < 1.6 * 1.6) {
        c.taken = true;
        this.taken++;
        onPickup && onPickup(c);
      }
    }
    this._sync(t);
  }
}
