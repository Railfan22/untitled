// Finding what a beam lands on, quickly, for detailed imported models.
//
// Every light asks "what does my beam hit?" every frame it moves. three.js
// answers by testing every triangle of every mesh the ray passes near, which
// is fine for boxes and drapes but not for a modelled set of tens of thousands
// of triangles: forty moving lights could spend most of a frame on it. So a
// detailed mesh gets a bounding-volume tree, built once per shape: the ray
// only tests the handful of triangles in the boxes it actually passes through.
//
// It gives the same answer as three.js (the nearest hit, with its point,
// distance and face normal, the back of one-sided faces ignored), but only
// the nearest hit per mesh, which is all a beam or a click needs.
import * as THREE from "three";

const LEAF = 8;
const trees = new WeakMap(); // geometry → its tree (kept off userData, which clone() copies)
const MIN_TRIANGLES = 2000; // below this three.js's own test is quick enough

function build(geometry) {
  const position = geometry.attributes.position, index = geometry.index;
  const count = index ? index.count / 3 : position.count / 3;
  const v = new Float32Array(count * 9), p = new THREE.Vector3();
  for (let t = 0; t < count; t++) for (let k = 0; k < 3; k++) {
    p.fromBufferAttribute(position, index ? index.getX(t * 3 + k) : t * 3 + k); // handles quantised positions
    v.set([p.x, p.y, p.z], t * 9 + k * 3);
  }
  const order = new Uint32Array(count).map((_, i) => i);
  const centre = new Float32Array(count * 3);
  for (let t = 0; t < count; t++) for (let a = 0; a < 3; a++) centre[t * 3 + a] = (v[t * 9 + a] + v[t * 9 + 3 + a] + v[t * 9 + 6 + a]) / 3;
  const nodes = [];
  const node = (start, end) => {
    const box = new THREE.Box3();
    for (let i = start; i < end; i++) { const t = order[i] * 9; for (let k = 0; k < 9; k += 3) box.expandByPoint(p.set(v[t + k], v[t + k + 1], v[t + k + 2])); }
    const n = { box, start, end, left: null, right: null };
    nodes.push(n);
    if (end - start > LEAF) {
      const size = box.getSize(p), axis = size.x > size.y ? (size.x > size.z ? 0 : 2) : (size.y > size.z ? 1 : 2);
      const part = order.subarray(start, end).sort((x, y) => centre[x * 3 + axis] - centre[y * 3 + axis]);
      const mid = start + (part.length >> 1);
      n.left = node(start, mid); n.right = node(mid, end);
    }
    return n;
  };
  return { v, order, root: node(0, count) };
}

const inverse = new THREE.Matrix4(), ray = new THREE.Ray(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
const hitLocal = new THREE.Vector3(), best = new THREE.Vector3(), sphere = new THREE.Sphere(), enter = new THREE.Vector3();

function raycast(raycaster, intersects) {
  const geometry = this.geometry, material = Array.isArray(this.material) ? this.material[0] : this.material;
  if (!material) return;
  if (!geometry.boundingSphere) geometry.computeBoundingSphere();
  sphere.copy(geometry.boundingSphere).applyMatrix4(this.matrixWorld);
  if (!raycaster.ray.intersectsSphere(sphere)) return;
  let tree = trees.get(geometry);
  if (!tree) trees.set(geometry, tree = build(geometry));
  inverse.copy(this.matrixWorld).invert();
  ray.copy(raycaster.ray).applyMatrix4(inverse);
  const cull = material.side === THREE.FrontSide;
  let bestT = Infinity, bestTri = -1;
  const stack = [tree.root];
  while (stack.length) {
    const n = stack.pop();
    // Where the ray enters the box (0 if it starts inside: three.js gives where it leaves).
    if (!n.box.containsPoint(ray.origin)) {
      const at = ray.intersectBox(n.box, enter);
      if (!at || ray.origin.distanceToSquared(at) > bestT * bestT) continue;
    }
    if (n.left) { stack.push(n.left, n.right); continue; }
    for (let i = n.start; i < n.end; i++) {
      const t = tree.order[i] * 9, v = tree.v;
      a.fromArray(v, t); b.fromArray(v, t + 3); c.fromArray(v, t + 6);
      if (!ray.intersectTriangle(a, b, c, cull, hitLocal)) continue;
      const d = ray.origin.distanceTo(hitLocal);
      if (d < bestT) { bestT = d; bestTri = tree.order[i]; best.copy(hitLocal); }
    }
  }
  if (bestTri < 0) return;
  const point = best.clone().applyMatrix4(this.matrixWorld);
  const distance = raycaster.ray.origin.distanceTo(point);
  if (distance < raycaster.near || distance > raycaster.far) return;
  const t = bestTri * 9, v = tree.v;
  a.fromArray(v, t); b.fromArray(v, t + 3); c.fromArray(v, t + 6);
  const normal = new THREE.Vector3();
  THREE.Triangle.getNormal(a, b, c, normal);
  const index = geometry.index;
  const face = index ? { a: index.getX(bestTri * 3), b: index.getX(bestTri * 3 + 1), c: index.getX(bestTri * 3 + 2), normal, materialIndex: 0 } : { a: bestTri * 3, b: bestTri * 3 + 1, c: bestTri * 3 + 2, normal, materialIndex: 0 };
  intersects.push({ distance, point, object: this, face, faceIndex: bestTri });
}

// Give a detailed mesh the quick test; small ones keep three.js's own.
export function speedUpRaycast(mesh) {
  const g = mesh.geometry, count = g?.index ? g.index.count / 3 : (g?.attributes.position?.count ?? 0) / 3;
  if (count >= MIN_TRIANGLES && !mesh.isSkinnedMesh && !mesh.morphTargetInfluences) mesh.raycast = raycast;
}
