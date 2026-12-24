// LED tape: a strip, a grid or an arch of small lights, one for each pixel of
// a pixel map on LED tape (Tools, Pixels in the console: js/pixel-map.js). It
// shows the DMX the real tape gets, so blackout and the grand master work.
import * as THREE from "three";

let tapes = new Map(); // map number → { number, name, w, h, order, cells } (cells: first DMX channel of each pixel, row by row)
const LUMENS = 12;     // one pixel, full white
const DOT = 2.6;       // how bright a pixel looks at full (past white, so it glows)

export function setTapes(list) {
  tapes = new Map((Array.isArray(list) ? list : []).filter(t => t && Array.isArray(t.cells) && t.cells.length === t.w * t.h).map(t => [Number(t.number), t]));
}

// A new piece for a pixel map: this one, or the first not on the stage yet.
// As long as real tape with 30 pixels a metre.
export function tapeFields(items, number = null) {
  const used = new Set(items.filter(i => i.kind === "tape").map(i => i.map));
  const tape = number != null ? tapes.get(Number(number)) : [...tapes.values()].find(t => !used.has(t.number)) || [...tapes.values()][0];
  if (!tape) return number != null ? null : {};
  return { map: tape.number, name: tape.name || "LED tape", w: Math.max(0.3, tape.w / 30), h: tape.h > 1 ? Math.max(0.1, tape.h / 30) : 2 };
}

// Where pixel (x, y) is on the piece. The arch goes up one side, across and down the other.
function spot(item, w, h, x, y) {
  const along = (x + 0.5) / w;
  if (item.shape !== "arch") return [(along - 0.5) * item.w, h > 1 ? (1 - (y + 0.5) / h) * item.h : 0];
  const inset = y * (item.w + 2 * item.h) / w, d = along * (item.w + 2 * item.h);
  if (d < item.h) return [-item.w / 2 + inset, Math.min(d, item.h - inset)];
  if (d <= item.h + item.w) return [Math.max(-item.w / 2 + inset, Math.min(item.w / 2 - inset, d - item.h - item.w / 2)), item.h - inset];
  return [item.w / 2 - inset, Math.min(2 * item.h + item.w - d, item.h - inset)];
}

export function buildTape(item, add) {
  const tape = tapes.get(item.map), w = tape?.w || 30, h = tape?.h || 1, arch = item.shape === "arch";
  const long = arch ? item.w + 2 * item.h : item.w;
  const pitch = Math.min(long / w, !arch && h > 1 ? item.h / h : Infinity);
  const radius = Math.max(0.004, Math.min(0.05, pitch * 0.42));
  const wide = Math.max(0.012, radius * 2.4);
  const backing = new THREE.MeshStandardMaterial({ color: item.color, roughness: 0.7 });
  const back = (bw, bh, x, y) => add(new THREE.Mesh(new THREE.BoxGeometry(bw, bh, 0.004).translate(x, y, -0.004), backing), { solid: false, cast: false });
  if (arch) {
    const deep = wide + (h - 1) * long / w, mid = (deep - wide) / 2;
    back(deep, item.h + wide / 2, -item.w / 2 + mid, item.h / 2);
    back(deep, item.h + wide / 2, item.w / 2 - mid, item.h / 2);
    back(item.w, deep, 0, item.h - mid);
  } else back(item.w, h > 1 ? item.h : wide, 0, h > 1 ? item.h / 2 : 0);
  const dots = new THREE.InstancedMesh(new THREE.CircleGeometry(radius, 12), new THREE.MeshBasicMaterial({ color: 0xffffff }), w * h);
  const matrix = new THREE.Matrix4(), black = new THREE.Color(0, 0, 0);
  for (let i = 0; i < w * h; i++) {
    const [x, y] = spot(item, w, h, i % w, Math.floor(i / w));
    dots.setMatrixAt(i, matrix.makeTranslation(x, y, 0.002));
    dots.setColorAt(i, black);
  }
  dots.computeBoundingSphere();
  add(dots, { solid: false, cast: false });
  dots.receiveShadow = false;
  // What it throws on the stage round it: one soft light in the middle.
  const light = new THREE.PointLight(0xffffff, 0, 0, 2);
  light.position.set(0, arch ? item.h * 0.7 : h > 1 ? item.h / 2 : 0, 0.25);
  add(light);
  return { map: item.map, dots, light, glow: item.glow, shown: "" };
}

// Every frame: each pixel's colour from the DMX.
export function lightTape(built, dmx, gain, lightScale) {
  const tape = tapes.get(built.map), { dots, light } = built;
  if (!tape || dots.count !== tape.cells.length) { light.intensity = 0; return; }
  const order = String(tape.order || "RGB"), r = order.indexOf("R"), g = order.indexOf("G"), b = order.indexOf("B"), wh = order.indexOf("W");
  const out = dots.instanceColor.array, k = DOT * built.glow * gain / 255;
  let R = 0, G = 0, B = 0, changed = false;
  const put = (i, v) => { v = Math.fround(v); if (out[i] !== v) { out[i] = v; changed = true; } };
  tape.cells.forEach((base, i) => {
    const white = wh < 0 ? 0 : dmx[base + wh] || 0;
    const red = (dmx[base + r] || 0) + white, green = (dmx[base + g] || 0) + white, blue = (dmx[base + b] || 0) + white;
    R += red; G += green; B += blue;
    put(i * 3, red * k); put(i * 3 + 1, green * k); put(i * 3 + 2, blue * k);
  });
  if (changed) dots.instanceColor.needsUpdate = true;
  const top = Math.max(R, G, B);
  light.intensity = top ? top / 255 * LUMENS * built.glow / (2 * Math.PI) * lightScale : 0;
  if (top) light.color.setRGB(R / top, G / top, B / top);
}
