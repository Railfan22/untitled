"use strict";

/*
 * Commands for the Tools page: other cue lists, editing blind, presets and
 * palette tools, macros, snapshots, park, capture, followspots, partition.
 * (js/tools-page.js has the same things as buttons.)
 */
(function () {
  if (window.LXToolCommands) return;
  const S = () => window.State || {};
  const say = (m, t = "ok") => (window.log?.(m, t), true);
  const CUE = "(\\d+(?:\\.\\d+)?|\\.\\d+)";
  const re = s => new RegExp(`^${s}$`, "i");
  const fixtures = () => (S().fixtures || []).filter(f => f && f.id != null);
  const numberOf = id => fixtures().find(f => f.id === id)?.fixtureNumber;
  const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const numbersOf = ids => ids.map(numberOf).filter(n => n != null).sort((a, b) => a - b).join(", ");
  // "1 thru 4", "group Front" or nothing (the selection) → light ids.
  function idsFrom(text) {
    const t = String(text || "").trim();
    if (!t) return [...(S().selected || [])].filter(id => fixtures().some(f => f.id === id));
    const g = t.match(/^group\s+(.+)$/i);
    if (g) {
      const group = (S().groups || []).find(x => x?.name?.toLowerCase() === g[1].trim().toLowerCase());
      return (group?.members || []).map(v => fixtures().find(f => String(f.id) === String(v) || Number(f.fixtureNumber) === Number(v))?.id).filter(Boolean);
    }
    return (window.parseSelection?.(t) || []).map(n => fixtures().find(f => Number(f.fixtureNumber) === Number(n))?.id).filter(Boolean);
  }
  function select(ids, what) {
    S().selected = new Set(ids);
    window.renderFixtures?.();
    window.buildControls?.();
    window.updateControlsForSelection?.();
    return say(ids.length ? `Selected ${plural(ids.length, "light")} ${what}: ${numbersOf(ids)}` : `No lights ${what}`, ids.length ? "ok" : "info");
  }
  const LIGHTS = "((?:group\\s+.+?)|(?:\\d[\\d\\s,+-]*(?:(?:thru|through)[\\d\\s,+-]+)*))";
  const PARTS = { intensity: "intensity", level: "intensity", levels: "intensity", colour: "colour", color: "colour", position: "focus", focus: "focus", beam: "beam", shape: "shape", shutters: "shape" };
  const partsIn = text => [...new Set(String(text || "").toLowerCase().split(/[\s,+]+/).map(w => PARTS[w]).filter(Boolean))];
  const level = text => (/^full$/i.test(text) ? 100 : /^out$/i.test(text) ? 0 : Math.max(0, Math.min(100, Number(text))));

  // ----------------------------------------------------------- cue lists

  const listCue = (l, c) => { const list = window.LXCueLists.byNumber(l), cue = window.LXCueLists.cueIn(list, c); if (!cue) say(list ? `List ${l} has no cue ${c}` : `There's no cue list ${l}`, "warn"); return cue ? { list, cue } : null; };
  function setListCue(l, c, what, raw) {
    const at = listCue(l, c);
    if (!at) return true;
    const { cue } = at, v = String(raw || "").trim(), off = /^(off|none|clear)$/i.test(v), n = Number(v);
    const time = () => (Number.isFinite(n) && n >= 0 && v !== "" ? Math.round(n * 1000) : null);
    const bad = () => say(`“${v}” doesn't work there`, "warn");
    switch (what.toLowerCase()) {
      case "name": cue.name = v || cue.name; break;
      case "time": case "fade": { const t = time(); if (t == null) return bad(); window.setCueFade(cue, t); break; }
      case "delay": { const t = time(); if (t == null) return bad(); window.setCueDelay(cue, t); break; }
      case "follow": case "hang": if (off) { cue.followEnabled = false; break; } if (time() == null) return bad(); cue.follow = n; cue.followEnabled = true; cue.followMode = what.toLowerCase() === "follow" ? "go" : "complete"; break;
      case "link": if (off) { delete cue.link; delete cue.loop; break; } if (!window.LXCueLists.cueIn(at.list, v)) return say(`List ${l} has no cue ${v} to link to`, "warn"); cue.link = window.parseCueNumber(v); break;
      case "loop": if (!Number.isFinite(n)) return bad(); cue.loop = Math.max(0, Math.floor(n)); break;
      case "command": if (off || !v) delete cue.macro; else cue.macro = v; break;
      case "curve": if (!window.CUE_CURVES.includes(v.toLowerCase())) return bad(); cue.curve = v.toLowerCase(); break;
      default: return bad();
    }
    window.LXCueLists.changed();
    return say(`Cue ${l}/${c}: ${what} ${v || "cleared"}`);
  }
  function setList(n, what, raw) {
    const list = window.LXCueLists.byNumber(n), v = String(raw || "").trim();
    if (!list) return say(`There's no cue list ${n}`, "warn");
    if (what === "name") list.name = v || list.name;
    if (what === "level") { const x = level(v); if (!Number.isFinite(x)) return say("A level is 0 to 100", "warn"); list.level = x; }
    if (what === "priority") { const x = Math.round(Number(v)); if (!(x >= 1 && x <= 10)) return say("Priority is 1 (lowest) to 10 (highest)", "warn"); list.priority = x; }
    if (what === "highest") list.highest = true;
    if (what === "latest") delete list.highest;
    if (what === "only") { const parts = partsIn(v); if (!parts.length) return say("Only what? intensity, colour, position, beam or shape", "warn"); list.only = parts; }
    if (what === "everything") delete list.only;
    window.LXCueLists.changed();
    window.updateDMX?.();
    return say(`List ${n} “${list.name}”: ${what}${v ? ` ${v}` : ""}`);
  }
  async function deleteList(n) {
    const list = window.LXCueLists.byNumber(n);
    if (!list) return say(`There's no cue list ${n}`, "warn");
    if (!(await window.LXAsk?.(`Delete list ${n} “${list.name}”?`, [], { ok: "Delete", safe: true, message: `Its ${plural(list.cues.length, "cue")} go too. The main cue list isn't touched.` }))) return true;
    window.LXCueLists.removeList(list);
    return say(`List ${n} deleted`);
  }

  // ------------------------------------------------------------ palettes

  const presets = () => (S().palettes || []).filter(p => p?.category === "Preset");
  const presetNamed = ref => { const r = String(ref).trim().toLowerCase(); return /^\d+$/.test(r) ? presets()[Number(r) - 1] : presets().find(p => p.name.toLowerCase() === r); };
  const palette = ref => { const p = window.Palettes.find(ref); if (!p) say(`There's no palette ${ref}`, "warn"); return p; };
  const result = (r, done) => (r.ok ? say(done) : say(r.message, "warn"));

  // Changes made by hand go back to the cue each value was first set in, so
  // it's right in every cue since then (an Eos "trace").
  function trace() {
    const s = S(), at = s.currentCue;
    if (window.LXStage.inEditor()) return say("Trace works on the live cue — close the blind cue first", "warn");
    if (!(at >= 0) || !s.cues[at]) return say("GO a cue first: trace follows its values back", "warn");
    window.finishFade?.();
    const ids = s.selected?.size ? [...s.selected] : fixtures().map(f => f.id);
    const changes = window.LXFastProgramming.changedValues(ids, null), cues = new Set();
    if (!changes.size) return say("Nothing's changed since the live cue", "warn");
    changes.forEach((values, id) => {
      for (const [key, value] of Object.entries(values)) {
        const from = window.LXTracking.sourceOf(at, id, key), cue = s.cues[from >= 0 ? from : at];
        const entry = (cue.fixtureStates ||= []).find(e => String(e[0]) === String(id));
        if (entry) entry[1][key] = JSON.parse(JSON.stringify(value)); else cue.fixtureStates.push([id, { [key]: JSON.parse(JSON.stringify(value)) }]);
        cues.add(cue);
      }
    });
    window.LXTracking.remember();
    window.renderCues?.();
    return say(`Traced ${plural(changes.size, "light")} back into cue${cues.size === 1 ? "" : "s"} ${[...cues].map(c => window.formatCueNumber(c.number)).join(", ")}`);
  }

  // ---------------------------------------------------------- park, capture

  function park(lights, parts, at) {
    const ids = idsFrom(lights);
    if (!ids.length) return say("Park which lights? Select them, or e.g. park 5", "warn");
    window.finishFade?.();
    for (const id of ids) {
      const state = S().fixtureStates.get(id) || {};
      if (at != null) window.LXLayers.park(id, "intensity", at);
      else for (const [key, value] of Object.entries(state)) if (!key.startsWith("_") && key !== "master" && (!parts.length || parts.includes(window.partOf(key)))) window.LXLayers.park(id, key, value);
    }
    window.updateDMX?.(); window.LXTools?.refresh();
    return say(`Parked ${plural(ids.length, "light")}${at != null ? ` at ${at}%` : parts.length ? "" : " as they are now"} — nothing moves them until unpark, not even blackout or the grand master`, "warn");
  }
  function unpark(what) {
    const t = String(what || "").trim().toLowerCase(), address = t.match(/^(?:dmx|address)\s+(\d+)\/(\d+)$/);
    const ids = t === "all" || address ? [] : idsFrom(t);
    const n = window.LXLayers.unpark(p => t === "all" || (address ? p.universe === Number(address[1]) && p.address === Number(address[2]) : ids.includes(p.id)));
    window.updateDMX?.(); window.LXTools?.refresh();
    return say(n ? "Unparked — back with the show" : "Nothing there is parked", n ? "ok" : "info");
  }
  function capture(lights) {
    const ids = idsFrom(lights);
    if (!ids.length) return say("Capture which lights? Select them, or e.g. capture 5", "warn");
    if (!(S().captured instanceof Set)) S().captured = new Set();
    ids.forEach(id => S().captured.add(id));
    window.LXTools?.refresh();
    return say(`Captured ${plural(ids.length, "light")}: cues don't move them until uncapture`, "warn");
  }
  function uncapture(lights) {
    const all = /^all$/i.test(lights || ""), had = S().captured?.size || 0;
    const ids = all || !lights ? [...(S().captured || [])] : idsFrom(lights);
    ids.forEach(id => S().captured?.delete(id));
    window.LXTools?.refresh();
    return say(had ? `Let go of ${plural(ids.length, "light")} — the next cue moves them again` : "No lights are captured", had ? "ok" : "info");
  }

  // ----------------------------------------------------------- snapshots
  // How the desk itself is laid out: the page, windows and fader page.

  const snapshots = () => (Array.isArray(S().snapshots) ? S().snapshots : (S().snapshots = []));
  const snapshotNamed = ref => { const r = String(ref).trim().toLowerCase(); return snapshots().find(x => String(x.number) === r) || snapshots().find(x => x.name.toLowerCase() === r); };
  function recordSnapshot(ref, name = "", faders = false) {
    const W = window.LXWindows, w = innerWidth || 1, h = innerHeight || 1;
    let snap = snapshotNamed(ref);
    if (!snap) { snap = { number: Number(ref) || snapshots().reduce((n, x) => Math.max(n, x.number), 0) + 1, name: "" }; snapshots().push(snap); snapshots().sort((a, b) => a.number - b.number); }
    snap.name = name || snap.name || (Number(ref) ? `Snapshot ${snap.number}` : String(ref));
    snap.page = document.querySelector(".nav-link.active[data-page]")?.dataset.page || "live";
    snap.windows = (W?.floating() || []).filter(id => id !== "prefs").map(id => { const r = W.rectOf(id); return [id, [r.x / w, r.y / h, r.w / w, r.h / h].map(v => Math.round(v * 1000) / 1000)]; });
    snap.faderPage = window.LXFaders?.page() || 0;
    if (faders) snap.faders = window.LXFaders.data().pages.map(p => p.map(f => Number(f.level) || 0)); else delete snap.faders;
    window.LXTools?.refresh();
    return say(`Snapshot ${snap.number} “${snap.name}”: this page, ${plural(snap.windows.length, "window")}${faders ? ", and where every fader is" : ""}`);
  }
  function recallSnapshot(ref) {
    const snap = typeof ref === "object" ? ref : snapshotNamed(ref), W = window.LXWindows;
    if (!snap) return say(`There's no snapshot ${ref}`, "warn");
    document.querySelector(`.nav-link[data-page="${CSS.escape(snap.page)}"]`)?.click();
    const want = new Map(snap.windows || []);
    for (const id of W.floating()) if (id !== "prefs" && !want.has(id)) W.close(id);
    want.forEach((r, id) => { if (!W.list().includes(id)) return; if (!W.isOpen(id) || W.hostOf(id)) W.open(id, { quiet: true }); W.place(id, { x: r[0] * innerWidth, y: r[1] * innerHeight, w: r[2] * innerWidth, h: r[3] * innerHeight }); });
    window.LXFaders?.setPage(snap.faderPage);
    snap.faders?.forEach((levels, p) => levels.forEach((v, i) => window.LXFaders.setFader(p * 10 + i + 1, v)));
    return say(`Snapshot ${snap.number} “${snap.name}”`);
  }

  // ---------------------------------------------------------- followspots
  // cue.spots = { "1": { who, size, colour, level, time, note } }, for the operators.

  const SPOT_FIELDS = ["who", "size", "colour", "level", "time", "note"];
  function setSpot(cueNumber, spot, text) {
    const i = cueNumber != null ? window.cueIndexOf(cueNumber) : S().currentCue, cue = S().cues?.[i];
    if (!cue) return say(cueNumber != null ? `There's no cue ${cueNumber}` : "GO a cue first, or say which: cue 5 spot 1 Elsa, half body", "warn");
    const v = String(text).trim();
    cue.spots ||= {};
    if (/^(off|none|clear)$/i.test(v)) delete cue.spots[spot];
    else cue.spots[spot] = Object.fromEntries(v.split(/\s*,\s*/).slice(0, 5).concat(v.split(/\s*,\s*/).slice(5).join(", ") || []).map((x, n) => [SPOT_FIELDS[n], x]).filter(([, x]) => x));
    if (!Object.keys(cue.spots).length) delete cue.spots;
    window.LXTools?.refresh();
    return say(`Cue ${window.formatCueNumber(cue.number)}, spot ${spot}: ${cue.spots?.[spot] ? Object.values(cue.spots[spot]).join(", ") : "nothing"}`);
  }

  // ----------------------------------------------------------- partition
  // Which lights this computer may change when it's a client (kept on it, not in the show).

  const PARTITION = "lx-partition";
  let partition = ""; try { partition = localStorage.getItem(PARTITION) || ""; } catch (_) {}
  let refusedAt = 0;
  window.LXPartition = Object.freeze({
    text: () => partition,
    set(text) { partition = String(text || "").trim(); try { localStorage.setItem(PARTITION, partition); } catch (_) {} window.LXTools?.refresh(); },
    allows: id => !partition || idsFrom(partition).includes(id),
    refused() { if (Date.now() - refusedAt > 2000) { refusedAt = Date.now(); say(`This computer can only change ${partition} (Tools → Hold)`, "warn"); } }
  });

  // ------------------------------------------------------------- commands

  const HANDLERS = [
    // Cue lists. 1/5 is just cue 5.
    [re(`(?:record|rec)(?:\\s+cue)?\\s+(\\d+)/${CUE}(?:\\s+(?:only\\s+)?((?:(?:intensity|colou?r|position|beam|shape)[\\s,+]*)+))?(?:\\s+(.+))?`), m => (m[1] === "1" ? window.parseCommand(`record cue ${m[2]}${m[4] ? ` ${m[4]}` : ""}`) : window.LXCueLists.record(m[1], m[2], m[4], partsIn(m[3])), true)],
    [re(`update(?:\\s+cue)?\\s+(\\d+)/${CUE}`), m => (m[1] === "1" ? window.parseCommand(`update cue ${m[2]}`) : listCue(m[1], m[2]) && window.LXCueLists.record(m[1], m[2]), true)],
    // ("cue 2/1 time 3" isn't a GO: it sets that cue's fade, below.)
    [re(`(?:go(?:\\s+(?:to\\s+)?cue)?|cue(?=\\s+\\S+$))\\s+(\\d+)/${CUE}(?:\\s+(?:time|in|over)\\s+(\\d*\\.?\\d+))?`), m => (m[1] === "1" ? window.goToCue(window.cueIndexOf(m[2]), m[3] ? m[3] * 1000 : null) : window.goListCue(Number(m[1]), Number(m[2]), m[3] ? m[3] * 1000 : null), true)],
    [re(`delete(?:\\s+cue)?\\s+(\\d+)/${CUE}`), m => { if (m[1] === "1") return window.parseCommand(`delete cue ${m[2]}`), true; const at = listCue(m[1], m[2]); if (at) { window.LXCueLists.removeCue(at.list, at.cue); say(`Deleted cue ${m[1]}/${m[2]}`); } return true; }],
    [re(`cue\\s+(\\d+)/${CUE}\\s+(name|time|fade|delay|follow|hang|link|loop|command|curve)\\s*(.*)`), m => setListCue(m[1], m[2], m[3], m[4])],
    [/^(?:go\s+list\s+(\d+)|(?:cue\s+)?list\s+(\d+)\s+go)$/i, m => (window.listTransport(Number(m[1] || m[2]), "go"), true)],
    [/^(?:back\s+list\s+(\d+)|(?:cue\s+)?list\s+(\d+)\s+back)$/i, m => (window.listTransport(Number(m[1] || m[2]), "back"), true)],
    [/^(?:release|off|stop)\s+(?:all\s+)?(?:cue\s+)?lists$/i, () => (window.listTransport("all", "release") || say("No other cue list is playing", "info"), true)],
    [/^(?:(?:release|off|stop)\s+(?:cue\s+)?list\s+(\d+)|(?:cue\s+)?list\s+(\d+)\s+(?:release|off))(?:\s+(?:in|time|over)\s+(\d*\.?\d+))?$/i, m => (window.listTransport(Number(m[1] || m[2]), "release", m[3] ? m[3] * 1000 : null), true)],
    [/^delete\s+(?:cue\s+)?list\s+(\d+)$/i, m => (deleteList(m[1]), true)],
    [/^(?:cue\s+)?list\s+(\d+)\s*(?:@|at)\s*(full|out|\d+)%?$/i, m => setList(m[1], "level", m[2])],
    [/^(?:cue\s+)?list\s+(\d+)\s+(name|priority|only|highest|latest|everything)\s*(.*)$/i, m => setList(m[1], m[2].toLowerCase(), m[3])],
    [/^(?:list\s+)?cue\s+lists$/i, () => say(window.LXCueLists.lists().map(l => `${l.number} ${l.name} (${plural(l.cues.length, "cue")}${window.LXCueLists.active(l) >= 0 ? ", playing" : ""})`).join(" · ") || "Only the main cue list. Select some lights and record 2/1 to start another", "info")],
    // Blind
    [re(`(?:blind|edit blind|blind edit)(?:\\s+cue)?\\s+((?:\\d+/)?${CUE.slice(1, -1).replace("|", "|(?:\\d+/)?")})`), m => (window.LXBlindEdit.open(m[1]), true)],
    [/^blind\s+(?:save|update|record)$/i, () => window.LXBlindEdit.save()],
    [/^blind\s+(?:close|exit|off|done|end)$/i, () => (window.LXBlindEdit.editing() ? window.LXBlindEdit.close() : window.parseCommand("live"), true)],
    [/^blind\s+(next|last|prev|previous)$/i, m => (window.LXBlindEdit.step(/next/i.test(m[1]) ? 1 : -1), true)],
    // Presets and palettes
    [/^(?:record|rec)\s+preset\s+(.+)$/i, m => { const old = presets().find(p => p.name.toLowerCase() === m[1].trim().toLowerCase()); const r = old ? window.Palettes.update(old.name) : window.Palettes.record(m[1], "Preset"); return result(r, `${old ? "Updated" : "Recorded"} preset ${presets().indexOf(r.palette) + 1} “${r.palette?.name}”: ${plural(r.palette?.fixtures.length || 0, "light")}`); }],
    [/^update\s+preset\s+(.+)$/i, m => { const p = presetNamed(m[1]); return p ? result(window.Palettes.update(p.name), `Updated preset “${p.name}”`) : say(`There's no preset ${m[1]}`, "warn"); }],
    [/^delete\s+preset\s+(.+)$/i, m => { const p = presetNamed(m[1]); return p ? result(window.Palettes.delete(p.name), `Deleted preset “${p.name}”`) : say(`There's no preset ${m[1]}`, "warn"); }],
    [/^(?:list\s+)?presets$/i, () => say(presets().map((p, i) => `${i + 1} ${p.name}`).join(" · ") || "No presets yet: select some lights and record preset NAME", "info")],
    [/^preset\s+(.+)$/i, m => { const p = presetNamed(m[1]); if (!p) return say(`There's no preset ${m[1]}`, "warn"); const r = window.Palettes.apply(p.name); return r.ok || say(r.message, "warn"); }],
    [/^update\s+palettes$/i, () => { const done = window.LXPaletteLinks.updateChanged(); return say(done.length ? `Updated ${done.map(n => `“${n}”`).join(", ")} from the lights` : "No light has been changed since a palette was put on it", done.length ? "ok" : "warn"); }],
    [/^(lock|unlock)\s+(?:palette|preset)\s+(.+)$/i, m => { const p = palette(m[2]); if (!p) return true; if (/^un/i.test(m[1])) delete p.locked; else p.locked = true; window.Palettes.refresh(); return say(`Palette “${p.name}” ${p.locked ? "locked — it can't be updated until you unlock it" : "unlocked"}`); }],
    [/^palette\s+(.+?)\s+(absolute|linked)$/i, m => { const p = palette(m[1]); if (!p) return true; if (/abs/i.test(m[2])) p.absolute = true; else delete p.absolute; window.Palettes.refresh(); return say(p.absolute ? `Palette “${p.name}” is absolute: cues keep the values, and don't follow it when it's updated` : `Palette “${p.name}” is linked: cues recorded with it from now on follow it`); }],
    [/^(?:where\s+(?:is\s+)?palette\s+(.+)|palette\s+(.+?)\s+used)$/i, m => { const p = palette(m[1] || m[2]); if (!p) return true; const cues = window.LXPaletteLinks.usedIn(p); return say(cues.length ? `“${p.name}” is in cue${cues.length === 1 ? "" : "s"} ${cues.join(", ")}` : `No cue is linked to “${p.name}”`, "info"); }],
    [/^(?:update\s+)?trace$/i, trace],
    // Macros
    [/^learn\s+macro\s*(.*)$/i, m => window.LXMacros.learn(m[1])],
    [/^learn\s+(?:stop|done|end|macro\s+stop)$/i, () => window.LXMacros.learnStop()],
    [/^(?:record|save)\s+macro\s+(.+?)\s*(?:=|:)\s*(.+)$/i, m => { const x = window.LXMacros.save(m[1], m[2].replace(/\s*;\s*/g, "\n")); return say(`Macro ${x.number} “${x.name}” saved`); }],
    [/^delete\s+macro\s+(.+)$/i, m => { const x = window.LXMacros.find(m[1]); if (!x) return say(`There's no macro ${m[1]}`, "warn"); window.LXMacros.remove(x); return say(`Deleted macro ${x.number} “${x.name}”`); }],
    [/^stop\s+macros?$/i, () => (window.LXMacros.stopAll(), true)],
    [/^(?:list\s+)?macros$/i, () => say(window.LXMacros.list().map(x => `${x.number} ${x.name}`).join(" · ") || "No macros yet: learn macro NAME", "info")],
    [/^(?:run\s+)?macro\s+(.+)$/i, m => (window.LXMacros.run(m[1]), true)],
    // Snapshots
    [/^record\s+snapshot\s+(.+?)(\s+with\s+faders)?$/i, m => { const x = m[1].match(/^(\d+)(?:\s+(.+))?$/); return x ? recordSnapshot(x[1], x[2], Boolean(m[2])) : recordSnapshot(m[1], "", Boolean(m[2])); }],
    [/^delete\s+snapshot\s+(.+)$/i, m => { const x = snapshotNamed(m[1]); if (!x) return say(`There's no snapshot ${m[1]}`, "warn"); S().snapshots = snapshots().filter(y => y !== x); window.LXTools?.refresh(); return say(`Deleted snapshot “${x.name}”`); }],
    [/^(?:list\s+)?snapshots$/i, () => say(snapshots().map(x => `${x.number} ${x.name}`).join(" · ") || "No snapshots yet: record snapshot 1 NAME", "info")],
    [/^snapshot\s+(.+)$/i, m => recallSnapshot(m[1])],
    // Park and capture
    [/^park\s+(?:dmx|address)\s+(\d+)\/(\d+)\s*(?:@|at)\s*(\d+)$/i, m => { const [, u, a, v] = m.map(Number); if (!(u >= 1 && u <= 10 && a >= 1 && a <= 512)) return say("A DMX address is universe/address, e.g. 1/34", "warn"); window.LXLayers.parkAddress(u, a, Math.min(255, v)); window.updateDMX?.(); window.LXTools?.refresh(); return say(`Parked DMX ${u}/${a} at ${Math.min(255, v)}`, "warn"); }],
    [re(`park(?:\\s+${LIGHTS})?\\s*(?:@|at)\\s*(full|out|\\d+)%?`), m => park(m[1], [], level(m[2]))],
    [re(`park(?:\\s+${LIGHTS})?((?:\\s+(?:intensity|colou?r|position|beam|shape))*)`), m => park(m[1], partsIn(m[2]), null)],
    [/^(?:list\s+)?parked$/i, () => { const ids = [...new Set(window.LXLayers.parked().filter(p => p.id).map(p => p.id))], dmx = window.LXLayers.parked().filter(p => p.address); return say(ids.length || dmx.length ? `Parked: ${[numbersOf(ids) && `lights ${numbersOf(ids)}`, ...dmx.map(p => `DMX ${p.universe}/${p.address} at ${p.value}`)].filter(Boolean).join(" · ")}` : "Nothing is parked", "info"); }],
    [/^unpark(?:\s+(.+))?$/i, m => unpark(m[1])],
    [re(`capture(?:\\s+${LIGHTS})?`), m => capture(m[1])],
    [re(`(?:uncapture|release captured?)(?:\\s+(all|${LIGHTS.slice(1, -1)}))?`), m => uncapture(m[1])],
    // Followspots
    [re(`cue\\s+${CUE}\\s+spot\\s+(\\d+)\\s+(.+)`), m => setSpot(m[1], m[2], m[3])],
    [/^spot\s+(\d+)\s+(.+)$/i, m => setSpot(null, m[1], m[2])],
    [/^(?:spot\s+sheet|print\s+spots?|followspot\s+sheet)$/i, () => (window.LXTools.spotSheet(), true)],
    // Cue options
    [re(`cue\\s+${CUE}\\s+assert(?:\\s+(on|off))?`), m => { const c = S().cues?.[window.cueIndexOf(m[1])]; if (!c) return say(`There's no cue ${m[1]}`, "warn"); if (/off/i.test(m[2] || "")) delete c.assert; else c.assert = true; window.renderCues?.(); return say(`Cue ${m[1]} ${c.assert ? "asserts: it takes every light back from the other cue lists" : "no longer asserts"}`); }],
    [re(`cue\\s+${CUE}\\s+colou?r\\s*path\\s+(straight|wheel)`), m => { const c = S().cues?.[window.cueIndexOf(m[1])]; if (!c) return say(`There's no cue ${m[1]}`, "warn"); if (/straight/i.test(m[2])) c.colourPath = "straight"; else delete c.colourPath; window.renderCues?.(); return say(`Cue ${m[1]} colours fade ${c.colourPath ? "straight across, like two lights crossfading" : "round the colour wheel"}`); }],
    // Selecting by question
    [re(`select\\s+(?:in|used in)\\s+cue\\s+${CUE}`), m => { const i = window.cueIndexOf(m[1]); return i < 0 ? say(`There's no cue ${m[1]}`, "warn") : select([...window.LXTracking.look(i).fixtureMap].filter(([, st]) => Number(st.intensity) > 0).map(([id]) => id), `on in cue ${m[1]}`); }],
    [re(`select\\s+(?:moving|changing)\\s+in\\s+cue\\s+${CUE}`), m => { const i = window.cueIndexOf(m[1]); if (i < 0) return say(`There's no cue ${m[1]}`, "warn"); const before = window.LXTracking.before(i), look = window.LXTracking.look(i).fixtureMap; return select([...look].filter(([id, st]) => { const was = before?.fixtureMap.get(id) || {}; return Object.keys(st).some(k => JSON.stringify(st[k]) !== JSON.stringify(was[k])); }).map(([id]) => id), `changing in cue ${m[1]}`); }],
    [/^select\s+(?:with\s+)?palette\s+(.+)$/i, m => { const p = palette(m[1]); return p ? select(window.LXPaletteLinks.lightsUsing(p), `in “${p.name}”`) : true; }],
    [/^select\s+never\s+used$/i, () => { const used = new Set(); window.LXTracking.all().forEach(l => l.fixtureMap.forEach((st, id) => { if (Number(st.intensity) > 0) used.add(id); })); window.LXCueLists.lists().forEach(l => l.cues.forEach(c => c.fixtureStates.forEach(([id, st]) => { if (Number(st.intensity) > 0) used.add(id); }))); return select(fixtures().map(f => f.id).filter(id => !used.has(id)), "that no cue turns on"); }],
    // Partition, sheets
    [/^partition(?:\s+(.+))?$/i, m => { if (m[1]) window.LXPartition.set(/^(off|none|all)$/i.test(m[1]) ? "" : m[1]); return say(window.LXPartition.text() ? `As a client, this computer can only change ${window.LXPartition.text()}` : "No partition: this computer can change every light", "info"); }],
    [/^(?:tools|page\s+tools)$/i, () => (window.LXTools.show(), true)],
    [/^(?:my\s+sheets?|sheets?)(?:\s+(.+))?$/i, m => (window.LXTools.show("sheet", m[1]), true)]
  ];

  function handle(raw) {
    const text = String(raw ?? "").trim().replace(/\s+/g, " ");
    for (const [pattern, run] of HANDLERS) { const m = text.match(pattern); if (m) { run(m); return true; } }
    return false;
  }

  LXCommands.use("tools", previous => function (raw) {
    const text = String(raw ?? "").trim();
    if (text && !/^learn\b/i.test(text)) window.LXMacros.heard(text);
    return handle(text) ? true : previous.apply(this, arguments);
  });

  // ---------------------------------------------------- suggestions and help

  const COMMANDS = [
    ["record 2/1 <text?>", "record the selected lights into cue list 2", "Cue lists"], ["go list <list>", "GO on another cue list", "Cue lists"], ["go <listcue>", "go to a cue in another list", "Cue lists"],
    ["release list <list>", "its lights go back to the show", "Cue lists"], ["release lists", "every other list lets go", "Cue lists"], ["list <list> @ <level>", "a list's own master", "Cue lists"],
    ["list <list> name <text>", "name a list", "Cue lists"], ["list <list> priority <number>", "who wins when two lists have a light (1–10)", "Cue lists"], ["list <list> highest", "brighter wins, instead of latest", "Cue lists"], ["list <list> only <part>", "the list only plays this part of a look", "Cue lists"],
    ["cue <listcue> time <sec>", "a list cue's fade", "Cue lists"], ["cue <listcue> follow <sec|off>", "the next one plays by itself", "Cue lists"], ["cue <listcue> link <number>", "jump back, to loop a list", "Cue lists"], ["cue lists", "what lists there are", "Cue lists"], ["delete list <list>", "remove a list", "Cue lists"],
    ["blind <cue>", "edit a cue while the show carries on", "Blind"], ["blind save", "keep the changes", "Blind"], ["blind close", "back to the stage", "Blind"], ["blind next", "edit the cue after", "Blind"],
    ["record preset <text>", "everything about the selected lights", "Palettes"], ["preset <preset>", "put a preset on (all its lights if none are selected)", "Palettes"], ["update preset <preset>", "re-record it from the lights", "Palettes"], ["delete preset <preset>", "remove a preset", "Palettes"],
    ["record colour palette <text>", "just the colour, each light's own", "Palettes"], ["record position palette <text>", "just the position, each light's own", "Palettes"], ["update palettes", "changed lights update the palettes they came from", "Palettes"],
    ["lock palette <palette>", "it can't be updated by mistake", "Palettes"], ["unlock palette <palette>", "it can be updated again", "Palettes"], ["palette <palette> absolute", "cues don't follow this palette", "Palettes"], ["palette <palette> used", "which cues use it", "Palettes"],
    ["trace", "changes go back to the cue that first set them", "Cues"], ["cue <cue> assert", "take every light back from other lists", "Cue options"], ["cue <cue> colour path straight", "fade colours across, not round the wheel", "Cue options"],
    ["learn macro <text>", "type commands, then learn stop", "Macros"], ["learn stop", "save what was typed as a macro", "Macros"], ["macro <macro>", "run a macro", "Macros"], ["stop macros", "stop every running macro", "Macros"], ["delete macro <macro>", "remove a macro", "Macros"],
    ["record snapshot <number> <text?>", "save the page and windows as they are", "Snapshots"], ["snapshot <snapshot>", "put them back", "Snapshots"],
    ["park <fixture> @ <level>", "hold a light, whatever the show does", "Park"], ["park", "hold the selected lights as they are", "Park"], ["park dmx 1/34 @ 255", "hold one DMX address", "Park"], ["unpark all", "let everything go", "Park"], ["parked", "what's parked", "Park"],
    ["capture", "cues don't move the selected lights", "Park"], ["uncapture", "cues move them again", "Park"], ["partition <text>", "the lights this computer can change, as a client", "Park"],
    ["cue <cue> spot 1 <text>", "a followspot call: who, size, colour, level, time", "Followspots"], ["spot sheet", "print the followspot cue sheet", "Followspots"],
    ["select in cue <cue>", "lights on in a cue", "Select"], ["select moving in cue <cue>", "lights a cue changes", "Select"], ["select palette <palette>", "lights with a palette on", "Select"], ["select never used", "lights no cue turns on", "Select"],
    ["tools", "the Tools page", "Windows"], ["my sheet", "your own magic sheet", "Windows"]
  ];
  function slot(type) {
    switch (type) {
      case "list": return window.LXCueLists.lists().map(l => [String(l.number), l.name, "LIST"]);
      case "listcue": return window.LXCueLists.lists().flatMap(l => l.cues.map(c => [`${l.number}/${window.formatCueNumber(c.number)}`, c.name, "CUE"]));
      case "preset": return presets().map((p, i) => [String(i + 1), p.name, "PRESET"]);
      case "macro": return window.LXMacros.list().map(m => [String(m.number), m.name, "MACRO"]);
      case "snapshot": return snapshots().map(s => [String(s.number), s.name, "SNAPSHOT"]);
      default: return null;
    }
  }
  const REFERENCE = [
    ["Other cue lists", [["record 2/1 Fire", "the selected lights go into cue 1 of list 2, a list with its own GO"], ["go list 2", "GO on list 2"], ["go 2/3", "straight to its cue 3"], ["release list 2", "its lights go back to the show"], ["list 2 @ 50", "its own master"], ["cue 2/3 link 1", "jump back to cue 1, to loop"], ["cue 2/1 follow 0.5", "the next plays by itself"], ["list 2 highest", "brighter wins (list 2 latest: the last to move a light wins)"]]],
    ["Edit blind", [["blind 5", "edit cue 5 while the show carries on"], ["blind save", "keep the changes"], ["blind next", "the cue after"], ["blind close", "back to the stage"]]],
    ["Presets & palettes", [["record preset Balcony", "everything about the selected lights"], ["preset 1", "put it on"], ["record position palette Throne", "each light's own position"], ["update palettes", "changed lights update the palettes they came from"], ["palette Blue used", "which cues use it"], ["lock palette Blue", "it can't be updated by mistake"], ["trace", "changes go back to the cue that first set them"]]],
    ["Macros & snapshots", [["learn macro Preshow", "type the commands, then learn stop"], ["macro 1", "run it (a cue's command can be this too)"], ["record snapshot 1 Tech", "save the page and windows as they are"], ["snapshot 1", "put them back"]]],
    ["Park & capture", [["park 5 @ 30", "hold a light at 30%, even through blackout"], ["unpark all", "let everything go"], ["capture 5", "cues don't move light 5"], ["uncapture", "they do again"], ["partition 1 thru 10", "as a client, this computer can only change these"]]],
    ["Followspots", [["cue 5 spot 1 Elsa, half body, lavender, 80%, 2s", "a call for the operator"], ["spot sheet", "print them all"]]]
  ];

  window.LXToolCommands = Object.freeze({ handle, COMMANDS, REFERENCE, slot, presets, snapshots, recordSnapshot, recallSnapshot, setSpot, SPOT_FIELDS, idsFrom, numbersOf, setListCue, setList, deleteList });
})();
