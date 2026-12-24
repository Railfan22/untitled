"use strict";

/*
 * Faders: a page of big touch-friendly faders for running the show by
 * hand, on four pages of ten.
 *
 *   Group     brings that group's lights up to the fader's level. Brighter
 *             wins: a light already higher from a cue or the programmer
 *             stays where it is (like a submaster).
 *   Effect    a saved effect runs while the fader is up.
 *   Chase     a chase runs while the fader is up.
 *   Grand     the grand master: everything's intensity scaled by it.
 *   Fixture   one light's intensity (brighter wins, like a group).
 *   Parameter one or more lights' pan, tilt, zoom, colour… set straight from
 *             the fader, like moving it on the Control Deck (records into cues).
 *   DMX       one DMX channel (universe/address) to at least the fader's level.
 *   Palette   a palette or preset, faded in over the show: its levels follow
 *             the fader (brighter wins), its colour, position… cross to it.
 *   Cue list  a cue list other than the main one: up starts it, the fader is
 *             its master, down to 0 releases it (js/cue-lists.js).
 *   Limit     the most a group can be: at 60% nothing takes those lights
 *             past 60% of their level (an Eos inhibitive submaster).
 *   Speed     how fast cues run: half way is normal (js/playback-master.js).
 *   Manual    crossfades into the next cue by hand (js/manual-fade.js).
 *   "Fill with fixtures" puts lights 1, 2, 3… on a page, a fader each.
 *
 * Every fader has a Flash button underneath: full while you hold it.
 * Faders don't record into cues; what they're set to is saved with the
 * show (State.faders). Tap an empty fader (or hold one) to set it up.
 *
 *   fader 3 at 80 time 5     moves a fader by itself
 *   fader 3 flash 0.5 2 1    its flash fades up, stays, fades out by itself
 *                            (fader 3 flash 0.5 0.5: up and down, held as long as you hold it)
 *   fader 3 solo on          its flash takes every other light out
 *
 * js/dmx.js asks LXFaders.levelFor(fixtureId) and LXFaders.grand().
 */
