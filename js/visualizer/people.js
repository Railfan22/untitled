// People on stage: modelled in Blender (scripts/blender/build-people.py) and
// dressed here. The item's colour is what they wear on top; trousers, skin and
// hair differ from person to person, always the same for the same person.
import * as THREE from "three";
import { PEOPLE_MESHES } from "./people-meshes.js";
import { detailed } from "./surfaces.js";

const SKIN = ["#e0ac86", "#c68a63", "#9a6444", "#6e4530", "#4c2f22", "#efc3a0"];
const HAIR = ["#15100d", "#2c1b12", "#0c0a0a", "#5a3a20", "#8a6238", "#3a2a22"];
const LEGS = ["#14161d", "#1c2233", "#2a2622", "#101012", "#33363d"];
const bytes = text => Uint8Array.from(atob(text), c => c.charCodeAt(0));
const shapes = new Map();

function shape(pose) {
  if (shapes.has(pose)) return shapes.get(pose);
  const d = PEOPLE_MESHES[pose] || PEOPLE_MESHES.stand;
  const raw = new Int16Array(bytes(d.position).buffer), position = new Float32Array(raw.length);
  for (let i = 0; i < raw.length; i++) position[i] = (raw[i] / 32767) * 2.5;
  const s = {
    position: new THREE.BufferAttribute(position, 3),
    normal: new THREE.BufferAttribute(new Int8Array(bytes(d.normal).buffer), 3, true),
    index: new THREE.BufferAttribute(new Uint16Array(bytes(d.index).buffer), 1),
    wear: bytes(d.wear)
  };
  shapes.set(pose, s);
  return s;
}

const numberFrom = text => { let h = 2166136261; for (const c of String(text)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
const materials = new Map();
function clothes(colour) {
  if (!materials.has(colour)) {
    const material = detailed(new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.82, metalness: 0 }), "cloth");
    material.userData.albedo = new THREE.Color(colour); // what light bounces off them as
    materials.set(colour, material);
  }
  return materials.get(colour);
}

// What a beam or the mouse lands on: a plain body, not thousands of triangles.
const body = { stand: new THREE.CapsuleGeometry(0.2, 1.35, 3, 10).translate(0, 0.875, 0), sit: new THREE.CapsuleGeometry(0.22, 0.9, 3, 10).translate(0, 0.67, 0.05) };
const probe = new THREE.Mesh(body.stand, new THREE.MeshBasicMaterial());

export function person(height, pose, colour, who) {
  const s = shape(pose), n = numberFrom(who), pick = (list, shift) => list[(n >>> shift) % list.length];
  const worn = [pick(SKIN, 3), colour, pick(LEGS, 9), "#0b0b0c", pick(HAIR, 14)].map(c => new THREE.Color(c));
  const colours = new Float32Array(s.wear.length * 3);
  s.wear.forEach((w, i) => worn[w].toArray(colours, i * 3));
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", s.position);
  geometry.setAttribute("normal", s.normal);
  geometry.setAttribute("color", new THREE.BufferAttribute(colours, 3));
  geometry.setIndex(s.index);
  const mesh = new THREE.Mesh(geometry, clothes(colour));
  mesh.scale.setScalar(height / 1.75);
  mesh.raycast = function (raycaster, hits) {
    probe.geometry = pose === "sit" ? body.sit : body.stand;
    probe.matrixWorld = this.matrixWorld;
    const found = [];
    probe.raycast(raycaster, found);
    for (const hit of found) hits.push({ ...hit, object: this });
  };
  return mesh;
}
