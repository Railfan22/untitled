// The visualiser's fixture bodies and how their light leaves them.
// Run with: npm test
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import * as THREE from "three";

// Just enough of a browser for the lens pictures (drawn on a canvas).
const pen = new Proxy({}, { get: (_, key) => (/Gradient/.test(String(key)) ? () => ({ addColorStop() {} }) : () => {}), set: () => true });
globalThis.self ??= globalThis;
globalThis.window ??= { addEventListener() {} };
globalThis.document = { createElement: () => ({ getContext: () => pen }) };
globalThis.Image ??= class {};
const { register } = await import("node:module");
register("data:text/javascript," + encodeURIComponent(`export async function resolve(s, c, next) {
  return s.startsWith("three/addons/") ? next(new URL(${JSON.stringify(new URL("../js/visualizer/vendor/three-addons/", import.meta.url).href)} + s.slice(13)).href, c) : next(s, c); }`));

const { buildModel, modelledAs } = await import("../js/visualizer/models.js");
const { archetype, decodeFixture, filamentColour } = await import("../js/visualizer/decode.js");
const { withKnownSpecs } = await import("../js/visualizer/known-fixtures.js");
const { apexBehindLens, penumbraFor, throughHaze } = await import("../js/visualizer/optics.js");
const near = (a, b, eps, what) => assert.ok(Math.abs(a - b) <= eps, `${what}: ${a}, expected ${b} ± ${eps}`);

// The library's own file also draws its panel; anything it asks the page for is a stand-in.
const any = new Proxy(function () {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => "" : k === Symbol.iterator ? function* () {} : any), set: () => true, apply: () => any, construct: () => any });
const window = { addEventListener() {}, dispatchEvent() {} };
vm.runInNewContext(fs.readFileSync(new URL("../js/fixtures.js", import.meta.url), "utf8"), { window, document: any, $: () => any, console, State: { fixtures: [] }, localStorage: { getItem: () => null, setItem() {} }, setTimeout() {}, setInterval() {}, CustomEvent: class {}, Event: class {} });
const library = window.FixtureLibrary;
assert.ok(Object.keys(library).length > 60, "the fixture library loads");

// Every light in the library has a body, and nothing solid across its lens.
let lights = 0;
for (const [name, plain] of Object.entries(library)) {
  const def = withKnownSpecs(plain, name), kind = archetype(def, name);
  if (kind === "mirrorBall") continue;
  const model = buildModel(kind, def, name);
  assert.ok(model.head && model.lens && model.lensRadius > 0 && Number.isFinite(model.lensZ), `${name} has a head and a lens`);
  if (kind === "fogger" || kind === "hazer") continue;
  lights++;
  assert.ok(model.base && model.yoke && Number.isFinite(model.drop) && Number.isFinite(model.yokeY), `${name} hangs from something`);
  if (kind === "strobe") continue; // a guard of thin bars in front of the tube, as the real ones have
  model.head.updateMatrixWorld(true);
  const solid = []; model.head.traverse(o => { if (o.isMesh && o !== model.lens) solid.push(o); });
  for (const [x, y] of [[0, 0], [0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]]) {
    const ray = new THREE.Raycaster(new THREE.Vector3(x * model.lensRadius, y * model.lensRadius, model.lensZ + 0.002), new THREE.Vector3(0, 0, 1));
    assert.equal(ray.intersectObjects(solid, false).length, 0, `${name}: something is in front of its lens`);
  }
}
assert.ok(lights > 60);