(function () {
  if (window.LXFaders) return;
  const PAGES = 4, PER_PAGE = 10, ON = 5; // effect/chase faders run above 5%
  const S = () => window.State || {};
  const $ = id => document.getElementById(id);
  const esc = v => String(v ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  let page = 0;
  const flashing = new Set(); // "page:index" held down now
  const running = new Map();  // "page:index" -> what it started

  function data() {
    const s = S();
    if (!s.faders || !Array.isArray(s.faders.pages)) s.faders = { pages: [], grand: 100 };
    for (let p = 0; p < PAGES; p++) {
      s.faders.pages[p] ||= [];
      for (let i = 0; i < PER_PAGE; i++) s.faders.pages[p][i] ||= { type: "", level: 0 };
    }
    if (!Number.isFinite(Number(s.faders.grand))) s.faders.grand = 100;
    return s.faders;
  }
  const slot = (p, i) => data().pages[p][i];

  // How far each flash is up, 0-1: straight to 1, or over the fader's own times.
  const rising = new Map(); // "page:index" -> { p, up, hold, down, held, at }
  const flashLevel = key => (rising.has(key) ? rising.get(key).p : flashing.has(key) ? 1 : 0);
  let ticking = false;
  function tickFlashes() {
    if (ticking) return;
    ticking = true;
    let was = performance.now();
    const step = now => {
      const dt = Math.max(0, now - was); was = Math.max(was, now);
      rising.forEach((r, key) => {
        if (r.held || (r.hold != null && !r.reached)) { r.p = r.up > 0 ? Math.min(1, r.p + dt / r.up) : 1; if (r.p >= 1 && !r.reached) { r.reached = true; r.at = now; } }
        if (r.hold != null && r.reached && now - r.at >= r.hold) r.held = false;
        if (!r.held && (r.hold == null || (r.reached && now - r.at >= r.hold))) {
          r.p = r.down > 0 ? Math.max(0, r.p - dt / r.down) : 0;
          if (r.p <= 0) { rising.delete(key); flashing.delete(key); const [p, i] = key.split(":").map(Number); sync(p, i); }
        }
      });
      output();
      if (rising.size) window.LXClock.frame(step); else ticking = false;
    };
    window.LXClock.frame(step);
  }
  // A flash with solo on: everything it doesn't light goes out with it.
  let solo = null; // { keep: Set(ids), p }
  const soloFor = id => (!solo || S().emergency || solo.keep.has(id) ? 1 : 1 - solo.p);
  const fixtureNumbered = n => (S().fixtures || []).find(f => Number(f?.fixtureNumber) === Number(n));
  const defOf = f => (typeof window.getFixtureDefinition === "function" ? window.getFixtureDefinition(f) : window.FixtureLibrary?.[f?.name]) || {};
  // Parameters a fader can drive, and the range of each in the light's state.
  const PARAM_RANGE = { intensity: 100, hue: 360, sat: 100 };
  const PARAM_NAME = { intensity: "Intensity", hue: "Colour (hue)", sat: "Saturation", pan: "Pan", tilt: "Tilt", panf: "Pan fine", tiltf: "Tilt fine", zoom: "Zoom", focus: "Focus", iris: "Iris", frost: "Frost", strobe: "Strobe", gobo: "Gobo 1", gobor: "Gobo 1 rotate", gobo2: "Gobo 2", gobo2r: "Gobo 2 rotate", prism: "Prism", prismr: "Prism rotate", speed: "Speed", effect: "Effect", cto: "CTO", blueMix: "Blue mix", amberMix: "Amber mix", magentaMix: "Magenta mix", rot: "Rotation", macro: "Macro", preset: "Preset", fog: "Fog", haze: "Haze", fana: "Fan", fluid: "Fluid", colmacro: "Colour macro" };
  function paramsOf(fixtures) {
    const keys = new Set(["intensity"]);
    for (const f of fixtures) {
      const map = defOf(f).map || {};
      for (const k of Object.keys(map)) if (PARAM_NAME[k]) keys.add(k);
      if (typeof map.colour === "number" || typeof map.r === "number" || typeof map.cyan === "number") { keys.add("hue"); keys.add("sat"); }
    }
    return [...keys];
  }
  // "1 thru 4", "1,3,5", "2" → fixture numbers.
  function parseNumbers(text) {
    const out = [];
    for (const part of String(text || "").toLowerCase().replace(/\s*(thru|through|>)\s*/g, "-").split(/[\s,+]+/)) {
      const m = /^(\d+)(?:-(\d+))?$/.exec(part);
      if (!m) continue;
      const a = +m[1], b = m[2] ? +m[2] : a;
      for (let n = Math.min(a, b); n <= Math.max(a, b) && out.length < 512; n++) out.push(n);
    }
    return [...new Set(out)];
  }

  // ------------------------------------------------------------ what they do

  function membersOf(group) {
    const fixtures = S().fixtures || [];
    return (group?.members || []).map(v => fixtures.find(f => String(f.id) === String(v) || Number(f.fixtureNumber) === Number(v))).filter(Boolean);
  }
  const groupNamed = name => (S().groups || []).find(g => g?.name === name);

  // The highest group fader (or flash) on each light, 0-1. Rebuilt when a
  // fader moves rather than every DMX frame.
  let levels = new Map(), dmx = new Map(), limits = new Map(), looks = [];
  function rebuild() {
    const next = new Map(), raw = new Map(), most = new Map(), up = [], alone = [];
    const f = data();
    f.pages.forEach((faders, p) => faders.forEach((fd, i) => {
      const own = Math.max(0, Math.min(100, Number(fd.level) || 0)) / 100, flashed = flashLevel(`${p}:${i}`), level = fd.type === "limit" ? own : Math.max(own, flashed);
      if (fd.solo && flashed > 0) alone.push([fd, flashed]);
      if (fd.type === "limit") { for (const light of membersOf(groupNamed(fd.name))) most.set(light.id, Math.min(most.get(light.id) ?? 1, level)); return; }
      if (!level) return;
      if (fd.type === "palette") { const palette = window.Palettes?.find?.(fd.name); if (palette) up.push({ palette, level }); return; }
      if (fd.type === "dmx") { const key = `${fd.universe}:${fd.address}`; raw.set(key, Math.max(raw.get(key) || 0, Math.round(level * 255))); return; }
      const lights = fd.type === "group" ? membersOf(groupNamed(fd.name)) : fd.type === "fixture" ? [fixtureNumbered(fd.number)].filter(Boolean) : [];
      for (const light of lights) next.set(light.id, Math.max(next.get(light.id) || 0, level));
    }));
    levels = next; dmx = raw; limits = most; looks = up;
    solo = alone.length ? { keep: new Set(alone.flatMap(([fd]) => lightsOf(fd))), p: Math.max(...alone.map(([, p]) => p)) } : null;
  }
  const lightsOf = fd => (fd.type === "palette" ? window.Palettes?.find?.(fd.name)?.fixtures || [] : fd.type === "group" ? membersOf(groupNamed(fd.name)).map(l => l.id) : fd.type === "fixture" ? [fixtureNumbered(fd.number)?.id] : fd.type === "effect" ? (S().savedEffects?.[fd.name]?.fixtureIds || []) : fd.type === "list" ? (window.LXCueLists?.byNumber(fd.number)?.cues || []).flatMap(c => (c.fixtureStates || []).map(e => e[0])) : []);
  const limitFor = id => (S().emergency ? 1 : limits.get(id) ?? 1);
  // Palette faders, as a layer over the show (js/output-layers.js).
  function lookLayer(edit, now, mix) {
    for (const { palette, level } of looks) for (const id of palette.fixtures || []) {
      const values = window.Palettes.valuesFor(palette, id), state = values && now(id) && edit(id);
      if (!state) continue;
      const dark = !(Number(state.intensity) > 0);
      for (const [key, value] of Object.entries(values)) {
        if (key === "intensity") state.intensity = Math.max(Number(state.intensity) || 0, value * level);
        else state[key] = mix(state[key], value, dark ? 1 : level);
      }
    }
  }
  const levelFor = id => levels.get(id) || 0;
  const dmxLevels = () => dmx;

  // A parameter fader writes the lights' own state, like the Control Deck.
  const applyParam = (fd, percent) => window.LXStage.run(() => applyParamNow(fd, percent));
  function applyParamNow(fd, percent) {
    const range = PARAM_RANGE[fd.attr] || 255;
    const value = Math.round(Math.max(0, Math.min(100, percent)) / 100 * range);
    for (const n of fd.fixtures || []) {
      const f = fixtureNumbered(n);
      if (!f) continue;
      const st = typeof window.ensureFixtureState === "function" ? window.ensureFixtureState(f.id) : S().fixtureStates?.get(f.id);
      if (!st) continue;
      st[fd.attr] = value;
      if (fd.attr === "hue" && Number(st.sat) < 5) st.sat = 100; // a hue on white shows nothing
      Object.assign(st, window.withCMY?.(f.id, st, { [fd.attr]: value }));
    }
  }
  const grand = () => Math.max(0, Math.min(100, Number(data().grand) || 0)) / 100;

  // Effects and chases run while their fader is up (or flashed).
  function sync(p, i) {
    const fd = slot(p, i), key = `${p}:${i}`;
    if (fd.type === "list") {
      const list = window.LXCueLists?.byNumber(fd.number);
      if (!list) return;
      const level = Math.max(flashLevel(key) * 100, Number(fd.level) || 0), on = window.LXCueLists.active(list) >= 0;
      if (level > 0) { list.level = level; if (!on) window.listTransport(fd.number, "go"); }
      else if (on) window.listTransport(fd.number, "release");
      return;
    }
    const want = (flashing.has(key) || Number(fd.level) > ON) && (fd.type === "effect" || fd.type === "chase");
    const now = running.get(key);
    if (want && !now) {
      if (fd.type === "effect") window.applySavedEffect?.(fd.name);
      if (fd.type === "chase") { const index = (S().chases || []).findIndex(c => c?.name === fd.name); if (index >= 0) window.startChase?.(index); }
      running.set(key, fd.type);
    } else if (!want && now) {
      if (now === "effect") window.stopEffectById?.(fd.name, true);
      if (now === "chase") window.stopChase?.(false);
      running.delete(key);
    }
  }

  function output() {
    rebuild();
    window.updateDMX?.();
    window.sendToVisualizer?.();
  }

  // ---------------------------------------------------------------------- UI

  function labelOf(fd) {
    if (fd.type === "group") return fd.name;
    if (fd.type === "fixture") {
      const f = fixtureNumbered(fd.number);
      if (!f) return `${fd.number} (not patched)`;
      const model = String(defOf(f).photometrics?.model || "");
      return `${fd.number} ${(model && !/^unknown$/i.test(model) ? model : f.name).replace(/\s*\([^)]*\)\s*$/, "")}`;
    }
    if (fd.type === "param") return `${fd.label || fd.fixtures?.join(",")} ${PARAM_NAME[fd.attr] || fd.attr}`;
    if (fd.type === "dmx") return `DMX ${fd.universe}/${fd.address}`;
    if (fd.type === "effect") return `FX ${fd.name}`;
    if (fd.type === "chase") return `Chase ${fd.name}`;
    if (fd.type === "grand") return "Grand master";
    if (fd.type === "manual") return "Manual crossfade";
    if (fd.type === "rate") return "Cue speed";
    if (fd.type === "palette") return fd.name;
    if (fd.type === "limit") return `Limit ${fd.name}`;
    if (fd.type === "list") return `List ${fd.number} ${window.LXCueLists?.byNumber(fd.number)?.name || ""}`;
    return "";
  }

  function render() {
    const host = $("fadersBank");
    if (!host) return;
    const f = data();
    $("fadersPages").innerHTML = Array.from({ length: PAGES }, (_, p) => `<button type="button" class="fd-page${p === page ? " on" : ""}" data-page="${p}">Page ${p + 1}</button>`).join("") + `<button type="button" class="fd-page fd-fillbtn" data-fill>Fill with fixtures…</button>`;
    host.innerHTML = f.pages[page].map((fd, i) => {
      const lvl = fd.type === "grand" ? Number(f.grand) : Number(fd.level) || 0;
      const empty = !fd.type;
      const missing = (fd.type === "fixture" && !fixtureNumbered(fd.number)) || (fd.type === "param" && !(fd.fixtures || []).some(fixtureNumbered)) || ((fd.type === "group" || fd.type === "limit") && !groupNamed(fd.name)) || (fd.type === "palette" && !window.Palettes?.find?.(fd.name)) || (fd.type === "list" && !window.LXCueLists?.byNumber(fd.number)) || (fd.type === "effect" && !S().savedEffects?.[fd.name]) || (fd.type === "chase" && !(S().chases || []).some(c => c?.name === fd.name));
      return `<div class="fd${empty ? " empty" : ""}${missing ? " missing" : ""} fd-${fd.type || "none"}" data-i="${i}">
        <div class="fd-num">${page * PER_PAGE + i + 1}</div>
        <div class="fd-val">${empty ? "" : `${Math.round(lvl)}%`}</div>
        <div class="fd-track" data-track="${i}">${empty ? `<span class="fd-add">＋<small>Assign</small></span>` : `<div class="fd-fill" style="height:${lvl}%"></div><div class="fd-knob" style="bottom:calc((100% - 28px) * ${lvl / 100})"></div>`}</div>
        <button type="button" class="fd-name" data-assign="${i}" title="${esc(missing ? "Not in this show any more — tap to change" : "Tap to change")}">${esc(labelOf(fd) || "—")}</button>
        <button type="button" class="fd-flash" data-flash="${i}"${empty || ["limit", "manual", "rate"].includes(fd.type) ? " disabled" : ""}${fd.flash ? ` title="Up ${fd.flash.up} s${fd.flash.hold != null ? `, stays ${fd.flash.hold} s` : ""}, out ${fd.flash.down} s"` : ""}>${fd.type === "grand" ? "Black" : fd.solo ? "Solo" : "Flash"}</button>
      </div>`;
    }).join("");
  }

  function setLevel(i, value, final = false, p = page) {
    const fd = slot(p, i);
    if (!fd.type) return;
    const v = Math.max(0, Math.min(100, Math.round(value)));
    if (!moving.get(`${p}:${i}`)?.own) moving.delete(`${p}:${i}`); // taken by hand
    if (fd.type === "grand") data().grand = v; else fd.level = v;
    if (fd.type === "param") applyParam(fd, v);
    if (fd.type === "manual") window.LXManual?.move(v / 100);
    if (fd.type === "rate") window.LXPace?.setRate(rateAt(v), true);
    const el = p === page ? document.querySelector(`.fd[data-i="${i}"]`) : null;
    if (el) {
      el.querySelector(".fd-val").textContent = `${v}%`;
      el.querySelector(".fd-fill")?.style.setProperty("height", `${v}%`);
      el.querySelector(".fd-knob")?.style.setProperty("bottom", `calc((100% - 28px) * ${v / 100})`);
    }
    sync(p, i);
    output();
    if (final && fd.type === "param") window.renderDynamicControls?.();
  }

  // Down a quarter speed, half way normal, up four times. (A little way either side of half is normal too.)
  const rateAt = v => (Math.abs(v - 50) <= 2 ? 100 : Math.round(100 * 4 ** ((v - 50) / 50)));

  // A fader that moves by itself: fader 3 at 80 time 5.
  const moving = new Map();
  function glide(p, i, to, ms) {
    const fd = slot(p, i), key = `${p}:${i}`, from = fd.type === "grand" ? Number(data().grand) : Number(fd.level) || 0, start = performance.now(), mine = {};
    moving.set(key, mine);
    if (!(ms > 0)) { moving.delete(key); return setLevel(i, to, true, p); }
    let last = null;
    const step = now => {
      if (moving.get(key) !== mine || !fd.type) return;
      const x = Math.min(1, Math.max(0, now - start) / ms), v = Math.round(from + (to - from) * x);
      if (v !== last) { last = v; mine.own = true; setLevel(i, v, x >= 1, p); mine.own = false; }
      if (x < 1) window.LXClock.frame(step); else moving.delete(key);
    };
    step(start);
  }

  function command(raw) {
    const c = String(raw ?? "").trim().toLowerCase().replace(/\s+/g, " "), m = c.match(/^fader (\d+)(?: (.+))?$/), log = (t, l = "ok") => (window.log?.(t, l), true);
    if (!m) return false;
    const n = Number(m[1]), p = Math.floor((n - 1) / PER_PAGE), i = (n - 1) % PER_PAGE, what = m[2] || "";
    if (!(n >= 1 && n <= PAGES * PER_PAGE)) return log(`Faders are 1 to ${PAGES * PER_PAGE}`, "warn");
    const fd = slot(p, i);
    if (!fd.type) return log(`Fader ${n} has nothing on it. Tap it on the Faders page to set it up`, "warn");
    let r;
    if ((r = what.match(/^(?:(?:at|@) )?(\d+(?:\.\d+)?%?|full|out)(?: (?:time|in) (\d*\.?\d+))?$/))) {
      const to = r[1] === "full" ? 100 : r[1] === "out" ? 0 : Math.min(100, parseFloat(r[1]));
      glide(p, i, to, Number(r[2] || 0) * 1000);
      return log(`Fader ${n} (${labelOf(fd)}) to ${to}%${r[2] ? ` over ${r[2]} s` : ""}`);
    }
    if ((r = what.match(/^flash(?: (off|normal)|((?: \d*\.?\d+){1,3}))$/))) {
      if (r[1]) { delete fd.flash; render(); return log(`Fader ${n}: its flash is instant again`); }
      const t = r[2].trim().split(" ").map(Number), hold = t.length === 3 ? t[1] : null, down = t.length > 1 ? t[t.length - 1] : t[0];
      if (["grand", "param", "limit", "manual", "rate", "chase"].includes(fd.type)) return log(`A ${labelOf(fd)} fader's flash can't have times`, "warn");
      fd.flash = { up: t[0], ...(hold != null ? { hold } : {}), down };
      render();
      return log(`Fader ${n}: flash fades up in ${t[0]} s${hold != null ? `, stays ${hold} s` : ""}, and out in ${down} s`);
    }
    if ((r = what.match(/^solo (on|off)$/))) {
      if (!["group", "fixture", "palette", "effect", "list"].includes(fd.type)) return log("Solo is for faders that bring up lights", "warn");
      if (r[1] === "on") fd.solo = true; else delete fd.solo;
      render(); output();
      return log(r[1] === "on" ? `Fader ${n}: its flash takes every other light out` : `Fader ${n}: solo off`);
    }
    return log("Try: fader 3 at 80 time 5, fader 3 flash 0.5 2 1, or fader 3 solo on", "warn");
  }
  window.LXCommands?.use("faders", previous => function (raw) { return command(raw) ? true : previous.apply(this, arguments); });

  // Flash (and Black on the grand master): on while held.
  const held = new Map();
  function flash(p, i, down) {
    const fd = slot(p, i), key = `${p}:${i}`;
    if (!fd.type) return;
    if (down) {
      if (fd.type === "grand") { held.set(key, data().grand); data().grand = 0; }
      else if (fd.type === "param") { held.set(key, fd.level); applyParam(fd, 100); }
      else {
        flashing.add(key);
        if (fd.flash) {
          const t = fd.flash;
          rising.set(key, { p: rising.get(key)?.p || 0, up: t.up * 1000, down: t.down * 1000, hold: t.hold != null ? t.hold * 1000 : null, held: true, reached: false });
          tickFlashes();
        }
      }
    } else {
      if (fd.type === "grand") data().grand = held.get(key) ?? data().grand;
      else if (fd.type === "param") applyParam(fd, held.get(key) ?? fd.level);
      else if (rising.has(key)) { const r = rising.get(key); if (r.hold == null) r.held = false; }
      else flashing.delete(key);
      held.delete(key);
    }
    sync(p, i); output();
  }

  async function assign(i) {
    const s = S(), fd = slot(page, i);
    const fixtures = (s.fixtures || []).filter(f => Number.isFinite(Number(f?.fixtureNumber))).sort((a, b) => a.fixtureNumber - b.fixtureNumber);
    const options = [["", "— Nothing (clear) —"], ["grand:", "Grand master"], ["param:", "A parameter of some lights (pan, tilt, zoom, colour…)…"], ["dmx:", "A DMX channel…"], ["manual:", "Manual crossfade into the next cue"], ["rate:", "How fast cues run (half way is normal)"],
      ...fixtures.map(f => [`fixture:${f.fixtureNumber}`, `Fixture ${f.fixtureNumber}: ${f.name}`]),
      ...(s.groups || []).filter(g => g?.name).map(g => [`group:${g.name}`, `Group: ${g.name}`]),
      ...(s.groups || []).filter(g => g?.name).map(g => [`limit:${g.name}`, `Limit (the most it can be): ${g.name}`]),
      ...(s.palettes || []).filter(p => p?.name).map(p => [`palette:${p.name}`, `${p.category === "Preset" ? "Preset" : "Palette"}: ${p.name}`]),
      ...(s.cueLists || []).map(l => [`list:${l.number}`, `Cue list ${l.number}: ${l.name}`]),
      ...Object.keys(s.savedEffects || {}).map(n => [`effect:${n}`, `Effect: ${n}`]),
      ...(s.chases || []).filter(c => c?.name).map(c => [`chase:${c.name}`, `Chase: ${c.name}`])];
    const now = ["fixture", "list"].includes(fd.type) ? `${fd.type}:${fd.number}` : fd.type === "param" ? "param:" : fd.type === "dmx" ? "dmx:" : fd.type ? `${fd.type}:${fd.name || ""}` : "";
    const r = await window.LXAsk?.(`Fader ${page * PER_PAGE + i + 1}`, [{ key: "what", label: "Controls", type: "select", value: now, options }], { ok: "Set", message: options.length <= 2 ? "Make groups, effects or chases first and they'll be listed here." : "" });
    if (!r) return;
    const [type, ...rest] = String(r.what || "").split(":");
    let next = { type, name: rest.join(":"), level: 0 };
    if (type === "fixture" || type === "list") next = { type, number: Number(rest[0]), level: 0 };
    if (type === "limit") next.level = 100; // no limit until it's brought down
    if (type === "rate") { next.level = 50; window.LXPace?.setRate(100, true); }
    if (type === "param") {
      const which = await window.LXAsk?.(`Fader ${page * PER_PAGE + i + 1}: which lights`, [{ key: "lights", label: "Fixture numbers (e.g. 5, or 1 thru 4, or 1,3,5)", value: fd.type === "param" ? (fd.label || fd.fixtures.join(",")) : "" }], { ok: "Next" });
      const numbers = parseNumbers(which?.lights);
      if (!which || !numbers.length) return;
      const lights = numbers.map(fixtureNumbered).filter(Boolean);
      if (!lights.length) { window.log?.(`No patched fixture ${which.lights}`, "warn"); return; }
      const attrs = paramsOf(lights);
      const what = await window.LXAsk?.(`Fader ${page * PER_PAGE + i + 1}: which parameter`, [{ key: "attr", label: `On ${which.lights}`, type: "select", value: fd.attr || attrs[0], options: attrs.map(a => [a, PARAM_NAME[a] || a]) }], { ok: "Set" });
      if (!what) return;
      next = { type, fixtures: numbers, label: String(which.lights).trim(), attr: what.attr, level: 0 };
    }
    if (type === "dmx") {
      const at = await window.LXAsk?.(`Fader ${page * PER_PAGE + i + 1}: DMX channel`, [{ key: "universe", label: "Universe", value: fd.universe || 1, type: "number" }, { key: "address", label: "Address (1-512)", value: fd.address || 1, type: "number" }], { ok: "Set" });
      if (!at) return;
      next = { type, universe: Math.max(1, Math.round(Number(at.universe) || 1)), address: Math.max(1, Math.min(512, Math.round(Number(at.address) || 1))), level: 0 };
    }
    // Whatever it ran before stops first.
    fd.level = 0; sync(page, i);
    for (const k of Object.keys(fd)) delete fd[k];
    Object.assign(fd, type ? next : { type: "", level: 0 });
    render(); output();
  }

  // FLX-style: a fader per light, numbered on from the one asked.
  async function fillWithFixtures() {
    const fixtures = (S().fixtures || []).filter(f => Number.isFinite(Number(f?.fixtureNumber))).sort((a, b) => a.fixtureNumber - b.fixtureNumber);
    if (!fixtures.length) { window.log?.("Patch some lights first", "warn"); return; }
    const r = await window.LXAsk?.(`Fill page ${page + 1} with fixtures`, [{ key: "from", label: "Starting at fixture", value: fixtures[0].fixtureNumber, type: "number" }], { ok: "Fill", message: `A fader each for ${PER_PAGE} lights, from that number on. Faders already set up on this page are replaced.` });
    if (!r) return;
    const from = Number(r.from) || 1;
    const list = fixtures.filter(f => f.fixtureNumber >= from).slice(0, PER_PAGE);
    data().pages[page].forEach((fd, i) => {
      fd.level = 0; sync(page, i);
      for (const k of Object.keys(fd)) delete fd[k];
      Object.assign(fd, list[i] ? { type: "fixture", number: list[i].fixtureNumber, level: 0 } : { type: "", level: 0 });
    });
    render(); output();
  }

  // The command line's suggestions sit over the bottom of the page while it
  // has the focus; touching a fader is done with typing.
  const leaveTyping = () => { const a = document.activeElement; if (a && /^(INPUT|TEXTAREA)$/.test(a.tagName)) a.blur(); };

  function wire(host) {
    host.addEventListener("pointerdown", leaveTyping, true);
    // Drag anywhere on a fader's track: it follows the finger (or mouse).
    host.addEventListener("pointerdown", e => {
      const track = e.target.closest("[data-track]");
      if (!track) return;
      const i = Number(track.dataset.track);
      if (!slot(page, i).type) { assign(i); return; }
      e.preventDefault();
      track.setPointerCapture(e.pointerId);
      const at = ev => { const r = track.getBoundingClientRect(); return (1 - (ev.clientY - r.top) / r.height) * 100; };
      setLevel(i, at(e));
      const move = ev => setLevel(i, at(ev));
      const up = ev => { setLevel(i, at(ev), true); track.removeEventListener("pointermove", move); track.removeEventListener("pointerup", up); track.removeEventListener("pointercancel", up); };
      track.addEventListener("pointermove", move);
      track.addEventListener("pointerup", up);
      track.addEventListener("pointercancel", up);
    });
    // Flash: full while held (Black on the grand master: everything out).
    host.addEventListener("pointerdown", e => {
      const b = e.target.closest("[data-flash]");
      if (!b || b.disabled) return;
      e.preventDefault();
      const i = Number(b.dataset.flash), key = `${page}:${i}`, fd = slot(page, i);
      b.setPointerCapture(e.pointerId);
      b.classList.add("down");
      const p = page;
      flash(p, i, true);
      const release = () => {
        b.classList.remove("down");
        flash(p, i, false);
        b.removeEventListener("pointerup", release); b.removeEventListener("pointercancel", release);
      };
      b.addEventListener("pointerup", release);
      b.addEventListener("pointercancel", release);
    });
    host.addEventListener("click", e => { const b = e.target.closest("[data-assign]"); if (b) assign(Number(b.dataset.assign)); });
    host.addEventListener("contextmenu", e => { const f = e.target.closest(".fd"); if (!f) return; e.preventDefault(); assign(Number(f.dataset.i)); });
  }

  function styles() {
    if ($("fadersStyles")) return;
    const st = document.createElement("style");
    st.id = "fadersStyles";
    st.textContent = `
      #page-faders.active{display:flex;flex-direction:column;min-height:0}
      #page-faders .panel{flex:1;min-height:0;display:flex;flex-direction:column}
      #page-faders .panel-body{flex:1;min-height:0;display:flex;flex-direction:column;gap:10px;overflow:auto}
      .fd-pages{display:flex;gap:6px;flex-wrap:wrap}
      .fd-page{min-height:40px;padding:0 16px;border:1px solid #26343a;border-radius:8px;background:#10171b;color:#9fb0ac;font-weight:800;cursor:pointer}
      .fd-page.on{border-color:var(--accent,#19d6a3);color:var(--accent,#19d6a3);background:#132024}
      .fd-bank{flex:1;min-height:300px;display:grid;grid-template-columns:repeat(${PER_PAGE},minmax(64px,1fr));gap:8px;overflow-x:auto}
      .fd{display:flex;flex-direction:column;align-items:stretch;gap:6px;min-width:0;padding:8px 6px;border:1px solid #1f2a2f;border-radius:10px;background:#0c1215;user-select:none;-webkit-user-select:none}
      .fd-num{font:800 10px var(--mono,monospace);color:#53615e;text-align:center}
      .fd-val{font:800 14px var(--mono,monospace);color:#edf4f2;text-align:center;min-height:18px}
      .fd-track{position:relative;flex:1;min-height:120px;margin:0 auto;width:56px;border-radius:10px;background:#071012;border:1px solid #1d282c;touch-action:none;cursor:ns-resize;overflow:visible}
      .fd-fill{position:absolute;left:0;right:0;bottom:0;border-radius:9px;background:linear-gradient(180deg,var(--accent,#19d6a3),rgba(25,214,163,.25));opacity:.55;pointer-events:none}
      .fd-knob{position:absolute;left:-6px;right:-6px;height:28px;border-radius:7px;background:#dfe9e6;box-shadow:0 2px 8px rgba(0,0,0,.6),inset 0 -3px 0 rgba(0,0,0,.18);pointer-events:none}
      .fd-add{position:absolute;inset:0;display:grid;place-content:center;text-align:center;color:#3f4d4a;font-size:24px;cursor:pointer}
      .fd-add small{display:block;font-size:10px;font-weight:800;letter-spacing:.06em}
      .fd.empty .fd-track{cursor:pointer;border-style:dashed}
      .fd-name{min-height:38px;padding:4px;border:1px solid #1f2a2f;border-radius:7px;background:#10171b;color:#c6d0ce;font-size:11px;font-weight:800;line-height:1.2;overflow:hidden;text-overflow:ellipsis;cursor:pointer}
      .fd.missing .fd-name{color:#f2b84b;border-color:#5a4520}
      .fd-flash{min-height:52px;border:1px solid #2b383f;border-radius:8px;background:#15201f;color:#c6d0ce;font-weight:900;letter-spacing:.06em;cursor:pointer;touch-action:none}
      .fd-flash.down{background:var(--accent,#19d6a3);color:#061210}
      .fd-grand .fd-fill{background:linear-gradient(180deg,#f2b84b,rgba(242,184,75,.25))}
      .fd-grand .fd-flash.down{background:#ff6b6b}
      .fd-fillbtn{margin-left:auto}
      .fd-param .fd-fill{background:linear-gradient(180deg,#5ca8ff,rgba(92,168,255,.25))}
      .fd-dmx .fd-fill{background:linear-gradient(180deg,#c6d0ce,rgba(198,208,206,.2))}
      .fd-palette .fd-fill{background:linear-gradient(180deg,#ff7ad9,rgba(255,122,217,.25))}
      .fd-list .fd-fill{background:linear-gradient(180deg,#ffb454,rgba(255,180,84,.25))}
      .fd-limit .fd-fill{background:linear-gradient(180deg,#ff6b6b,rgba(255,107,107,.2))}
      .fd-effect .fd-fill,.fd-chase .fd-fill{background:linear-gradient(180deg,#9b7bff,rgba(155,123,255,.25))}
    `;
    document.head.appendChild(st);
  }

  // A Faders page in the sidebar, before Settings.
  function install(tries = 0) {
    const settings = document.querySelector('.nav-link[data-page="settings"]');
    const main = document.querySelector("main.workspace");
    if (!settings || !main) { if (tries < 100) setTimeout(() => install(tries + 1), 200); return; }
    if ($("page-faders")) return;
    styles();
    const pageEl = document.createElement("div");
    pageEl.className = "page";
    pageEl.id = "page-faders";
    pageEl.innerHTML = `<section class="panel" style="height:100%"><div class="panel-header"><div><span class="eyebrow">PLAYBACK</span> Faders</div><span class="panel-meta">GROUPS · PALETTES · CUE LISTS · EFFECTS</span></div><div class="panel-body"><div class="fd-pages" id="fadersPages"></div><div class="fd-bank" id="fadersBank"></div></div></section>`;
    main.appendChild(pageEl);
    const nav = document.createElement("button");
    nav.className = "nav-link";
    nav.dataset.page = "faders";
    nav.title = "Faders";
    nav.innerHTML = `<span class="nav-icon">☰</span><span class="nav-text">Faders</span><b></b>`;
    settings.before(nav);
    nav.addEventListener("click", e => {
      e.preventDefault();
      document.querySelectorAll(".nav-link").forEach(x => x.classList.remove("active"));
      document.querySelectorAll(".page").forEach(x => x.classList.remove("active"));
      nav.classList.add("active");
      pageEl.classList.add("active");
      leaveTyping();
      const title = $("topPageTitle");
      if (title) title.textContent = "FADERS";
      render();
    });
    document.querySelectorAll(".nav-link[data-page]").forEach((b, i) => { const tag = b.querySelector("b"); if (tag) tag.textContent = String(i + 1).padStart(2, "0"); });
    $("fadersPages").addEventListener("click", e => { if (e.target.closest("[data-fill]")) { fillWithFixtures(); return; } const b = e.target.closest("[data-page]"); if (b) { page = Number(b.dataset.page); render(); } });
    wire($("fadersBank"));
    render();
  }

  // A show opened or started: its faders, with nothing running.
  window.addEventListener("lx-show-file", () => {
    running.clear(); flashing.clear(); rising.clear(); moving.clear();
    data().pages.forEach((faders, p) => faders.forEach((_, i) => sync(p, i)));
    output(); render();
  });

  window.LXFaders = {
    levelFor, dmxLevels, limitFor, soloFor, lookLayer, grand, render, refresh: output, data, parseNumbers,
    page: () => page,
    setPage: p => { page = Math.max(0, Math.min(PAGES - 1, Number(p) || 0)); render(); },
    typeOf: n => slot(Math.floor((n - 1) / PER_PAGE), (n - 1) % PER_PAGE)?.type || "",
    set: (i, v) => setLevel(i, v, true),
    // For MIDI and the like: fader n (1-40, across the pages) to a level or
    // flashed; the screen follows.
    setFader: (n, v) => { const p = Math.floor((n - 1) / PER_PAGE), i = (n - 1) % PER_PAGE; if (p >= 0 && p < PAGES) { setLevel(i, v, false, p); if (p === page) render(); } },
    flashFader: (n, down) => { const p = Math.floor((n - 1) / PER_PAGE), i = (n - 1) % PER_PAGE; if (p >= 0 && p < PAGES) flash(p, i, down); },
    setGrand: v => { data().grand = Math.max(0, Math.min(100, Math.round(v))); output(); render(); },
    count: PAGES * PER_PAGE
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => install(), { once: true });
  else install();
})();
