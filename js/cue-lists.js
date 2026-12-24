"use strict";

/*
 * More cue lists, playing on top of the main one.
 *
 * The main cue list (State.cues) is list 1. Others are numbered 2 up, and
 * their cues are written 2/1, 2/2… A list only holds the lights you put in
 * it, so a flickering fire, the band or the followspots can run on their own
 * GO while the show carries on underneath.
 *
 *   State.cueLists = [{ id, number, name, cues, level, priority, highest, only }]
 *
 * A list cue has the same shape as a main one (js/cues.js): number, name,
 * fade, delay, timing, curve, rate, partDelays, follow, link, loop, macro,
 * and fixtureStates as [id, {values}] pairs. Values track on down the list.
 *
 * Who has a light? The latest to move it, as on an Eos:
 *   - a list's GO takes the lights in its cue
 *   - a main cue that moves one of those values takes it back (one that just
 *     tracks it leaves it with the list; an assert cue takes everything)
 *   - releasing a list fades its lights back to whatever the show has now
 * With `highest` on, the list's intensity is never taken: the brighter of the
 * two wins. When two lists have the same light the higher priority wins, then
 * the later GO.
 *
 * js/output-layers.js adds the lists to the output; nothing here changes the
 * programmer or the main cues.
 */
(function () {
  if (window.LXCueLists) return;
  const S = () => window.State || {};
  const say = (m, t = "ok") => (window.log?.(m, t), true);
  const label = n => window.formatCueNumber(n);
  const clone = v => JSON.parse(JSON.stringify(v));
  const lists = () => (Array.isArray(S().cueLists) ? S().cueLists : (S().cueLists = []));
  const byNumber = n => lists().find(l => l.number === Number(n)) || null;
  const cueIn = (list, number) => list?.cues.find(c => Math.abs(c.number - Number(number)) < 1e-6) || null;

  // What each list is doing: { index, at, values: Map(id -> { key: {v, w, …} }) }.
  // v is the value, w how much of it shows (0 = the show underneath, 1 = the list).
  const playing = new Map();
  let clock = 0; // which GO came last

  function create(number, name = "") {
    number = Math.round(Number(number));
    if (!(number >= 2 && number <= 999)) { say("Cue lists are numbered 2 to 999 (list 1 is the main cue list)", "warn"); return null; }
    let list = byNumber(number);
    if (!list) {
      list = { id: `list-${Date.now()}-${number}`, number, name: name || `List ${number}`, cues: [], level: 100, priority: 5 };
      lists().push(list);
      lists().sort((a, b) => a.number - b.number);
    }
    return list;
  }

  // ------------------------------------------------------------- playback

  // What a list has at cue `index`: every value up to and including it.
  function look(list, index) {
    const out = new Map();
    for (const cue of list.cues.slice(0, index + 1)) for (const [id, part] of cue.fixtureStates || []) {
      const values = {};
      for (const [key, value] of Object.entries(part || {})) if (!list.only?.length || list.only.includes(window.partOf(key))) values[key] = value;
      out.set(id, { ...out.get(id), ...values });
    }
    return out;
  }

  function runOf(list) {
    if (!playing.has(list.id)) playing.set(list.id, { index: -1, at: 0, values: new Map(), frame: null, timer: null, loops: new Map() });
    return playing.get(list.id);
  }

  // Every value keeps its own timing and start, so a main cue can be taking one
  // back while the list's own cue is still fading another in.
  function animate(list, timing, done) {
    const run = runOf(list); let start = performance.now();
    window.LXClock.cancel(run.frame);
    let was = start;
    const step = now => {
      let moving = false;
      // The rate master and freeze (js/playback-master.js) move the starts instead of the clock.
      const late = Math.max(0, now - was) * (1 - (window.LXPace?.speed() ?? 1));
      was = Math.max(was, now);
      if (late) { start += late; run.values.forEach(keys => { for (const k of Object.values(keys)) if (k.p < 1) k.start += late; }); }
      run.values.forEach((keys, id) => {
        for (const [key, k] of Object.entries(keys)) {
          if (k.p < 1) {
            const elapsed = now - k.start;
            k.p = elapsed >= k.timing.total ? 1 : window.cueProgress(k.timing, key, elapsed, id, k.rising);
            k.w = k.fromW + (k.toW - k.fromW) * k.p;
            k.v = typeof k.toV === "number" && typeof k.fromV === "number" ? k.fromV + (k.toV - k.fromV) * k.p : k.p < 1 ? k.fromV : k.toV;
          }
          if (k.p < 1) moving = true;
          else if (k.toW === 0) delete keys[key];
        }
        if (!Object.keys(keys).length) run.values.delete(id);
      });
      if (moving || now - start < timing.total) run.frame = window.LXClock.frame(step);
      else run.frame = null;
      output();
      if (run.frame != null) return;
      if (run.index < 0 && !run.values.size) playing.delete(list.id);
      done?.();
    };
    step(start);
  }

  function output() { window.updateDMX?.(); window.sendToVisualizer?.(); }

  // Fade one value of a list to v at weight w, in this timing.
  function aim(keys, key, v, w, timing) {
    const now = keys[key] || { v, w: 0 };
    keys[key] = { fromV: now.v, toV: v, v: now.v, fromW: now.w, toW: w, w: now.w, p: 0, rising: w < now.w ? false : w > now.w || Number(v) >= Number(now.v), timing, start: performance.now() };
  }

  function go(list, index, forceFade = null) {
    const cue = list?.cues[index];
    if (!cue) return say(list ? `List ${list.number} has no cue there` : "No such cue list", "warn"), false;
    return window.LXStage.run(() => {
      const run = runOf(list);
      clearTimeout(run.timer);
      if (window.LXPace?.frozen()) window.LXPace.freeze(false, true);
      if (forceFade == null && window.LXPace?.timesOff()) forceFade = 0;
      const timing = window.cueTiming(cue, forceFade);
      const target = look(list, index);
      run.index = index;
      run.at = ++clock;
      target.forEach((values, id) => {
        if (!run.values.has(id)) run.values.set(id, {});
        for (const [key, value] of Object.entries(values)) aim(run.values.get(id), key, value, 1, timing);
      });
      // Anything it had that this cue doesn't: back to the show.
      run.values.forEach((keys, id) => { for (const key of Object.keys(keys)) if (!(key in (target.get(id) || {})) && keys[key].toW !== 0) aim(keys, key, keys[key].v, 0, timing); });
      follow(list, cue, "go");
      animate(list, timing, () => follow(list, cue, "complete"));
      say(`List ${list.number} cue ${label(cue.number)}${cue.name ? ` “${cue.name}”` : ""}`);
      if (cue.macro) window.runCueMacro?.(cue, index);
      changed();
      return true;
    });
  }

  function follow(list, cue, when) {
    if (!cue.followEnabled || (cue.followMode === "go" ? "go" : "complete") !== when) return;
    const run = runOf(list);
    const fire = () => { if (window.LXPace?.frozen()) run.timer = setTimeout(fire, 100); else if (list.cues[run.index] === cue) next(list, true); };
    run.timer = setTimeout(fire, Math.max(0, Number(cue.follow) || 0) * 1000);
  }

  // The cue after the one playing: its link (looping), else the next enabled one.
  function after(list, take) {
    const run = playing.get(list.id), index = run ? run.index : -1, cue = list.cues[index];
    if (cue?.link != null) {
      const to = list.cues.indexOf(cueIn(list, cue.link)), loops = Math.floor(Number(cue.loop) || 0), taken = run.loops.get(cue) || 0;
      if (to >= 0 && (!loops || taken < loops)) { if (take) run.loops.set(cue, taken + 1); return to; }
      if (take) run.loops.delete(cue);
    }
    for (let i = index + 1; i < list.cues.length; i++) if (!list.cues[i].disabled) return i;
    return -1;
  }
  function next(list, quiet = false) {
    const i = after(list, true);
    if (i < 0) { if (!quiet) say(list.cues.length ? `End of list ${list.number}` : `List ${list.number} has no cues yet — record ${list.number}/1`, "warn"); return false; }
    return go(list, i);
  }
  function back(list) {
    const at = playing.get(list.id)?.index ?? -1;
    if (at <= 0) return say(`List ${list.number} is at the top — release list ${list.number} to let its lights go`, "warn"), false;
    return go(list, at - 1);
  }

  // The list's lights go back to the show.
  function release(list, ms = null, quiet = false) {
    const run = playing.get(list?.id);
    if (!run) return false;
    return window.LXStage.run(() => {
      clearTimeout(run.timer);
      run.index = -1;
      run.loops.clear();
      const timing = window.cueTiming({ fade: ms ?? window.LXPrefs?.get("clearFadeMs") ?? 1000 });
      run.values.forEach(keys => { for (const key of Object.keys(keys)) aim(keys, key, keys[key].v, 0, timing); });
      animate(list, timing);
      if (!quiet) say(`List ${list.number} released — its lights are back with the show`);
      changed();
      return true;
    });
  }
  function releaseAll(ms = null, quiet = false) {
    let n = 0;
    for (const list of lists()) if (release(list, ms, true)) n++;
    // Lists deleted while they were playing.
    playing.forEach((run, id) => { if (!lists().some(l => l.id === id)) { clearTimeout(run.timer); window.LXClock.cancel(run.frame); playing.delete(id); } });
    if (n && !quiet) say(`${n} cue list${n === 1 ? "" : "s"} released`);
    return n;
  }

  // A main cue moved these values: they're the show's again, in the main cue's time.
  function mainMoved(moves, timing) {
    if (!playing.size) return;
    for (const list of lists()) {
      const run = playing.get(list.id);
      if (!run) continue;
      let took = false;
      for (const [id, part] of moves) {
        const keys = run.values.get(id);
        if (!keys) continue;
        for (const key of Object.keys(part || {})) {
          if (!keys[key] || keys[key].toW === 0 || (list.highest && window.partOf(key) === "intensity")) continue;
          aim(keys, key, keys[key].v, 0, timing);
          took = true;
        }
      }
      if (took && run.frame == null) animate(list, timing);
    }
  }
  // Put the lists into the output (js/output-layers.js).
  function layer(edit, mix) {
    if (!playing.size) return;
    const order = lists().filter(l => playing.has(l.id)).sort((a, b) => (a.priority || 5) - (b.priority || 5) || playing.get(a.id).at - playing.get(b.id).at);
    for (const list of order) {
      const level = Math.max(0, Math.min(100, Number(list.level ?? 100))) / 100;
      playing.get(list.id).values.forEach((keys, id) => {
        const state = edit(id);
        if (!state) return;
        // A light the show has dark comes up in the list's colour, not changing to it.
        const dark = !(Number(state.intensity) > 0);
        for (const [key, k] of Object.entries(keys)) {
          if (window.partOf(key) === "intensity") {
            const value = k.v * level;
            state[key] = list.highest ? Math.max(Number(state[key]) || 0, value * k.w) : mix(state[key], value, k.w);
          } else state[key] = mix(state[key], k.v, dark && k.w > 0 ? 1 : k.w);
        }
      });
    }
  }

  // ------------------------------------------------------------ recording

  // The lights to record: the selected ones, or with nothing selected
  // everything changed by hand since the live cue.
  function toRecord(parts) {
    const wanted = key => !key.startsWith("_") && key !== "master" && (!parts?.length || parts.includes(window.partOf(key)));
    const s = S(), out = [];
    window.finishFade?.();
    const pick = (id, state) => { const values = Object.fromEntries(Object.entries(state || {}).filter(([k, v]) => wanted(k) && v != null)); if (Object.keys(values).length) out.push([id, clone(values)]); };
    if (s.selected?.size) s.selected.forEach(id => { if (s.fixtures.some(f => f.id === id)) pick(id, s.fixtureStates.get(id)); });
    else window.LXFastProgramming.changedValues(s.fixtures.map(f => f.id), null).forEach((values, id) => {
      // A light dark before and after hasn't really been set.
      if (Object.keys(values).length && (Number(s.fixtureStates.get(id)?.intensity) > 0 || "intensity" in values)) pick(id, values);
    });
    return out;
  }

  function record(listNumber, cueNumber, name = "", parts = null) {
    const number = window.parseCueNumber(cueNumber);
    if (number == null) return say("Cue numbers are 0.001 or more, e.g. 2/5 or 2/1.5", "warn"), false;
    const states = toRecord(parts);
    if (!states.length) return say("Select the lights for this list first (it only holds the lights you put in it)", "warn"), false;
    const list = create(listNumber);
    if (!list) return false;
    let cue = cueIn(list, number);
    const isNew = !cue;
    if (isNew) {
      cue = { number, name: name || `Cue ${label(number)}`, fade: Number(window.LXPrefs?.get("cueFadeMs") ?? 800), fixtureStates: [] };
      list.cues.push(cue);
      list.cues.sort((a, b) => a.number - b.number);
      const run = playing.get(list.id);
      if (run && run.index >= list.cues.indexOf(cue)) run.index++;
    } else if (name) cue.name = name;
    cue.fixtureStates = states;
    const refs = window.LXPaletteLinks?.refsFor(states);
    if (refs) cue.refs = refs; else delete cue.refs;
    changed();
    return say(`${isNew ? "Recorded" : "Updated"} cue ${list.number}/${label(number)}: ${states.length} light${states.length === 1 ? "" : "s"}. Clear the programmer, then go list ${list.number} to play it`);
  }

  // Changes made to a list cue blind (js/blind-edit.js): Map(id -> values).
  function storeChanges(cue, changes) {
    changes.forEach((values, id) => {
      const entry = cue.fixtureStates.find(e => String(e[0]) === String(id));
      if (entry) Object.assign(entry[1], clone(values)); else cue.fixtureStates.push([id, clone(values)]);
    });
    const refs = window.LXPaletteLinks?.refsFor(cue.fixtureStates);
    if (refs) cue.refs = refs; else delete cue.refs;
    changed();
  }

  function removeCue(list, cue) {
    const i = list.cues.indexOf(cue), run = playing.get(list.id);
    if (i < 0) return false;
    if (run && run.index === i) release(list, null, true);
    else if (run && run.index > i) run.index--;
    list.cues.splice(i, 1);
    changed();
    return true;
  }
  function removeList(list) {
    const run = playing.get(list.id);
    if (run) { clearTimeout(run.timer); window.LXClock.cancel(run.frame); playing.delete(list.id); }
    S().cueLists = lists().filter(l => l !== list);
    changed();
    output();
  }

  // ----------------------------------------------- a second computer's view

  // What's playing, for the computers following this one, and following it.
  const running = () => lists().filter(l => (playing.get(l.id)?.index ?? -1) >= 0).map(l => ({ id: l.id, index: playing.get(l.id).index, at: playing.get(l.id).at }));
  let followed = "";
  function follow_(state) {
    const key = JSON.stringify(state || []);
    if (key === followed) return;
    followed = key;
    for (const list of lists()) {
      const theirs = (state || []).find(x => x.id === list.id);
      const mine = playing.get(list.id)?.index ?? -1;
      if (theirs && theirs.index !== mine) go(list, theirs.index); else if (!theirs && mine >= 0) release(list, null, true);
      // (Their GOs decide what follows, not a timer here.)
      clearTimeout(playing.get(list.id)?.timer);
    }
  }

  function changed() { window.LXTools?.refresh(); window.dispatchEvent(new CustomEvent("lx-cue-lists")); }

  // By name, so a second computer's GO is passed to the main one (js/session.js).
  window.goListCue = (listNumber, cueNumber, forceFade = null) => {
    const list = byNumber(listNumber), cue = cueIn(list, cueNumber);
    if (!cue) return say(list ? `List ${listNumber} has no cue ${cueNumber}` : `There's no cue list ${listNumber}`, "warn"), false;
    return go(list, list.cues.indexOf(cue), forceFade);
  };
  window.listTransport = (listNumber, what, ms = null) => {
    if (listNumber === "all") return releaseAll(ms);
    const list = byNumber(listNumber);
    if (!list) return say(`There's no cue list ${listNumber}`, "warn"), false;
    return what === "go" ? next(list) : what === "back" ? back(list) : release(list, ms) || (say(`List ${listNumber} isn't playing`, "info"), false);
  };

  window.LXCueLists = Object.freeze({
    lists, byNumber, cueIn, create, record, storeChanges, removeCue, removeList, look, releaseAll, mainMoved, layer,
    running, follow: follow_, changed, active: list => playing.get(list.id)?.index ?? -1, next: list => after(list, false), holds: (list, id) => playing.get(list.id)?.values.has(id) || false
  });
})();