// The modelled lights are the size of the real ones (makers' figures, mm).
const size = (kind, name) => {
  const m = buildModel(kind, withKnownSpecs(library[name] || { map: {} }, name), name), box = new THREE.Box3().makeEmpty();
  m.head.position.y = -m.drop; m.yoke.add(m.head); m.yoke.updateMatrixWorld(true);
  m.yoke.traverse(o => { if (o.isMesh && !o.castShadow) box.expandByObject(o, true); });
  const s = box.getSize(new THREE.Vector3()).multiplyScalar(1000); return { id: m.id, w: s.x, h: s.y, d: s.z };
};
let s = size("par", "Showtec Compact Par 18 Q4 (6ch)");
assert.equal(s.id, "par18"); near(s.w, 300, 30, "Compact Par 18 width"); near(s.h, 313, 12, "Compact Par 18 height"); near(s.d, 131, 12, "Compact Par 18 depth");
s = size("fresnel", "Showtec Performer 1500 Fresnel Tungsten (1ch)");
assert.equal(s.id, "fresnel1500"); near(s.w, 322, 25, "Performer 1500 width"); near(s.d, 450, 35, "Performer 1500 length");
s = size("profile", "Chauvet EVE E-50Z (1ch)");
assert.equal(s.id, "eve50z"); near(s.d, 480, 20, "EVE E-50Z length"); near(s.h, 381, 30, "EVE E-50Z height");
assert.equal(modelledAs("profile", "Showtec Performer Profile 650 Q5 (8ch SIMPLE)"), "performer");
assert.equal(modelledAs("movingSpot", "Showtec Phantom 50 Spot (8ch)"), null);

// The Compact Par 18 really has 18 lenses.
const lens = buildModel("par", {}, "Showtec Compact Par 18 Q4 (6ch)").lens.geometry.attributes.position;
const spots = new Set(); for (let i = 0; i < lens.count; i++) if (lens.getZ(i) > 0.0589 + 0) spots.add(`${Math.round(lens.getX(i) * 100)},${Math.round(lens.getY(i) * 100)}`);
assert.ok(spots.size >= 18, `18 lenses (${spots.size} tips)`);

// A beam is as wide as its lens where it leaves it, however narrow it is.
for (const degrees of [4, 15, 40]) { const half = (degrees * Math.PI) / 360; near(apexBehindLens(0.06, half) * Math.tan(half), 0.06, 1e-6, `${degrees}° beam at the lens`); }
// Haze takes some light out: none without haze, more the further it goes.
assert.equal(throughHaze(0, 20), 1);
assert.ok(throughHaze(1, 10) < throughHaze(1, 5) && throughHaze(1, 5) < 1);
// What tells the spotlight shader which profile to use survives three.js's sums.
near(Math.cos(0.3 * (1 - penumbraFor(true, 0.3))), -1, 1e-9, "bell-shaped beam");
near(Math.tan(0.3 * (1 - penumbraFor(false, 0.3, 0.25))) / Math.tan(0.3), 0.75, 1e-9, "where an edge starts to fade");
assert.ok(THREE.ShaderChunk.lights_pars_begin.includes("beamProfile("), "three.js's spotlights use the beam's own shape");

// A real lamp goes orange as it dims; an LED light doesn't.
const lamp = filamentColour({ type: "dimmer", map: { dimmer: 0 } }, "Generic Dimmer");
assert.ok(lamp(0.1)[2] < lamp(1)[2] * 0.6 && lamp(1)[0] === 1);
for (const name of ["Showtec Performer 1500 Fresnel Tungsten (1ch)", "Chauvet EVE E-50Z (1ch)", "Showtec Compact Par 18 Q4 (6ch)", "Showtec Performer Profile 600 MKIII DDT"]) assert.equal(filamentColour(withKnownSpecs(library[name], name), name), null, `${name} is an LED`);

// The white chip alone is dimmer than everything together.
const rgbw = { type: "rgbw", map: { r: 0, g: 1, b: 2, w: 3 } };
const level = values => decodeFixture(rgbw, Uint8Array.from(values), 0).intensity;
assert.ok(level([0, 0, 0, 255]) < level([255, 255, 255, 255]) && level([255, 255, 255, 255]) === 1);

