// The stage-lighting pool: a fixed number of real spotlights that light the
// room, handed each frame to the brightest fixtures that are on.
//
// Every real light costs the GPU on every lit pixel, and changing how many
// lights or projected gobos the scene has makes three.js recompile its
// shaders (a visible stutter). So the pool's size never changes while it runs:
// lights are reassigned between fixtures instead. They all cast shadows
// (shadow-atlas.js); the first few can project gobos and shutters too.
// Fixtures that don't get a light still show their beams in the haze.
import * as THREE from "three";
import { ShadowAtlas } from "./shadow-atlas.js";

// The gobo lights always carry a map (an open circle when there's no
// gobo) so the number of mapped lights never changes.
let openMask = null;
function open() {
  if (openMask) return openMask;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const g = canvas.getContext("2d");
  g.fillStyle = "#fff"; // the spotlight itself shapes the light (optics.js)
  g.fillRect(0, 0, 64, 64);
  openMask = new THREE.CanvasTexture(canvas);
  return openMask;
}

export class LightPool {
  constructor(scene) {
    this.scene = scene;
    this.lights = [];
    this.owners = [];
  }

  configure({ pool, gobos, atlas, atlasPerFrame }) {
    for (const light of this.lights) {
      this.scene.remove(light, light.target);
      light.dispose();
    }
    this.lights = [];
    for (let i = 0; i < pool; i++) {
      const light = new THREE.SpotLight(0xffffff, 0, 0, 0.3, 0.3, 2);
      if (i < gobos) light.map = open();
      this.scene.add(light, light.target);
      this.lights.push(light);
    }
    this.owners = new Array(pool).fill(null);
    this.atlas?.dispose();
    this.atlas = pool ? new ShadowAtlas(atlas, atlasPerFrame) : null;
  }

  // models: fixtures with a `light` description (or null when off).
  update(models, lightScale) {
    const on = [];
    for (const model of models) if (model.light && model.light.intensity > 0) on.push(model);
    // The lights that can project gobos and shutters. A fixture keeps its
    // light for as long as it stays on; a free one goes to a fixture shaping
    // its light (gobo/shutters) first, then the brightest; a shaping fixture
    // may take one from a plain light.
    on.sort((a, b) => b.light.intensity - a.light.intensity);
    const goboCount = this.lights.filter(l => l.map).length;
    const isOn = new Set(on);
    const shaped = [];
    for (let i = 0; i < goboCount; i++) { const o = this.owners[i]; if (o && isOn.has(o) && !shaped.includes(o)) shaped.push(o); }
    shaped.sort((a, b) => b.light.intensity - a.light.intensity);
    const want = [...on.filter(m => m.light.mask), ...on.filter(m => !m.light.mask)];
    for (const m of want) {
      if (shaped.includes(m)) continue;
      if (shaped.length < goboCount) { shaped.push(m); continue; }
      if (!m.light.mask) break;
      // Shaped and no gobo light free: take the dimmest plain light's.
      let k = -1;
      for (let j = shaped.length - 1; j >= 0; j--) if (!shaped[j].light.mask) { k = j; break; }
      if (k < 0) break;
      shaped.splice(k, 1, m);
    }
    const rest = on.filter(m => !shaped.includes(m)).slice(0, this.lights.length - goboCount);
    // Within each group a fixture keeps the light it had last frame when it
    // can, to avoid needless changes.
    const groups = [
      { indices: [...this.lights.keys()].filter(i => i < goboCount), wanted: shaped },
      { indices: [...this.lights.keys()].filter(i => i >= goboCount), wanted: rest }
    ];
    const assignment = new Array(this.lights.length).fill(null);
    for (const { indices, wanted } of groups) {
      const left = new Set(wanted);
      for (const i of indices) if (left.has(this.owners[i])) { assignment[i] = this.owners[i]; left.delete(this.owners[i]); }
      const queue = [...left];
      for (const i of indices) if (!assignment[i] && queue.length) assignment[i] = queue.shift();
    }

    this.lights.forEach((light, i) => {
      const owner = assignment[i];
      this.owners[i] = owner;
      if (!owner) { light.intensity = 0; return; }
      const l = owner.light;
      light.position.copy(l.position);
      light.target.position.copy(l.target);
      light.target.updateMatrixWorld();
      light.angle = l.angle;
      light.penumbra = l.penumbra;
      light.color.setRGB(l.colour[0], l.colour[1], l.colour[2]);
      light.intensity = l.intensity * lightScale;
      if (light.map) light.map = l.mask || open();
    });
  }

  // Draw the shadows that are due, then tell each beam where its own is, so
  // people and scenery cut shadows through the haze too.
  drawShadows(renderer, models, setChanged) {
    if (!this.atlas) return;
    if (setChanged) this.atlas.setChanged();
    // As three.js numbers them: the ones with a map first, then scene order.
    const spots = [];
    this.scene.traverseVisible(o => { if (o.isSpotLight) spots.push(o); });
    const order = [...spots.filter(l => l.map), ...spots.filter(l => !l.map)];
    this.atlas.update(renderer, this.scene, this, order);
    for (const model of models) {
      const matrix = this.atlas.matrixFor(model);
      model.shadowed = Boolean(matrix);
      model.beams?.forEach(beam => beam.setShadow(matrix));
    }
  }

  dispose() {
    this.configure({ pool: 0, gobos: 0 });
  }
}
