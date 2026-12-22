"use strict";

/*
 * Edit a stored cue blind, while the show runs.
 *
 *   blind 5       open cue 5 (or 2/1, a cue in another list)
 *   blind save    keep the changes          blind close   finish
 *
 * Every control then works on that cue instead of the lights: the Control
 * Deck, palettes, the command line. The stage carries on: GO, follows, effects
 * and the DMX output never see the cue being edited (js/stage.js). The 3D
 * visualiser can show either one.
 *
 * (The BLIND button at the top is different: it holds the whole output, so
 * nothing at all reaches the lights.)
 */
(function () {
  if (window.LXBlindEdit) return;
  const S = () => window.State || {};
  const say = (m, t = "ok") => (window.log?.(m, t), true);
  const esc = v => String(v ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const clone = v => JSON.parse(JSON.stringify(v));
  const lights = () => (S().fixtures || []).filter(f => f && f.id != null);

  let now = null; // { list, cue, number, start: Map, had: Set, preview }

  const name = () => (now ? `${now.list ? `${now.list.number}/` : ""}${window.formatCueNumber(now.cue.number)}` : "");
  const live = () => now && !now.list && S().cues[S().currentCue] === now.cue;

  function lookOf(list, cue) {
    if (list) return window.LXCueLists.look(list, list.cues.indexOf(cue));
    return window.LXTracking.look(S().cues.indexOf(cue)).fixtureMap;
  }
  // Every light: as the cue has it, or dark if it isn't in the cue.
  function startOf(list, cue) {
    const look = lookOf(list, cue), out = new Map();
    for (const f of lights()) out.set(f.id, { intensity: 0, hue: 0, sat: 0, light: 100, pan: 128, tilt: 128, ...clone(look.get(f.id) || {}) });
    return { look, start: out };
  }

  function find(ref) {
    const m = String(ref).match(/^(?:(\d+)\/)?(\d*\.?\d+)$/);
    if (!m) return null;
    if (m[1] && Number(m[1]) !== 1) { const list = window.LXCueLists.byNumber(m[1]), cue = window.LXCueLists.cueIn(list, m[2]); return cue && { list, cue }; }
    const cue = S().cues?.[window.cueIndexOf(m[2])];
    return cue && { list: null, cue };
  }

  async function open(ref) {
    const found = find(ref);
    if (!found) return say(`There's no cue ${ref} to edit`, "warn");
    if (found.cue.chase) return say(`Cue ${ref} starts a chase, so there's no look to edit`, "warn");
    if (window.LXSession && ["mirror", "client"].includes(window.LXSession.role?.())) return say("Edit cues blind on the main computer", "warn");
    if (now && !(await close())) return true;
    // Highlighting changes levels to be put back: do that on the stage first.
    if (window.LXFastProgramming?.highlighting) window.LXFastProgramming.highlightOff();
    // (A cue still fading on the stage carries on.)
    const { look, start } = startOf(found.list, found.cue);
    now = { ...found, start, had: new Set(look.keys()), preview: true };
    window.LXStage.begin({ fixtureStates: new Map([...start].map(([id, st]) => [id, clone(st)])), current: { ...S().current } });
    window.LXPaletteLinks?.adopt(found.cue.refs);
    window.LXCommandLine?.forget?.();
    redraw();
    return say(`Editing cue ${name()} blind — the stage carries on, and GO still works. blind save keeps your changes`, "info");
  }

  function changes() {
    const out = new Map();
    if (!now) return out;
    window.LXStage.inEditor() && window.finishFade?.();
    now.start.forEach((was, id) => {
      const st = S().fixtureStates.get(id);
      if (!st) return;
      const part = {};
      for (const [k, v] of Object.entries(st)) if (!k.startsWith("_") && JSON.stringify(v) !== JSON.stringify(was[k])) part[k] = clone(v);
      if (Object.keys(part).length) out.set(id, part);
    });
    return out;
  }

  function save() {
    if (!now) return say("No cue is being edited blind — blind 5 opens cue 5", "warn");
    const changed = changes();
    // It may have been replaced (update cue) or deleted meanwhile.
    if (!now.list && !S().cues.includes(now.cue)) {
      const again = S().cues[window.cueIndexOf(now.cue.number)];
      if (!again) { end(); return say("That cue has been deleted, so there's nothing to save it to", "warn"); }
      now.cue = again;
    }
    if (now.list && !now.list.cues.includes(now.cue)) { end(); return say("That cue has been deleted, so there's nothing to save it to", "warn"); }
    if (!changed.size) return say(`Nothing's changed in cue ${name()}`, "info");
    if (now.list) window.LXCueLists.storeChanges(now.cue, changed);
    else {
      const states = [...S().fixtureStates].filter(([id]) => now.had.has(id) || changed.has(id)).map(([id, st]) => [id, clone(st)]);
      window.LXTracking.store(S().cues.indexOf(now.cue), now.cue, now.cue.mode !== "track", states);
      window.renderCues?.();
      window.LXCueList?.refresh?.();
    }
    changed.forEach((_, id) => now.had.add(id));
    now.start = new Map([...S().fixtureStates].map(([id, st]) => [id, clone(st)]));
    bar();
    return say(`Cue ${name()} saved: ${changed.size} light${changed.size === 1 ? "" : "s"} changed${live() ? ". It's live, so the stage keeps the old look until you type again (or GO back to it)" : ""}`);
  }

  function end() {
    now = null;
    window.LXStage.end();
    window.LXCommandLine?.forget?.();
    redraw();
    window.updateDMX?.();
    window.sendToVisualizer?.();
  }

  // Back to the stage. Asks about unsaved changes; false if you chose to stay.
  async function close(force = false) {
    if (!now) return true;
    if (!force && window.LXFastProgramming?.highlighting) window.LXFastProgramming.highlightOff();
    if (!force && changes().size) {
      const answer = await window.LXAsk?.(`Close cue ${name()}?`, [{ key: "what", label: "You've changed it", type: "select", value: "save", options: [["save", "Save the changes"], ["drop", "Throw them away"]] }], { ok: "Close" });
      if (!answer) return false;
      if (answer.what === "save") save();
    }
    if (now) { const was = name(); end(); if (!force) say(`Closed cue ${was} — you're back on the stage`); }
    return true;
  }

  // Clear: the cue as it was last saved.
  function revert() {
    if (!now) return false;
    window.finishFade?.();
    now.start.forEach((st, id) => S().fixtureStates.set(id, clone(st)));
    redraw();
    window.updateDMX?.();
    window.sendToVisualizer?.();
    return say(`Cue ${name()} is back as it was saved`);
  }

  // The next or previous cue in the same list.
  async function step(by) {
    if (!now) return false;
    const cues = now.list ? now.list.cues : S().cues;
    let i = cues.indexOf(now.cue) + by;
    while (cues[i] && cues[i].chase) i += by;
    if (!cues[i]) return say(by > 0 ? "That's the last cue" : "That's the first cue", "info");
    return open(`${now.list ? `${now.list.number}/` : ""}${cues[i].number}`);
  }

  // ----------------------------------------------------------- visualiser

  // The cue's own DMX, for the visualiser only: worked out in a spare buffer.
  let spare = null;
  function previewDMX() {
    if (!now?.preview || !window.LXStage.inEditor()) return null;
    spare ||= new Uint8Array(S().dmx.length);
    const out = S().dmx;
    S().dmx = spare;
    try { window.LXRenderDMX(true); } finally { S().dmx = out; }
    return spare;
  }

  // ------------------------------------------------------------------- UI

  function redraw() {
    document.documentElement.classList.toggle("lx-blind-edit", Boolean(now));
    bar();
    window.renderFixtures?.();
    window.buildControls?.();
    window.updateControlsForSelection?.();
    window.syncControlsFromSelection?.();
    window.sendToVisualizer?.();
  }

  function bar() {
    let el = document.getElementById("lxBlindBar");
    if (!now) { el?.remove(); return; }
    if (!el) {
      const main = document.querySelector("main.workspace");
      if (!main) return;
      el = document.createElement("div");
      el.id = "lxBlindBar";
      el.addEventListener("click", e => {
        const a = e.target.closest("[data-a]")?.dataset.a;
        if (a === "save") save(); else if (a === "close") close(); else if (a === "revert") revert();
        else if (a === "prev") step(-1); else if (a === "next") step(1);
        else if (a === "preview") { now.preview = !now.preview; bar(); window.sendToVisualizer?.(); }
      });
      main.prepend(el);
      styles();
    }
    el.innerHTML = `<b>EDITING CUE ${esc(name())} BLIND</b><span>${esc(now.cue.name || "")}</span><i>The stage carries on. GO still works.</i>
      <button type="button" data-a="prev" title="The cue before">◀</button><button type="button" data-a="next" title="The cue after">▶</button>
      <button type="button" data-a="preview" title="What the 3D visualiser shows">Visualiser: ${now.preview ? "this cue" : "stage"}</button>
      <button type="button" data-a="revert">Undo changes</button><button type="button" class="go" data-a="save">Save cue</button><button type="button" data-a="close">Close</button>`;
  }
  function styles() {
    if (document.getElementById("lxBlindStyles")) return;
    const st = document.createElement("style");
    st.id = "lxBlindStyles";
    // The bar sits above whichever page is open, which gives up that much room.
    st.textContent = `
      html.lx-blind-edit main.workspace{display:flex!important;flex-direction:column;gap:8px}
      html.lx-blind-edit main.workspace>.page.active{flex:1 1 0;min-height:0;height:auto}
      #lxBlindBar{display:flex;align-items:center;gap:8px;flex:none;flex-wrap:wrap;padding:7px 12px;background:#0f2136;border:1px solid #5ca8ff;border-radius:10px;color:#d5e7fb;font-size:12px}
      #lxBlindBar b{letter-spacing:.05em}#lxBlindBar span{color:#a9c9ec}#lxBlindBar i{flex:1;font-style:normal;color:#7fa6cf}
      #lxBlindBar button{min-height:30px;padding:0 12px;border:1px solid #35587f;border-radius:7px;background:#14304c;color:#d5e7fb;font-size:12px;font-weight:800;cursor:pointer}
      #lxBlindBar button.go{background:#5ca8ff;border-color:#8bc5ff;color:#07111d}`;
    document.head.appendChild(st);
  }

  window.LXBlindEdit = Object.freeze({
    open, save, close, revert, step, previewDMX, changes,
    editing: () => name() || null,
    savedLook: () => (now && window.LXStage.inEditor() ? { fixtureMap: now.start } : null)
  });
})();