// Every light can have a shadow: each in its own corner of the one big map.
const { ShadowAtlas, shadowUniforms, MAX_LIGHTS } = await import("../js/visualizer/shadow-atlas.js");
{
  const drawn = [], renderer = { getRenderTarget: () => null, setRenderTarget() {}, clear() {}, render: (_, camera) => drawn.push(camera.fov) };
  const scene = new THREE.Scene(), count = 30, atlas = new ShadowAtlas(4096, 8);
  const owners = Array.from({ length: count }, (_, i) => ({ light: { position: new THREE.Vector3(i - 15, 7, 2), target: new THREE.Vector3(0, 1, -4), angle: 0.2, near: 0.5 } }));
  const pool = { owners, lights: owners.map(() => new THREE.SpotLight()) };
  atlas.update(renderer, scene, pool, pool.lights);
  assert.equal(drawn.length, count, "a light that's just come on gets its shadow at once");
  const corners = owners.map(o => {
    const c = new THREE.Vector4(0, 1, -4, 1).applyMatrix4(atlas.matrixFor(o));
    assert.ok(c.z / c.w > 0 && c.z / c.w < 1);
    return `${Math.floor((c.x / c.w) * atlas.grid)},${Math.floor((c.y / c.w) * atlas.grid)}`;
  });
  assert.equal(new Set(corners).size, count, "no two lights share a corner");
  atlas.update(renderer, scene, pool, pool.lights);
  assert.equal(drawn.length, count, "nothing moved: nothing redrawn");
  owners[3].light.target.x = 1; atlas.update(renderer, scene, pool, pool.lights);
  assert.equal(drawn.length, count + 1, "one moved: one redrawn");
  atlas.setChanged();
  for (let i = 0; i < 4; i++) atlas.update(renderer, scene, pool, pool.lights);
  assert.equal(drawn.length, count * 2 + 1, "the set changed: all redrawn, a few a frame");
  // Work lights have none; three.js numbers them among the rest.
  const order = [pool.lights[5], new THREE.SpotLight(), pool.lights[6]];
  atlas.update(renderer, scene, pool, order);
  assert.ok(shadowUniforms.uShadowMatrices.value[0].equals(atlas.matrixFor(owners[5])) && shadowUniforms.uShadowMatrices.value[2].equals(atlas.matrixFor(owners[6])));
  assert.ok(shadowUniforms.uShadowMatrices.value[1].elements.every(v => v === 0));
  assert.ok(MAX_LIGHTS >= 64);
}

// People: the right height, dressed, and cheap for a beam to land on.
const { buildItem, normaliseVenue } = await import("../js/visualizer/venue.js");
for (const [part, text] of [["lights_fragment_begin", "atlasShadow( uShadowMatrices[ i ]"], ["lights_fragment_begin", "if ( directLight.visible ) RE_Direct("], ["lights_pars_begin", "along * along <"], ["normal_fragment_maps", "detailAt("], ["dithering_fragment", "faceNormalForShadow"]]) assert.ok(THREE.ShaderChunk[part].includes(text), `${part} is patched`);
const venue = items => normaliseVenue({ items });
const built = item => { const v = venue([item]); return buildItem(v.items[0], v, () => {}); };
for (const [pose, tall] of [["stand", 1.75], ["walk", 1.75], ["arms", 2.05], ["sit", 1.36]]) {
  const { group } = built({ kind: "person", pose, y: 1, h: 1.75, color: "#aa2233" });
  group.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(group);
  near(box.min.y, 1, 0.02, `${pose}: feet on the stage`); near(box.max.y - 1, tall, 0.04, `${pose}: height`);
  const hit = new THREE.Raycaster(new THREE.Vector3(0, 1.8, 5), new THREE.Vector3(0, 0, -1)).intersectObjects(group.children, false);
  assert.ok(hit.length && hit[0].object === group.children[0], `${pose}: a beam lands on them`);
  assert.equal(hit[0].object.material.userData.albedo.getHexString(), "aa2233");
}

