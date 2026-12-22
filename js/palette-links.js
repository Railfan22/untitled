"use strict";

/*
 * Palettes by reference, as on an Eos: a cue remembers which palette each
 * light's colour, position… came from, so updating the palette changes every
 * cue that uses it, and nothing that doesn't.
 *
 * A reference is per light and per part of its look:
 *     cue.refs = { "<light id>": { colour: "<palette id>", focus: "<palette id>" } }
 * State.paletteRefs holds the same for what's on now. It says where the
 * values came from; if one is then changed by hand it no longer matches the
 * palette, and recording leaves the reference out (an "absolute" value).
 *
 * Cues from before this have no references. They follow a palette if they
 * hold exactly its old values.
 *
 *   LXPaletteLinks.stamp(palette, ids)      these lights were just set from it
 *   LXPaletteLinks.refsFor(states)          the references to store with a look
 *   LXPaletteLinks.retarget(palette, old)   it changed: update what uses it
 */
(function () {
  if (window.LXPaletteLinks) return;
  const S = () => window.State || {};
  const PARTS = ["intensity", "colour", "focus", "beam", "shape"];
  const partOf = key => window.partOf(key);
  const near = (a, b) => (typeof a === "number" && typeof b === "number" ? Math.abs(a - b) < 0.6 : JSON.stringify(a) === JSON.stringify(b));
  const byId = id => (S().palettes || []).find(p => p?.id === id) || null;
  const valuesFor = (palette, id) => window.Palettes.valuesFor(palette, id);
  const live = () => (S().paletteRefs instanceof Map ? S().paletteRefs : (S().paletteRefs = new Map()));

  // A palette's values for one light, split into parts: { colour: {hue, sat…} }.
  function partsOf(palette, id) {
    const out = {};
    for (const [key, value] of Object.entries(valuesFor(palette, id) || {})) {
      const part = partOf(key);
      if (PARTS.includes(part)) (out[part] ||= {})[key] = value;
    }
    return out;
  }
  // Is this what the light has? (Every value of the part that it holds, and
  // at least one.)
  function holds(state, values) {
    const keys = Object.keys(values).filter(k => k in state);
    return keys.length > 0 && keys.every(k => near(state[k], values[k]));
  }

  function stamp(palette, ids) {
    if (!palette || palette.absolute) return;
    for (const id of ids || []) {
      const parts = Object.keys(partsOf(palette, id));
      if (parts.length) live().set(id, { ...live().get(id), ...Object.fromEntries(parts.map(p => [p, palette.id])) });
    }
  }

  // A cue has gone: what's on now came from its palettes.
  function adopt(refs, except) {
    const next = new Map(Object.entries(refs || {}).map(([id, r]) => [id, { ...r }]));
    except?.forEach?.(id => { const mine = live().get(id); if (mine) next.set(id, mine); else next.delete(id); });
    S().paletteRefs = next;
  }

  function refsFor(states) {
    if (!live().size) return null;
    const out = {};
    for (const [id, state] of states) {
      const mine = live().get(id);
      if (!mine) continue;
      for (const [part, paletteId] of Object.entries(mine)) {
        const palette = byId(paletteId);
        const values = palette && !palette.absolute && partsOf(palette, id)[part];
        if (values && holds(state, values)) (out[id] ||= {})[part] = paletteId;
      }
    }
    return Object.keys(out).length ? out : null;
  }

  // The new values for a light that has the old palette's look; null if it
  // doesn't use it.
  function follow(state, refs, palette, was, now) {
    let change = null;
    for (const [part, before] of Object.entries(was)) {
      const ref = refs?.[part];
      if ((ref && ref !== palette.id) || !now[part] || !holds(state, before)) continue;
      const moved = Object.entries(now[part]).filter(([k, v]) => !near(state[k], v) || state[k] !== v);
      if (moved.length) change = { ...change, ...Object.fromEntries(moved) };
    }
    return change;
  }

  function retarget(palette, old, seen = new Set()) {
    if (!palette || palette.absolute || seen.has(palette.id) || window.LXPrefs?.get("paletteUpdatesCues") === false) return 0;
    const first = !seen.size;
    seen.add(palette.id);
    const s = S();
    const ids = [...new Set([...(old.fixtures || []), ...(palette.fixtures || [])])];
    const parts = new Map(ids.map(id => [id, { was: partsOf(old, id), now: partsOf(palette, id) }]));
    // Lights that use the palette without being in it (it gives them the shared values).
    const partsFor = id => { if (!parts.has(id)) parts.set(id, { was: partsOf(old, id), now: partsOf(palette, id) }); return parts.get(id); };
    const allLights = (s.fixtures || []).map(f => f.id);
    const changeFor = (id, state, refs) => {
      // With no references to go by, only the palette's own lights can match.
      if (!state || (!refs && ids.length && !parts.has(id))) return null;
      const p = partsFor(id);
      return follow(state, refs, palette, p.was, p.now);
    };

    // The main cue list. Every cue's whole look is worked out first, then each
    // tracked cue stores what now differs from the one before, so a change
    // never leaks into a cue that doesn't use the palette.
    let cues = 0;
    const looks = window.LXTracking.all();
    let before = null;
    for (const cue of s.cues || []) {
      if (!cue) continue;
      const look = looks.get(cue)?.fixtureMap;
      if (!look) continue;
      let used = false;
      for (const id of allLights) {
        const change = changeFor(id, look.get(id), cue.refs?.[id]);
        if (change) { look.set(id, { ...look.get(id), ...change }); used = true; }
        const now = look.get(id);
        if (!now) continue;
        const entry = (cue.fixtureStates || []).find(e => Array.isArray(e) && String(e[0]) === String(id));
        const stored = entry?.[1] || {};
        if (cue.mode === "track" && before) {
          const then = before.get(id) || {};
          for (const key of Object.keys(now)) if (key in stored || JSON.stringify(now[key]) !== JSON.stringify(then[key])) stored[key] = now[key];
        } else if (change) Object.assign(stored, change);
        if (!entry && Object.keys(stored).length) (cue.fixtureStates ||= []).push([id, stored]);
      }
      if (used) cues++;
      before = look;
    }
    if (cues) { window.rememberLooks?.(); window.renderCues?.(); window.LXCueList?.refresh?.(); }

    // The other cue lists.
    for (const list of s.cueLists || []) for (const cue of list.cues || []) {
      let used = false;
      for (const entry of cue.fixtureStates || []) {
        const change = changeFor(entry[0], entry[1], cue.refs?.[entry[0]]);
        if (change) { Object.assign(entry[1], change); used = true; }
      }
      if (used) cues++;
    }
    if (cues) window.LXCueLists?.changed();

    // What's on now, on the stage and in a cue being edited blind.
    const onNow = () => {
      let touched = false;
      for (const id of allLights) {
        const state = S().fixtureStates.get(id);
        const refs = live().get(id);
        const change = refs && Object.values(refs).includes(palette.id) ? changeFor(id, state, refs) : null;
        if (change) { Object.assign(state, change); touched = true; }
      }
      return touched;
    };
    onNow();
    if (window.LXStage?.inEditor()) window.LXStage.run(onNow);
    window.updateDMX?.();

    // Presets made with it, and then whatever uses those.
    for (const preset of s.palettes || []) {
      if (preset === palette || preset?.category !== "Preset" || !preset.refs || !Object.values(preset.refs).some(r => Object.values(r).includes(palette.id))) continue;
      const presetWas = JSON.parse(JSON.stringify(preset));
      let used = false;
      for (const [id, values] of Object.entries(preset.perFixture || {})) {
        const change = Object.values(preset.refs[id] || {}).includes(palette.id) ? changeFor(id, values, preset.refs[id]) : null;
        if (change) { Object.assign(values, change); used = true; }
      }
      if (used) cues += retarget(preset, presetWas, seen);
    }
    if (cues && first) window.log?.(`Palette “${palette.name}” updated — and in ${cues} cue${cues === 1 ? "" : "s"} that use${cues === 1 ? "s" : ""} it`, "ok");
    return cues;
  }

  // Where a palette is used: cue numbers, "2/1" for other lists.
  function usedIn(palette) {
    const uses = cue => Object.values(cue?.refs || {}).some(r => Object.values(r).includes(palette.id));
    const out = (S().cues || []).filter(c => c && uses(c)).map(c => window.formatCueNumber(c.number));
    for (const list of S().cueLists || []) for (const cue of list.cues || []) if (uses(cue)) out.push(`${list.number}/${window.formatCueNumber(cue.number)}`);
    return out;
  }
  const lightsUsing = palette => (S().fixtures || []).map(f => f.id).filter(id => {
    const refs = refsFor([[id, S().fixtureStates.get(id) || {}]]);
    return refs && Object.values(refs[id]).includes(palette.id);
  });

  // "update palettes": lights changed by hand put their changes back into the
  // palettes they came from.
  function updateChanged() {
    const s = S(), mine = [];
    const wanted = s.selected?.size ? [...s.selected] : (s.fixtures || []).map(f => f.id);
    for (const palette of s.palettes || []) {
      if (!palette || palette.locked || palette.absolute || palette.category === "Preset") continue;
      const ids = wanted.filter(id => {
        const refs = live().get(id), state = s.fixtureStates.get(id);
        if (!refs || !state) return false;
        const parts = partsOf(palette, id);
        return Object.keys(parts).some(p => refs[p] === palette.id && !holds(state, parts[p]));
      });
      if (ids.length) mine.push([palette, ids]);
    }
    const keep = s.selected;
    const done = [];
    for (const [palette, ids] of mine) {
      s.selected = new Set(ids);
      try { if (window.Palettes.update(palette.name).ok) done.push(palette.name); } finally { s.selected = keep; }
    }
    return done;
  }

  window.LXPaletteLinks = Object.freeze({ stamp, adopt, refsFor, retarget, usedIn, lightsUsing, updateChanged, partsOf });
})();
