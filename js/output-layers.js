"use strict";

/*
 * What sits between the show and the DMX: the other cue lists and look
 * faders on top of the main cues, then parked values on top of everything.
 *
 * None of it changes State.fixtureStates. Just before a DMX frame is worked
 * out the light levels are swapped for a copy with the layers added, and
 * swapped back after, so nothing here is ever recorded into a cue by accident
 * and taking a layer away leaves the lights exactly where the show has them.
 * (Swapping, rather than changing js/dmx.js, covers the fixtures that write
 * their own channels and Tapo bulbs too.)
 *
 * State.parked = [{ id, key, value }] for a light, or
 *                [{ universe, address, value }] for a DMX address.
 */
(function () {
  if (window.LXLayers) return;
  const S = () => window.State || {};
  const parkedList = () => (Array.isArray(S().parked) ? S().parked : (S().parked = []));

  // A value part of the way from the show's to a layer's.
  function mix(base, value, weight) {
    if (weight >= 1) return value;
    if (typeof value === "number") {
      const from = typeof base === "number" ? base : Number(base) || 0;
      return from + (value - from) * weight;
    }
    return weight > 0.5 ? value : base ?? value;
  }

  // The stage with every layer on it. The same Map if there's nothing to add.
  function effective(states) {
    if (S().emergency) return states;
    let out = null;
    const edit = id => {
      out ||= new Map(states);
      const now = out.get(id);
      if (now && now !== states.get(id)) return now;
      const copy = { ...(states.get(id) || {}) };
      out.set(id, copy);
      return copy;
    };
    const has = id => states.has(id);
    // Staging first (js/select-tools.js): what the audience sees while you try something.
    try { window.LXSelect?.stagingLayer(id => has(id) && edit(id), mix); } catch (e) { console.warn("[LAYERS] staging", e); }
    try { window.LXFaders?.lookLayer?.(id => has(id) && edit(id), id => (out || states).get(id), mix); } catch (e) { console.warn("[LAYERS] faders", e); }
    try { window.LXCueLists?.layer(id => has(id) && edit(id), mix); } catch (e) { console.warn("[LAYERS] cue lists", e); }
    try { window.LXPixels?.layer(id => has(id) && edit(id)); } catch (e) { console.warn("[LAYERS] pixels", e); }
    try { window.LXSelect?.flashLayer(id => has(id) && edit(id)); } catch (e) { console.warn("[LAYERS] flash", e); }
    for (const p of parkedList()) if (p.key && has(p.id)) edit(p.id)[p.key] = p.value;
    return out || states;
  }

  const parkedLevel = id => {
    if (S().emergency) return null;
    const p = parkedList().find(x => x.key === "intensity" && x.id === id);
    return p ? Math.max(0, Math.min(100, Number(p.value) || 0)) : null;
  };
  function parkAddresses(dmx) {
    if (S().emergency) return;
    for (const p of parkedList()) if (p.address) { const i = (p.universe - 1) * 512 + p.address - 1; if (i >= 0 && i < dmx.length) dmx[i] = Math.max(0, Math.min(255, Math.round(p.value))); }
  }

  // Outside every other wrapper of updateDMX, so they all see the same lights.
  let inside = false;
  function wrap() {
    const original = window.updateDMX;
    if (typeof original !== "function" || original.__lxLayers) return;
    const wrapped = function () {
      if (inside) return original.apply(this, arguments);
      inside = true;
      try {
        return window.LXStage.run(() => {
          window.initFixtureStates?.();
          const states = S().fixtureStates, shown = effective(states);
          if (shown === states) return original.call(window);
          S().fixtureStates = shown;
          try { return original.call(window); } finally { S().fixtureStates = states; }
        });
      } finally { inside = false; }
    };
    Object.assign(wrapped, original);
    wrapped.__lxLayers = true;
    window.updateDMX = wrapped;
  }
  wrap();
  window.addEventListener("load", wrap);
  setInterval(wrap, 1000);

  // ------------------------------------------------------------------ park

  function park(id, key, value) {
    const list = parkedList();
    const at = list.find(p => p.id === id && p.key === key);
    if (at) at.value = value; else list.push({ id, key, value });
  }
  function parkAddress(universe, address, value) {
    const list = parkedList();
    const at = list.find(p => p.universe === universe && p.address === address);
    if (at) at.value = value; else list.push({ universe, address, value });
  }
  function unpark(test) {
    const list = parkedList(), kept = list.filter(p => !test(p));
    S().parked = kept;
    return list.length - kept.length;
  }

  window.LXLayers = Object.freeze({ effective, parkedLevel, parkAddresses, park, parkAddress, unpark, parked: parkedList });
})();
