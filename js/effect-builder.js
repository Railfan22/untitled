"use strict";

/*
 * Effects you build yourself (Tools → Effect builder), in the three kinds a
 * theatre console has:
 *
 *   actions   each light goes through a list, one after another: palettes,
 *             presets or levels, each with a time to get there and a time to
 *             stay (an Eos absolute effect)
 *   steps     a few lights at a time go on, stay, and go off: a chase with
 *             its own fades (an Eos step effect)
 *   wave      one value of the lights goes up and down round where it is now:
 *             level, pan, tilt, zoom, colour… (an Eos linear effect)
 *
 * A saved one is an ordinary saved effect with type "builder" and what's
 * below in `build`, so it runs from the Effects page, a fader, a cue or
 * "effect NAME", like any other.
 *
 *   build = { kind, spread, group, wings, direction, runs, entry, beats,
 *     actions: [{ use, level, time, stay }]           use: a palette's name, or "" for a level
 *     on, off, onUse, up, stay, down, step            steps (seconds; levels 0-100)
 *     param, shape, low, high, size, time }           wave
 *
 * at(build, i, n, t) works out where light i of n is, t seconds in. It
 * touches nothing, so it can be tested without any lights.
 */
(function () {
  if (window.LXEffectBuilder) return;
  const S = () => window.State || {};
  const say = (m, t = "ok") => (window.log?.(m, t), true);
  const esc = v => String(v ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const clone = v => JSON.parse(JSON.stringify(v ?? null));
  const num = (v, d = 0) => (Number.isFinite(Number(v)) && v !== "" && v != null ? Number(v) : d);
  const mod = (a, n) => ((a % n) + n) % n;

  const SHAPES = {
    sine: ["Smooth", x => (1 - Math.cos(x * Math.PI * 2)) / 2], triangle: ["Up and down", x => (x < 0.5 ? x * 2 : 2 - x * 2)],
    up: ["Up, then jump down", x => x], down: ["Jump up, then down", x => 1 - x],
    square: ["On and off", x => (x < 0.5 ? 1 : 0)], pulse: ["Short blip", x => (x < 0.2 ? Math.sin(x / 0.2 * Math.PI) : 0)]
  };
  const PARAMS = { intensity: "Level", pan: "Pan", tilt: "Tilt", hue: "Colour", zoom: "Zoom", iris: "Iris", focus: "Focus", frost: "Frost" };

  const blank = kind => ({
    kind, spread: 100, group: 1, wings: false, direction: "forward", runs: 0, entry: 0,
    ...(kind === "actions" ? { actions: [{ use: "", level: 100, time: 1, stay: 0.5 }, { use: "", level: 10, time: 1, stay: 0.5 }] } : {}),
    ...(kind === "steps" ? { on: 100, off: 0, onUse: "", up: 0.1, stay: 0.3, down: 0.6, step: 0.4 } : {}),
    ...(kind === "wave" ? { param: "intensity", shape: "sine", low: 0, high: 100, size: 20, time: 2 } : {})
  });

  // --------------------------------------------------------------- timing

  // Which place in the line light i has: blocks of `group`, or both sides the same with wings.
  function place(b, i, n) {
    const size = Math.max(1, Math.floor(num(b.group, 1)));
    let count = Math.ceil(n / size), at = Math.floor(i / size);
    if (b.wings) { at = Math.min(at, count - 1 - at); count = Math.ceil(count / 2); }
    if (b.direction === "random") at = shuffled(count)[at];
    return [at, count];
  }
  const orders = new Map();
  function shuffled(n) { // the same order every time, so a cue looks the same each night
    if (!orders.has(n)) orders.set(n, [...Array(n).keys()].map(k => [mod(Math.sin((k + 1) * 78.233) * 43758.5453, 1), k]).sort((a, b) => a[0] - b[0]).map(x => x[1]));
    return orders.get(n);
  }
  const cycle = b => Math.max(0.05, b.kind === "actions" ? (b.actions || []).reduce((t, a) => t + Math.max(0, num(a.time)) + Math.max(0, num(a.stay)), 0)
    : b.kind === "steps" ? Math.max(0.02, num(b.step, 0.5)) : num(b.time, 2)); // (steps: one step; times how many there are)
  // The order the steps go in, once through.
  function sequence(b, count) {
    const line = [...Array(count).keys()];
    if (b.direction === "backward") return line.reverse();
    return b.direction === "bounce" && count > 2 ? [...line, ...line.slice(1, -1).reverse()] : line;
  }
  const length = (b, n) => (b.kind === "steps" ? cycle(b) * sequence(b, place(b, 0, n)[1]).length : cycle(b) * (b.direction === "bounce" ? 2 : 1));

  // steps → { on: 0-1 }. actions → { from, to, p }: between which two. wave → { v: 0-1 }.
  function at(b, i, n, t) {
    const [pos, count] = place(b, i, n), whole = length(b, n);
    const runs = Math.floor(num(b.runs)), done = runs > 0 && t >= runs * whole;
    if (b.kind === "steps") {
      const seq = sequence(b, count), step = cycle(b), up = Math.max(0, num(b.up)), stay = Math.max(0, num(b.stay)), down = Math.max(0, num(b.down)), lasts = up + stay + down;
      let on = 0;
      seq.forEach((who, k) => {
        if (who !== pos) return;
        // This turn, and earlier ones still fading out.
        for (let turn = Math.min(Math.floor((t - k * step) / whole), runs > 0 ? runs - 1 : Infinity); turn >= 0; turn--) {
          const x = t - k * step - turn * whole;
          if (x >= lasts) break;
          on = Math.max(on, x < up ? x / up : x < up + stay ? 1 : 1 - (x - up - stay) / Math.max(1e-9, down));
        }
      });
      return { on, done: runs > 0 && t >= runs * whole + Math.max(0, lasts - step) };
    }
    const offset = count > 1 ? pos / count * Math.max(0, num(b.spread)) / 100 : 0, one = cycle(b);
    let x = (done ? 0 : t / one) + (b.direction === "backward" ? offset : -offset);
    // A light doesn't start until its turn the first time round.
    if (runs > 0 && !done && x < 0) x = 0;
    if (b.direction === "bounce") { const y = mod(x, 2); x = y < 1 ? y : 2 - y; if (x >= 1) x = 1 - 1e-9; }
    x = mod(x, 1);
    if (b.kind === "wave") return { v: (SHAPES[b.shape] || SHAPES.sine)[1](x), done };
    const list = b.actions || [];
    if (!list.length) return { from: 0, to: 0, p: 1, done };
    let s = x * one;
    for (let k = 0; k < list.length; k++) {
      const time = Math.max(0, num(list[k].time)), stay = Math.max(0, num(list[k].stay));
      if (s < time) return { from: mod(k - 1, list.length), to: k, p: s / time, done };
      if (s < time + stay) return { from: k, to: k, p: 1, done };
      s -= time + stay;
    }
    return { from: list.length - 1, to: list.length - 1, p: 1, done };
  }

  // --------------------------------------------------------------- lights

  const COLOUR = ["hue", "sat", "light"];
  const paletteValues = (name, id) => { const p = window.Palettes?.find?.(name); return p ? window.Palettes.valuesFor(p, id) : null; };
  function blend(a, b, p) {
    const out = {};
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const x = a[k] ?? b[k], y = b[k] ?? a[k];
      out[k] = typeof x === "number" && typeof y === "number" ? x + (y - x) * p : p < 0.5 ? x : y;
    }
    // Colours mix straight across, not round the wheel.
    if (COLOUR.every(k => typeof a[k] === "number" && typeof b[k] === "number")) Object.assign(out, window.straightColour(a, b, p));
    return out;
  }
  const smooth = p => p * p * (3 - 2 * p);
  const level = v => fxApplyIntensity(Math.max(0, Math.min(100, v)));
  const pick = (base, keys) => Object.fromEntries(keys.map(k => [k, base[k]]).filter(([, v]) => v != null));

  function valuesFor(b, fixture, base, i, n, t) {
    const r = at(b, i, n, t);
    if (b.kind === "steps") {
      const use = b.onUse && paletteValues(b.onUse, fixture.id);
      const values = use ? blend(pick(base, Object.keys(use)), use, r.on > 0 ? 1 : 0) : {};
      delete values.intensity;
      values.intensity = level(num(b.off) + (num(b.on, 100) - num(b.off)) * smooth(r.on));
      return [values, r.done];
    }
    if (b.kind === "wave") {
      const map = window.getFixtureDefinition?.(fixture)?.map || {};
      if (b.param === "intensity") return [{ intensity: level(num(b.low) + (num(b.high, 100) - num(b.low)) * r.v) }, r.done];
      if (b.param === "hue") return [fxCanColour(fixture) ? { hue: mod(num(base.hue) + (r.v - 0.5) * 2 * num(b.size, 20) * 1.8, 360), sat: Math.max(40, num(base.sat, 100)), light: num(base.sat) > 0 ? num(base.light, 50) : 50 } : {}, r.done];
      if (!Number.isInteger(map[b.param])) return [{}, r.done];
      const middle = num(base[b.param], 128) + num(base[`${b.param}f`]) / 256, v = Math.max(0, Math.min(255.99, middle + (r.v - 0.5) * 2 * num(b.size, 20) * 1.27));
      return [b.param === "pan" || b.param === "tilt" ? { [b.param]: Math.floor(v), [`${b.param}f`]: Math.round((v % 1) * 255) } : { [b.param]: Math.round(v) }, r.done];
    }
    const of = k => { const a = b.actions?.[k]; if (!a) return {}; const use = a.use && paletteValues(a.use, fixture.id); return use ? { ...use, ...(use.intensity != null ? { intensity: level(use.intensity) } : {}) } : a.use ? {} : { intensity: level(num(a.level, 100)) }; };
    const from = of(r.from), to = of(r.to);
    // Between a colour and a level: each keeps what the other doesn't say.
    return [blend({ ...pick(base, Object.keys(to)), ...from }, { ...pick(base, Object.keys(from)), ...to }, smooth(r.p)), r.done];
  }

  let finished = new Set();
  FX_TYPES.builder = ["all", (state, fixture, c) => {
    const b = c.o.build, running = fxRunning;
    if (!b || !running) return;
    const base = running.before?.get(String(fixture.id)) || running.before?.get(fixture.id) || state;
    // speed 1 is as built. Following the tempo, `speed` is turns a second (js/tempo.js).
    const t = c.t * (Number(c.o.beats) > 0 ? c.speed * length(b, c.count) : c.speed);
    const [values, done] = valuesFor(b, fixture, base, c.index, c.count, t);
    const entry = Math.max(0, num(b.entry)), amount = entry > 0 ? Math.min(1, c.t / entry) : 1;
    const show = amount < 1 ? blend(pick(base, Object.keys(values)), values, amount) : values;
    for (const [k, v] of Object.entries(show)) if (v != null) state[k] = v;
    if (COLOUR.some(k => k in show)) { if (!("mixW" in show)) state.mixW = 1; Object.assign(state, window.withCMY?.(fixture.id, state, show)); }
    if (done && !finished.has(running.id)) {
      finished.add(running.id);
      setTimeout(() => { finished.delete(running.id); window.stopEffectById?.(running.id, true); }, 0);
    }
  }];

  // ---------------------------------------------------------------- saved

  const saved = () => Object.values(S().savedEffects || {}).filter(e => e?.type === "builder");
  const readyMade = [
    ["Slow swell", { ...blank("actions"), actions: [{ use: "", level: 100, time: 2, stay: 1 }, { use: "", level: 40, time: 2, stay: 1 }] }],
    ["Theatre chase", { ...blank("steps"), group: 1, step: 0.25, up: 0.05, stay: 0.15, down: 0.4 }],
    ["Slow breathe", { ...blank("wave"), low: 30, high: 100, time: 5, spread: 60 }],
    ["Ripple from the middle", { ...blank("wave"), low: 15, high: 100, time: 3, wings: true, direction: "backward" }]
  ];
  let open = null;   // the name being edited
  let draft = null;  // { name, build, lights: ids, beats }
  const selected = () => (window.LXSelect?.current() || [...(S().selected || [])]).map(String);
  const nameFree = base => { let n = base, k = 2; while (S().savedEffects?.[n]) n = `${base} ${k++}`; return n; };
  const effectOf = d => ({ name: d.name, type: "builder", speed: 1, ...(d.beats > 0 ? { beats: d.beats } : {}), fixtureMode: "custom", fixtureIds: [...d.lights], ordered: true, build: d.build });
  const running = () => (S().effects || []).find(e => e.type === "builder" && draft && e.name === draft.name);

  function choose(name) {
    const e = S().savedEffects?.[name];
    open = e ? name : null;
    draft = e ? { name, build: clone(e.build), lights: [...(e.fixtureIds || [])], beats: Number(e.beats) || 0 } : null;
    redraw();
  }
  function begin(name, build) {
    open = null;
    draft = { name: nameFree(name), build: clone(build), lights: selected(), beats: 0 };
    redraw();
    if (!draft.lights.length) say("Select the lights it's for, then press Use selected lights", "info");
  }
  function run(restart = false) {
    if (!draft) return;
    if (!draft.lights.length) return void say("Select some lights, then press Use selected lights", "warn");
    const now = running();
    if (now && !restart) { now.options.build = draft.build; return; } // change it while it runs
    window.startEffect("builder", effectOf(draft));
    redraw();
  }
  function store() {
    if (!draft) return;
    if (open && open !== draft.name) delete S().savedEffects[open];
    S().savedEffects ||= {};
    S().savedEffects[draft.name] = clone(effectOf(draft));
    open = draft.name;
    window.renderEffectsList?.();
    window.LXTools?.redraw();
    say(`Effect “${draft.name}” saved. effect ${draft.name} runs it, and a cue recorded while it runs keeps it`);
  }
  const redraw = () => window.LXTools?.redraw();

  // ----------------------------------------------------------------- page

  function html() {
    const list = saved(), b = draft?.build, live = running();
    const palettes = (S().palettes || []).filter(p => p?.name);
    const opts = (rows, now) => rows.map(([v, t]) => `<option value="${esc(v)}"${String(v) === String(now ?? "") ? " selected" : ""}>${esc(t)}</option>`).join("");
    const uses = now => opts([["", "a level"], ...palettes.map(p => [p.name, `${p.category === "Preset" ? "Preset" : p.category || "Palette"}: ${p.name}`]), ...(now && !palettes.some(p => p.name === now) ? [[now, `${now} (deleted)`]] : [])], now);
    const n = (key, label, value, unit = "s", w = 74, extra = "") => `<label>${label}<span class="eb-u"><input class="tl-in" type="number" step="any" min="0" data-eb="${key}" value="${esc(value)}" style="width:${w}px" ${extra}>${unit}</span></label>`;
    const sel = (key, label, rows, now) => `<label>${label}<select class="tl-in" data-eb="${key}">${opts(rows, now)}</select></label>`;
    const btn = (a, text, kind = "secondary", extra = "") => `<button type="button" class="btn-${kind}" data-eba="${a}" ${extra}>${text}</button>`;
    let what = "";
    if (b?.kind === "actions") what = `<p class="tl-note">Every light goes through this list, then round again. Each line is where to go, how long it takes, and how long it stays.</p>
      <div class="tl-scroll"><table class="tl-table"><thead><tr><th></th><th>Go to</th><th>Level %</th><th>Takes (s)</th><th>Stays (s)</th><th></th></tr></thead><tbody>${b.actions.map((a, i) => `<tr><td><b>${i + 1}</b></td>
        <td><select class="tl-in" data-eb="actions.${i}.use" style="max-width:230px">${uses(a.use)}</select></td><td>${a.use ? "" : `<input class="tl-in" type="number" min="0" max="100" data-eb="actions.${i}.level" value="${esc(a.level)}" style="width:68px">`}</td>
        <td><input class="tl-in" type="number" step="any" min="0" data-eb="actions.${i}.time" value="${esc(a.time)}" style="width:68px"></td><td><input class="tl-in" type="number" step="any" min="0" data-eb="actions.${i}.stay" value="${esc(a.stay)}" style="width:68px"></td>
        <td class="tl-btns">${btn(`del:${i}`, "×", "secondary", b.actions.length < 2 ? "disabled" : 'title="Remove this line"')}</td></tr>`).join("")}</tbody></table></div><div class="tl-row">${btn("add", "＋ Add a line")}</div>`;
    if (b?.kind === "steps") what = `<p class="tl-note">Lights take turns: on, stay, off.</p><div class="tl-form">${n("step", "Next one after", b.step)}${n("up", "Fades up in", b.up)}${n("stay", "Stays on", b.stay)}${n("down", "Fades out in", b.down)}${n("on", "On at", b.on, "%")}${n("off", "Off at", b.off, "%")}
      <label>In this look<select class="tl-in" data-eb="onUse" style="max-width:230px"><option value="">as they are</option>${opts(palettes.map(p => [p.name, p.name]), b.onUse)}</select></label></div>`;
    if (b?.kind === "wave") what = `<p class="tl-note">One thing about the lights goes up and down.</p><div class="tl-form">${sel("param", "What", Object.entries(PARAMS), b.param)}${sel("shape", "How", Object.entries(SHAPES).map(([k, v]) => [k, v[0]]), b.shape)}${n("time", "Once every", b.time)}
      ${b.param === "intensity" ? `${n("low", "Lowest", b.low, "%")}${n("high", "Highest", b.high, "%")}` : n("size", b.param === "hue" ? "How far round the colours" : "How far each way", b.size, "%")}</div>`;
    const lights = draft ? draft.lights.map(id => (S().fixtures || []).find(f => String(f.id) === String(id))?.fixtureNumber).filter(x => x != null) : [];
    return `<style>.eb-u{display:flex;align-items:center;gap:6px}.eb-kinds{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:10px}#toolsBody .eb-kinds button{height:auto;min-height:64px;padding:10px 13px;text-align:left;white-space:normal;line-height:1.4}.eb-kinds b{display:block;font-size:13.5px}.eb-kinds span{color:#9aa8a5;font-weight:400}.eb-dots{display:flex;gap:4px;height:26px}.eb-dots i{flex:1;max-width:34px;border-radius:4px;background:#ffe7b0;opacity:.06}</style>
      <section class="tl-box"><h4>Make a new one</h4><div class="eb-kinds">
        <button type="button" class="btn-secondary" data-eba="new:actions"><b>Go through a list</b><span>Colours, positions or levels, one after another</span></button>
        <button type="button" class="btn-secondary" data-eba="new:steps"><b>Take turns</b><span>A chase, with its own fade up and fade out</span></button>
        <button type="button" class="btn-secondary" data-eba="new:wave"><b>Go up and down</b><span>Level, movement, zoom or colour, as a wave</span></button></div>
        <div class="tl-row"><span class="tl-note">Or start from:</span>${readyMade.map(([name], i) => btn(`ready:${i}`, esc(name))).join("")}</div></section>
      ${list.length ? `<div class="tl-row">${list.map(e => `<button type="button" class="btn-secondary${e.name === open ? " on" : ""}" data-ebopen="${esc(e.name)}">${esc(e.name)}</button>`).join("")}</div>` : ""}
      ${b ? `<section class="tl-box"><div class="tl-form"><label>Name<input class="tl-in" data-eb="name" value="${esc(draft.name)}" style="width:210px"></label>
        <label>Lights, in order<span class="eb-u"><b class="${lights.length ? "tl-on" : ""}">${lights.length ? esc(lights.length > 14 ? `${lights.slice(0, 13).join(", ")}… (${lights.length})` : lights.join(", ")) : "none yet"}</b>${btn("lights", "Use selected lights")}</span></label></div>
        <div class="eb-dots" id="ebDots" aria-hidden="true">${lights.slice(0, 40).map(() => "<i></i>").join("")}</div>
        ${what}
        <h4>How it runs across the lights</h4><div class="tl-form">${b.kind === "steps" ? "" : n("spread", "Spread out", b.spread, "%")}${n("group", "Lights at once", b.group, "")}
        ${sel("direction", "Direction", [["forward", "first to last"], ["backward", "last to first"], ["bounce", "there and back"], ["random", "mixed up"]], b.direction)}${n("runs", "Times round (0 = forever)", b.runs, "")}${n("entry", "Fades in over", b.entry)}
        <label>Speed<select class="tl-in" data-eb="beats">${opts([[0, "as set above"], [0.5, "½ beat a turn"], [1, "1 beat a turn"], [2, "2 beats a turn"], [4, "1 bar a turn"], [8, "2 bars a turn"], [16, "4 bars a turn"]], draft.beats)}</select></label>
        <label class="tick"><input type="checkbox" data-eb="wings"${b.wings ? " checked" : ""}> Both sides match</label></div>
        <div class="tl-row">${live ? btn("stop", "■ Stop") : btn("run", "▶ Try it", "primary")}${btn("save", "Save", live ? "primary" : "secondary")}${open ? btn("delete", "Delete") : ""}<span class="tl-note">${live ? "It's running: change anything and watch." : ""}</span></div></section>` : ""}`;
  }

  // The dots: the timing without needing any lights on.
  setInterval(() => {
    const el = document.getElementById("ebDots");
    if (!el || !draft || !el.offsetParent) return;
    const b = draft.build, n = Math.max(1, draft.lights.length), e = running(), t = e ? (performance.now() - e.started) / 1000 : performance.now() / 1000;
    [...el.children].forEach((dot, i) => {
      const r = at({ ...b, runs: 0 }, i, n, t), lvl = k => (b.actions?.[k]?.use ? 100 * (k + 1) / b.actions.length : num(b.actions?.[k]?.level, 100));
      const v = b.kind === "steps" ? r.on : b.kind === "wave" ? r.v : (lvl(r.from) + (lvl(r.to) - lvl(r.from)) * r.p) / 100;
      dot.style.opacity = String(0.06 + 0.94 * Math.max(0, Math.min(1, v)));
    });
  }, 50);

  document.addEventListener("change", e => {
    const key = e.target.dataset?.eb;
    if (!key || !draft) return;
    const v = e.target.type === "checkbox" ? e.target.checked : e.target.value, wasRunning = running();
    if (key === "name") {
      const name = v.trim();
      if (!name || (name !== open && S().savedEffects?.[name])) { say(name ? `There's already an effect called “${name}”` : "Give it a name", "warn"); return redraw(); }
      if (wasRunning) wasRunning.name = name;
      draft.name = name;
    } else if (key === "beats") { draft.beats = Number(v); if (wasRunning) run(true); }
    else {
      const path = key.split("."), last = path.pop(), at_ = path.reduce((o, k) => o[k], draft.build);
      if (e.target.type === "number") { if (v === "" || !(Number(v) >= 0)) { say("A number, 0 or more", "warn"); return redraw(); } at_[last] = Number(v); } else at_[last] = v;
      if (wasRunning) run();
    }
    setTimeout(redraw, 0);
  });
  document.addEventListener("click", e => {
    const o = e.target.closest?.("#toolsBody [data-ebopen]"), a = e.target.closest?.("#toolsBody [data-eba]")?.dataset.eba;
    if (o) return choose(o.dataset.ebopen);
    if (!a) return;
    const [what, arg] = a.split(":");
    if (what === "new") begin({ actions: "My sequence", steps: "My chase", wave: "My wave" }[arg], blank(arg));
    else if (what === "ready") begin(...readyMade[Number(arg)]);
    else if (what === "lights") { draft.lights = selected(); if (!draft.lights.length) say("Select some lights first (Live Control, or the command line)", "warn"); if (running()) run(true); redraw(); }
    else if (what === "add") { draft.build.actions.push({ ...clone(draft.build.actions[draft.build.actions.length - 1]) }); if (running()) run(); redraw(); }
    else if (what === "del") { draft.build.actions.splice(Number(arg), 1); if (running()) run(); redraw(); }
    else if (what === "run") run(true);
    else if (what === "stop") { const r = running(); if (r) window.stopEffectById(r.id); redraw(); }
    else if (what === "save") store();
    else if (what === "delete") {
      const name = open;
      window.LXAsk?.(`Delete “${name}”?`, [], { ok: "Delete", safe: true, message: "Cues that already use it keep their own copy." }).then(yes => {
        if (!yes) return;
        const r = running(); if (r) window.stopEffectById(r.id);
        delete S().savedEffects[name]; draft = null; open = null; window.renderEffectsList?.(); redraw();
      });
    }
  });
  window.addEventListener("lx-show-file", () => { open = null; draft = null; });
  window.LXTools?.add("builder", "Effect builder", html);
  window.LXCommands.use("effect-builder", previous => function (raw) {
    if (!/^(?:effect builder|build effect)$/i.test(String(raw ?? "").trim())) return previous.apply(this, arguments);
    window.LXTools?.show("builder");
    return true;
  });

  window.LXEffectBuilder = Object.freeze({ at, length, blank, begin, choose, run, store, draft: () => draft });
})();
