"use strict";

/*
 * How each real light needs driving, kept apart from the show:
 *
 *   flip pan / tilt   it's hung the other way round, so it moves backwards
 *   swap              it's hung on its side: pan and tilt change places
 *   limits            how far it may pan or tilt (never out at the audience)
 *   curve             how its dimmer answers, so different lights fade together
 *   max               the brightest it may go, so mixed lights match
 *   master off        the grand master leaves it alone (a haze machine, a work light)
 *   preheat           a real bulb glows faintly before a cue that needs it
 *   lamp on / off / reset   a moving light's own control channel
 *
 * Stored on the light itself (fixture.rig), so it's saved with the show and
 * goes to a backup desk. Limits are part of what the console thinks the light
 * is doing, so the visualiser shows them. Everything else is only put on the
 * DMX as it leaves (wire()): cues, the deck and the visualiser stay as they
 * were, and only the real light behaves differently.
 *
 *   LXRig.wire(dmx)      the levels to send. The same array if nothing's set.
 *   LXRig.limited(dmx)   just the limits, for the visualiser
 */
(function () {
  if (window.LXRig) return;
  const S = () => window.State || {};
  const say = (m, t = "ok") => (window.log?.(m, t), true);
  const esc = v => String(v ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const fixtures = () => (S().fixtures || []).filter(f => f && f.id != null);
  const defOf = f => window.getFixtureDefinition?.(f) || {};
  const mapOf = f => defOf(f).map || {};
  const has = (map, key) => Number.isInteger(map[key]);

  const CURVES = {
    linear: { name: "Normal", f: p => p },
    soft: { name: "Soft start (LEDs that jump on)", f: p => p * p },
    fast: { name: "Quick start (slow bulbs)", f: p => Math.sqrt(p) },
    s: { name: "S-curve (gentle at both ends)", f: p => p * p * (3 - 2 * p) },
    switch: { name: "On or off (not dimmable)", f: p => (p >= 0.5 ? 1 : 0) }
  };

  // A curve is one of those, or your own points: [[0, 0], [20, 5], [100, 100]].
  function curveOf(rig) {
    const c = rig?.curve;
    if (!Array.isArray(c)) return c && c !== "linear" ? CURVES[c]?.f || null : null;
    return p => {
      const x = p * 100, i = c.findIndex(([at]) => at >= x);
      if (i <= 0) return (i < 0 ? c[c.length - 1] : c[0])[1] / 100;
      const [ax, ay] = c[i - 1], [bx, by] = c[i];
      return (ay + (by - ay) * (x - ax) / (bx - ax)) / 100;
    };
  }
  const topOf = rig => (Number(rig?.max) > 0 && Number(rig.max) < 100 ? Number(rig.max) / 100 : 1);

  // ------------------------------------------------------- on the way out

  const word = (dmx, base, map, k) => (has(map, `${k}f`) ? dmx[base + map[k]] * 256 + dmx[base + map[`${k}f`]] : dmx[base + map[k]] * 257);
  function putWord(dmx, base, map, k, v) {
    v = Math.max(0, Math.min(65535, Math.round(v)));
    if (has(map, `${k}f`)) { dmx[base + map[k]] = v >> 8; dmx[base + map[`${k}f`]] = v & 255; } else dmx[base + map[k]] = Math.round(v / 257);
  }
  const limitOf = (rig, k) => (Array.isArray(rig?.[k]) ? rig[k] : null);
  const isSet = rig => Boolean(rig && Object.keys(rig).length);

  function applyLimits(out, f, map, base) {
    for (const k of ["pan", "tilt"]) {
      const lim = limitOf(f.rig, k);
      if (!lim || !has(map, k)) continue;
      const v = word(out, base, map, k), lo = lim[0] / 100 * 65535, hi = lim[1] / 100 * 65535;
      if (v < lo || v > hi) putWord(out, base, map, k, Math.max(lo, Math.min(hi, v)));
    }
  }
  function limited(dmx) {
    if (!dmx) return dmx;
    let out = null;
    for (const f of fixtures()) {
      if (!limitOf(f.rig, "pan") && !limitOf(f.rig, "tilt")) continue;
      const base = window.getFixtureBaseAddress?.(f);
      if (!(base >= 0)) continue;
      applyLimits(out ||= dmx.slice(), f, mapOf(f), base);
    }
    return out || dmx;
  }

  function wire(dmx) {
    if (!dmx) return dmx;
    let out = null;
    for (const f of fixtures()) {
      const rig = f.rig, job = lamps.get(f.id);
      if (!isSet(rig) && !job) continue;
      const base = window.getFixtureBaseAddress?.(f), map = mapOf(f);
      if (!(base >= 0)) continue;
      out ||= dmx.slice();
      if (isSet(rig)) {
        applyLimits(out, f, map, base);
        const both = has(map, "pan") && has(map, "tilt");
        if (rig.swap && both) {
          const pan = word(out, base, map, "pan"), tilt = word(out, base, map, "tilt");
          putWord(out, base, map, "pan", tilt); putWord(out, base, map, "tilt", pan);
        }
        if (rig.flipPan && has(map, "pan")) putWord(out, base, map, "pan", 65535 - word(out, base, map, "pan"));
        if (rig.flipTilt && has(map, "tilt")) putWord(out, base, map, "tilt", 65535 - word(out, base, map, "tilt"));
        const shape = curveOf(rig), most = topOf(rig);
        if (shape || most < 1) {
          const curve = { f: p => (shape ? shape(p) : p) * most };
          if (has(map, "dimmer")) out[base + map.dimmer] = Math.round(curve.f(out[base + map.dimmer] / 255) * 255);
          else {
            // No dimmer: it dims by its colours, so they all come down together.
            const at = ["r", "g", "b", "w"].filter(k => has(map, k)).map(k => base + map[k]), top = Math.max(0, ...at.map(i => out[i]));
            if (top > 0) { const by = curve.f(top / 255) / (top / 255); at.forEach(i => { out[i] = Math.min(255, Math.round(out[i] * by)); }); }
          }
        }
        if (rig.preheat && has(map, "dimmer") && warm.has(f.id) && !S().blackout) out[base + map.dimmer] = Math.max(out[base + map.dimmer], Math.round(rig.preheat * 2.55));
      }
      if (job) { if (performance.now() < job.until) out[base + job.channel - 1] = job.value; else lamps.delete(f.id); }
    }
    // A DMX address you've parked is exactly what you typed.
    if (out) window.LXLayers?.parkAddresses(out);
    return out || dmx;
  }

  // ------------------------------------------------------------- preheat

  // Lights off now that the next cue brings up.
  const warm = new Set();
  let warmKey = "";
  function findWarm() {
    const s = S(), any = fixtures().some(f => f.rig?.preheat);
    if (!any) { warm.clear(); warmKey = ""; return; }
    let next = window.LXCueList?.next?.();
    if (!Number.isInteger(next)) next = window.peekNextCue?.() ?? -1;
    const cue = s.cues?.[next], key = `${s.currentCue}|${next}|${window.LXFaders?.grand?.()}`;
    if (key === warmKey && Date.now() - findWarm.at < 2000) return;
    warmKey = key; findWarm.at = Date.now();
    warm.clear();
    if (!cue || window.LXFaders?.grand?.() === 0) return;
    const look = window.LXTracking?.look(next).fixtureMap;
    for (const f of fixtures()) if (f.rig?.preheat && Number(look?.get(f.id)?.intensity) > 0) warm.add(f.id);
  }
  findWarm.at = 0;
  setInterval(() => { try { window.LXStage.run(findWarm); } catch (e) { console.warn("[RIG] preheat", e); } }, 250);

  // --------------------------------------------------------------- lamps

  // Every make of light uses its own channel and value for this, so they come
  // from its manual, once per type: State.lampControl[type] = { on, off, reset },
  // each { channel (1 is the light's first), value, seconds }.
  const lamps = new Map(); // light id -> { channel, value, until }
  const JOBS = { on: "Lamp on", off: "Lamp off", reset: "Reset" };
  const control = () => (S().lampControl && typeof S().lampControl === "object" ? S().lampControl : (S().lampControl = {}));
  const typeOf = f => String(f.name || "");
  const channelsOf = f => Number(defOf(f).channels || defOf(f).channelCount) || 1;

  async function lamp(job, ids) {
    const list = fixtures().filter(f => ids.includes(f.id));
    const ready = list.filter(f => control()[typeOf(f)]?.[job]);
    if (!ready.length) {
      say(list.length ? `Light Spark doesn't know the ${JOBS[job].toLowerCase()} channel for ${list.length === 1 ? "that light" : "those lights"} yet. Set it in Tools → Rig, from the light's manual` : "Select some lights first", "warn");
      return false;
    }
    if (job !== "on") {
      const n = ready.length;
      const yes = await window.LXAsk?.(`${JOBS[job]} for ${n} light${n === 1 ? "" : "s"}?`, [], { ok: JOBS[job], safe: true, message: job === "off" ? "They go dark, and most lamps need several minutes to cool before they'll light again." : "They stop, swing about and go back to their start position. Don't do this during a show." });
      if (!yes) return false;
    }
    for (const f of ready) {
      const c = control()[typeOf(f)][job];
      lamps.set(f.id, { channel: c.channel, value: c.value, until: performance.now() + Math.max(0.2, c.seconds) * 1000 });
    }
    window.updateDMX?.();
    const longest = Math.max(...ready.map(f => control()[typeOf(f)][job].seconds));
    say(`${JOBS[job]}: ${ready.length} light${ready.length === 1 ? "" : "s"}, holding for ${longest} s${ready.length < list.length ? ` (${list.length - ready.length} have no channel set)` : ""}`);
    return true;
  }
  async function setLamp(type) {
    const f = fixtures().find(x => typeOf(x) === type), now = control()[type] || {};
    if (!f) return;
    const most = channelsOf(f);
    const fields = Object.entries(JOBS).flatMap(([k, name]) => [["channel", "channel"], ["value", "value 0-255"], ["seconds", "hold (seconds)"]].map(([p, label]) => ({ key: `${k}_${p}`, label: `${name}: ${label}`, value: now[k]?.[p] ?? "", type: "number" })));
    const a = await window.LXAsk?.(type, fields, { ok: "Save", message: `Look up “lamp control” or “special functions” in this light's manual. Channel is counted from the light's first, 1 to ${most}. Leave a line empty if it doesn't have it.` });
    if (!a) return;
    const next = {};
    for (const k of Object.keys(JOBS)) {
      if (a[`${k}_channel`] === "") continue;
      const channel = Math.round(Number(a[`${k}_channel`])), value = Math.round(Number(a[`${k}_value`])), seconds = a[`${k}_seconds`] === "" ? 5 : Number(a[`${k}_seconds`]);
      if (!(channel >= 1 && channel <= most) || a[`${k}_value`] === "" || !(value >= 0 && value <= 255) || !(seconds > 0 && seconds <= 60)) { say(`${JOBS[k]} wasn't saved: channel 1-${most}, value 0-255, up to 60 seconds`, "warn"); if (now[k]) next[k] = now[k]; continue; }
      next[k] = { channel, value, seconds };
    }
    if (Object.keys(next).length) control()[type] = next; else delete control()[type];
    window.LXTools?.redraw();
  }

  // ------------------------------------------------------------ settings

  function set(ids, change, what, can = () => true) {
    const list = fixtures().filter(f => ids.includes(f.id));
    if (!list.length) return say("Select some lights first, or say which: rig 5 flip pan", "warn");
    const mine = list.filter(can);
    if (!mine.length) return say(`${list.length === 1 ? "That light doesn't" : "Those lights don't"} have that`, "warn");
    for (const f of mine) { const rig = { ...f.rig }; change(rig); if (isSet(rig)) f.rig = rig; else delete f.rig; }
    findWarm.at = 0; findWarm();
    window.updateDMX?.(); window.sendToVisualizer?.();
    window.LXTools?.redraw();
    const n = mine.map(f => f.fixtureNumber).sort((a, b) => a - b).join(", ");
    return say(`${what}: light${mine.length === 1 ? "" : "s"} ${n}${mine.length < list.length ? ` (${list.length - mine.length} can't)` : ""}`);
  }
  const moves = f => has(mapOf(f), "pan") || has(mapOf(f), "tilt");
  const dims = f => has(mapOf(f), "dimmer") || has(mapOf(f), "r");

  const USAGE = "Try: rig 5 flip pan, rig 5 swap, rig 5 pan 20 thru 80, rig 5 curve soft, rig 5 preheat 5, rig 5 normal";
  function command(raw) {
    const text = String(raw ?? "").trim();
    let m = text.match(/^lamps?\s+(on|off|reset)(?:\s+(.+))?$/i) || text.match(/^(reset)\s+(?:lights?|fixtures?)\s*(.*)$/i);
    if (m) {
      const ids = /^all$/i.test(m[2] || "") ? fixtures().map(f => f.id) : window.LXToolCommands.idsFrom(m[2]);
      lamp(m[1].toLowerCase(), ids);
      return true;
    }
    if (/^rig$/i.test(text)) { window.LXTools?.show("rig"); return true; }
    m = text.match(/^rig\s+(?:(.+?)\s+)??(flip|swap|pan|tilt|curve|preheat|max|master|normal|clear)\b\s*(.*)$/i);
    if (!m) return false;
    const ids = window.LXToolCommands.idsFrom(m[1]), word = m[2].toLowerCase(), rest = m[3].trim().toLowerCase();
    if (m[1] && !ids.length) return say(`No lights “${m[1]}”`, "warn");
    const off = /\b(off|normal|none|clear)$/.test(rest);
    if (word === "flip") {
      const k = /^(pan|tilt)\b/.exec(rest)?.[1];
      if (!k) return say("Flip what? rig 5 flip pan, or rig 5 flip tilt", "warn");
      const key = k === "pan" ? "flipPan" : "flipTilt";
      // Typed again, it goes back.
      const on = !off && !fixtures().filter(f => ids.includes(f.id) && moves(f)).every(f => f.rig?.[key]);
      return set(ids, rig => { if (on) rig[key] = true; else delete rig[key]; }, `${k === "pan" ? "Pan" : "Tilt"} ${on ? "flipped" : "back to normal"}`, f => has(mapOf(f), k));
    }
    if (word === "swap") {
      const on = !off && !fixtures().filter(f => ids.includes(f.id) && moves(f)).every(f => f.rig?.swap);
      return set(ids, rig => { if (on) rig.swap = true; else delete rig.swap; }, on ? "Pan and tilt swapped" : "Pan and tilt back to normal", f => has(mapOf(f), "pan") && has(mapOf(f), "tilt"));
    }
    if (word === "pan" || word === "tilt") {
      if (off) return set(ids, rig => { delete rig[word]; }, `No ${word} limit`, f => has(mapOf(f), word));
      const r = rest.match(/^(\d+(?:\.\d+)?)%?\s*(?:thru|through|to|-)\s*(\d+(?:\.\d+)?)%?$/);
      if (!r || +r[1] > 100 || +r[2] > 100 || +r[1] === +r[2]) return say(`Limits are a percentage of its travel: rig 5 ${word} 20 thru 80`, "warn");
      const lim = [Math.min(+r[1], +r[2]), Math.max(+r[1], +r[2])];
      return set(ids, rig => { rig[word] = lim; }, `${word === "pan" ? "Pan" : "Tilt"} kept between ${lim[0]}% and ${lim[1]}%`, f => has(mapOf(f), word));
    }
    if (word === "curve") {
      if (/^\d/.test(rest)) {
        // Your own: rig 5 curve 0 5 20 60 100, spread evenly from off to full.
        const v = rest.split(/[\s,]+/).map(x => Number(x.replace("%", "")));
        if (v.length < 2 || v.some(x => !(x >= 0 && x <= 100))) return say("Your own curve is 2 or more levels from off to full: rig 5 curve 0 5 20 60 100", "warn");
        return set(ids, rig => { rig.curve = v.map((y, i) => [i * 100 / (v.length - 1), y]); }, `Dimmer curve ${v.join(", ")}`, dims);
      }
      const c = off ? "linear" : rest === "s-curve" ? "s" : rest;
      if (!CURVES[c]) return say(`Curves: ${Object.keys(CURVES).join(", ")}`, "warn");
      return set(ids, rig => { if (c === "linear") delete rig.curve; else rig.curve = c; }, `Dimmer curve ${CURVES[c].name}`, dims);
    }
    if (word === "preheat") {
      const v = off ? 0 : rest === "" ? 5 : Number(rest.replace("%", ""));
      if (!(v >= 0 && v <= 20)) return say("Preheat is a small level, 1 to 20%: rig 5 preheat 5", "warn");
      return set(ids, rig => { if (v) rig.preheat = v; else delete rig.preheat; }, v ? `Preheat at ${v}%` : "No preheat", f => has(mapOf(f), "dimmer"));
    }
    if (word === "max") {
      const v = off ? 100 : Number(rest.replace("%", ""));
      if (!(v >= 1 && v <= 100)) return say("The most it can be, 1 to 100%: rig 5 max 80", "warn");
      return set(ids, rig => { if (v < 100) rig.max = v; else delete rig.max; }, v < 100 ? `Never brighter than ${v}%` : "No maximum", dims);
    }
    if (word === "master") {
      const alone = off || rest === "no";
      return set(ids, rig => { if (alone) rig.noMaster = true; else delete rig.noMaster; }, alone ? "The grand master leaves it alone" : "Follows the grand master", dims);
    }
    if (word === "normal" || word === "clear") return set(ids, rig => { for (const k of Object.keys(rig)) delete rig[k]; }, "Back to normal");
    return say(USAGE, "warn");
  }
  window.LXCommands.use("rig", previous => function (raw) { return command(raw) ? true : previous.apply(this, arguments); });

  // ---------------------------------------------------------------- page

  function describe(f) {
    const r = f.rig || {}, out = [];
    if (r.flipPan) out.push("pan flipped"); if (r.flipTilt) out.push("tilt flipped"); if (r.swap) out.push("pan and tilt swapped");
    if (r.pan) out.push(`pan ${r.pan[0]}-${r.pan[1]}%`); if (r.tilt) out.push(`tilt ${r.tilt[0]}-${r.tilt[1]}%`);
    if (r.curve) out.push(Array.isArray(r.curve) ? `own curve ${r.curve.map(p => p[1]).join(" ")}` : `${r.curve} curve`); if (r.max) out.push(`at most ${r.max}%`); if (r.noMaster) out.push("ignores the grand master"); if (r.preheat) out.push(`preheat ${r.preheat}%`);
    return out.join(", ");
  }
  // The limits that would hold the selected lights to where they're pointing now.
  function limitHere(k, side) {
    const list = fixtures().filter(f => S().selected?.has(f.id) && has(mapOf(f), k));
    if (!list.length) return say("Select a moving light first, and point it", "warn");
    for (const f of list) {
      const st = S().fixtureStates.get(f.id) || {}, now = Math.round((Number(st[k] ?? 128) * 256 + Number(st[`${k}f`] ?? 0)) / 65535 * 1000) / 10;
      const lim = [...(limitOf(f.rig, k) || [0, 100])];
      lim[side] = now;
      if (lim[0] < lim[1]) f.rig = { ...f.rig, [k]: lim };
      else say(`Light ${f.fixtureNumber}: that's past its other limit, so it wasn't set`, "warn");
    }
    window.updateDMX?.(); window.sendToVisualizer?.(); window.LXTools?.redraw();
    say(`${k === "pan" ? "Pan" : "Tilt"} limits: ${list.map(f => `light ${f.fixtureNumber} ${f.rig?.[k] ? `${f.rig[k][0]}-${f.rig[k][1]}%` : "none"}`).join(", ")}`);
  }
  function html() {
    const sel = [...(S().selected || [])], chosen = fixtures().filter(f => sel.includes(f.id)), types = [...new Set(fixtures().filter(f => moves(f) || control()[typeOf(f)]).map(typeOf))].sort();
    // A button is lit when every selected light it fits is set that way.
    const on = (fits, test) => { const list = chosen.filter(fits); return Boolean(list.length) && list.every(f => test(f.rig || {})); };
    const b = (cmd, text, lit = false, title = "") => `<button type="button" class="btn-secondary${lit ? " on" : ""}" data-cmd="${esc(cmd)}" title="${esc(title)}">${text}</button>`;
    const x = (k, text) => `<button type="button" class="btn-secondary" data-limit="${k}">${text}</button>`;
    const box = (title, note, body) => `<section class="tl-box"><h4>${title}</h4>${note ? `<p class="tl-note">${note}</p>` : ""}${body}</section>`, row = body => `<div class="tl-row">${body}</div>`;
    const set = fixtures().filter(f => isSet(f.rig)), pans = f => has(mapOf(f), "pan");
    const groups = (S().groups || []).filter(g => g?.name);
    return `<section class="tl-box"><h4>1. Which lights?</h4><div class="tl-row"><input class="tl-in" id="rigLights" style="width:240px" placeholder="e.g. 19 thru 22" value="${esc(chosen.map(f => f.fixtureNumber).join(", "))}">
        ${groups.length ? `<select class="tl-in" id="rigGroup"><option value="">or choose a group…</option>${groups.map(g => `<option>${esc(g.name)}</option>`).join("")}</select>` : ""}
        <b class="${chosen.length ? "tl-on" : ""}">${chosen.length ? `${chosen.length} light${chosen.length === 1 ? "" : "s"} selected` : "None selected yet"}</b></div></section>
      <h4>2. What's wrong with ${chosen.length === 1 ? "it" : "them"}?</h4>
      <div class="tl-boxes">
      ${box("It fades differently from the others", "Give it another dimmer curve, then watch the real light fade.", row(Object.entries(CURVES).map(([k, c]) => b(`rig curve ${k}`, esc(c.name), on(dims, r => (r.curve || "linear") === k))).join("")))}
      ${box("It's brighter than the others", "Set the most it can ever be. 100% in a cue is then that level.", row([[60, "60%"], [70, "70%"], [80, "80%"], [90, "90%"], [100, "Full"]].map(([v, t]) => b(`rig max ${v}`, t, on(dims, r => (r.max || 100) === v))).join("")))}
      ${box("The grand master shouldn't dim it", "For a haze machine or a light backstage. Blackout still turns it off.", row(b("rig master off", "Leave it alone", on(dims, r => r.noMaster)) + b("rig master on", "Follow the master", on(dims, r => !r.noMaster))))}
      ${box("It moves the wrong way", "If the real light goes left when the 3D view goes right, flip its pan. Press again to undo.", row(`${b("rig flip pan", "Flip pan", on(pans, r => r.flipPan))}${b("rig flip tilt", "Flip tilt", on(pans, r => r.flipTilt))}${b("rig swap", "Swap pan and tilt", on(pans, r => r.swap), "For a light hung on its side")}`))}
      ${box("It must not point somewhere", "Point the light as far as it should ever go, then press which end that is.", `${row(`${x("pan:0", "Lowest pan is here")}${x("pan:1", "Highest pan is here")}${b("rig pan off", "No pan limit")}`)}${row(`${x("tilt:0", "Lowest tilt is here")}${x("tilt:1", "Highest tilt is here")}${b("rig tilt off", "No tilt limit")}`)}`)}
      ${box("It comes on late", "Only for old lights with a real bulb. Preheat keeps it glowing very faintly before a cue that needs it. Not for LEDs.", row([[3, "3%"], [5, "5%"], [8, "8%"], [0, "Off"]].map(([v, t]) => b(`rig preheat ${v || "off"}`, t, on(dims, r => (r.preheat || 0) === v))).join("")))}
      ${box("Its lamp is off, or it's lost", "For big moving lights. Every make is different, so first set the channels from its manual.", `${row(`${b("lamp on", "Lamp on")}${b("lamp off", "Lamp off")}${b("lamp reset", "Reset")}${b("lamp on all", "Every lamp on")}`)}
        <div class="tl-list">${types.map(t => `<div class="tl-item"><span>${esc(t)} <i>${esc(Object.entries(control()[t] || {}).map(([k, c]) => `${JOBS[k]}: channel ${c.channel} at ${c.value} for ${c.seconds} s`).join(" · ") || "not set")}</i></span><button type="button" class="btn-secondary" data-lamptype="${esc(t)}">Set channels</button></div>`).join("") || `<p class="tl-note">You have no moving lights patched.</p>`}</div>`)}
      </div>
      <section class="tl-box"><h4>Lights you've changed</h4>
      <div class="tl-list">${set.map(f => `<div class="tl-item"><b>${esc(f.fixtureNumber)}</b><span>${esc(f.name)} <i>${esc(describe(f))}</i></span>${b(`rig ${f.fixtureNumber} normal`, "Back to normal")}</div>`).join("") || `<p class="tl-note">None. Every light works the normal way.</p>`}</div></section>`;
  }
  document.addEventListener("change", e => {
    if (e.target.id !== "rigLights" && e.target.id !== "rigGroup") return;
    const v = e.target.value.trim();
    if (e.target.id === "rigGroup") { if (v) window.parseCommand(`group ${v}`); }
    else if (!v) { S().selected?.clear(); window.renderFixtures?.(); window.updateControlsForSelection?.(); }
    else if (/^(?:\d+|thru|[+,\s-])+$/i.test(v)) window.parseCommand(v.replace(/\s*,\s*/g, " + "));
    else say("Type light numbers, e.g. 19 thru 22", "warn");
    setTimeout(() => window.LXTools?.redraw(), 0);
  });
  document.addEventListener("click", e => {
    const l = e.target.closest?.("#toolsBody [data-limit]"), t = e.target.closest?.("#toolsBody [data-lamptype]");
    if (l) { const [k, side] = l.dataset.limit.split(":"); limitHere(k, Number(side)); }
    if (t) setLamp(t.dataset.lamptype);
  });
  window.LXTools?.add("rig", "Rig", html);

  window.LXRig = Object.freeze({ wire, limited, lamp, CURVES, describe, warm: () => new Set(warm), findWarm: () => { findWarm.at = 0; findWarm(); } });
})();