// Steps climb away from the audience, every tread standing on the floor.
{
  const { solids } = built({ kind: "steps", w: 1, d: 1.2, h: 0.6, count: 3 });
  const at = z => { const hit = new THREE.Raycaster(new THREE.Vector3(0, 3, z), new THREE.Vector3(0, -1, 0)).intersectObjects(solids, false)[0]; return hit ? 3 - hit.distance : 0; };
  near(at(0.4), 0.2, 1e-6, "front tread"); near(at(0), 0.4, 1e-6, "middle tread"); near(at(-0.4), 0.6, 1e-6, "back tread");
  const box = new THREE.Box3().setFromObject(solids[0]); near(box.max.z, 0.6, 1e-6, "steps' front"); near(box.min.z, -0.6, 1e-6, "steps' back");
}

// Shows saved before any of this still open the same; new settings survive.
let v = venue([{ kind: "seating" }, { kind: "truss" }]);
assert.deepEqual([v.items[0].pitch, v.items[0].depth, v.items[0].ends, v.items[1].shape, v.stage.finish, v.room.walls], [0.62, 1.1, 0.6, "box", "satin", "brick"]);
v = normaliseVenue({ stage: { finish: "gloss" }, room: { walls: "plain" }, items: [{ kind: "truss", shape: "lattice" }, { kind: "box", material: "wood" }, { kind: "box", material: "lava" }] });
assert.deepEqual([v.stage.finish, v.room.walls, v.items[0].shape, v.items[1].material, v.items[2].material], ["gloss", "plain", "lattice", "wood", "matte"]);

console.log(`visualiser model tests passed (${lights} lights)`);

// The quick hit test for detailed imported models gives three.js's answer.
{
  const { speedUpRaycast } = await import("../js/visualizer/fast-raycast.js");
  const shapes = [new THREE.TorusKnotGeometry(1, 0.3, 200, 16), new THREE.TorusKnotGeometry(1, 0.3, 160, 12).toNonIndexed()];
  // Stored as 16-bit numbers, as Blender's exports are.
  const q = shapes[0].clone(), src = q.attributes.position, packed = new Int16Array(src.count * 3);
  for (let i = 0; i < src.count * 3; i++) packed[i] = Math.round((src.array[i] / 2) * 32767);
  q.setAttribute("position", new THREE.BufferAttribute(packed, 3, true)); q.scale(2, 2, 2);
  shapes.push(q);
  let checked = 0, rand = 7;
  const r = () => ((rand = (rand * 16807) % 2147483647) / 2147483647) * 2 - 1;
  for (const geometry of shapes) for (const side of [THREE.FrontSide, THREE.DoubleSide]) {
    const plain = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side }));
    plain.position.set(0.3, 1, -2); plain.rotation.set(0.4, 1.1, 0); plain.scale.set(1.5, 0.8, 1.2); plain.updateMatrixWorld(true);
    const quick = plain.clone(); speedUpRaycast(quick); quick.updateMatrixWorld(true);
    assert.notEqual(quick.raycast, plain.raycast, "a detailed mesh gets the quick test");
    const ray = new THREE.Raycaster();
    for (let i = 0; i < 1500; i++) {
      const from = new THREE.Vector3(r() * 6, r() * 6 + 1, r() * 6 + 4);
      ray.set(from, new THREE.Vector3(0.3 + r() * 2, 1 + r() * 2, -2 + r() * 2).sub(from).normalize());
      ray.far = i % 5 === 0 ? 5 : Infinity;
      const want = ray.intersectObject(plain, false)[0], got = ray.intersectObject(quick, false)[0];
      assert.equal(!!got, !!want, `ray ${i}: hit or miss`);
      if (!want) continue;
      near(got.distance, want.distance, 1e-4, `ray ${i} distance`);
      near(got.point.distanceTo(want.point), 0, 1e-4, `ray ${i} point`);
      near(got.face.normal.dot(want.face.normal), 1, 1e-4, `ray ${i} face normal`);
      checked++;
    }
  }
  assert.ok(checked > 1000, `enough rays hit to compare (${checked})`);
  console.log(`quick hit test matches three.js on ${checked} hits`);
}
