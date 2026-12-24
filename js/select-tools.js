"use strict";

/*
 * Choosing lights, and trying things on them.
 *
 *   1 thru 10 odd           every other light (even, every 3, first half, last half)
 *   group Front reverse     the same lights the other way round, for fans and effects
 *   … shuffle, mirror out, mirror in        in a random order, or from the middle or ends
 *   query on and colour     lights that match: see TERMS below
 *   1 thru 10 pan 90 thru 160 [mirror]      spread any value, or red thru blue, across them
 *   cue 5 delay 0 thru 3    the selected lights start one after another over 3 seconds
 *   flash / flash off       the selected lights blink, to find them (GO stops it too)
 *   warmer 10, cooler 10, paler 20, deeper 20, tint green 15
 *   staging on              nothing you do reaches the lights…
 *   execute 3               …until this, over 3 seconds (staging off throws it away)
 *
 * A selection arranged here keeps its order: LXSelect.arranged() is the list,
 * or null when the lights are just selected.
 */
(function () {
  if (window.LXSelect) return;
  const S = () => window.State || {};
  const say = (m, t = "ok") => (window.log?.(m, t), true);
  const clone = v => JSON.parse(JSON.stringify(v ?? null));
  const fixtures = () => (S().fixtures || []).filter(f => f && f.id != null);
  const defOf = f => window.getFixtureDefinition?.(f) || {};
  const mapOf = f => defOf(f).map || {};
  const stateOf = id => S().fixtureStates?.get(id) || {};
  const count = n => `${n} light${n === 1 ? "" : "s"}`;
  const numbers = ids => ids.map(id => fixtures().find(f => f.id === id)?.fixtureNumber).join(", ");

  let arrangedSet = null; // the Set we put in State.selected, to tell it's still ours
  // (Selecting the usual way always makes a new Set, or changes this one.)
  let arrangedIds = [];
  const arranged = () => (arrangedSet && S().selected === arrangedSet && arrangedSet.size === arrangedIds.length ? [...arrangedIds] : null);
  const byNumber = ids => { const at = new Map(fixtures().map(f => [f.id, Number(f.fixtureNumber)])); return [...ids].filter(id => at.has(id)).sort((a, b) => at.get(a) - at.get(b)); };
  const current = () => arranged() || byNumber(S().selected || []);

  function select(ids, inOrder = false) {
    S().selected = new Set(ids);
    S().selectedFixtureId = ids[ids.length - 1] ?? null;
    arrangedSet = inOrder ? S().selected : null; arrangedIds = [...ids];
    if (window.syncFixtureListSelectionClasses) window.syncFixtureListSelectionClasses(); else window.renderFixtures?.();
    window.updateControlVisibility?.();
    try { window.updateControlsForSelection?.(); } catch (_) {}
  }
  // What was typed before the word: some lights, or nothing (the selection). null: not lights.
  function lightsIn(text) {
    if (!text) return current();
    const r = window.LXCommandLine?.lights(text);
    return r?.ids?.length ? r.ids : null;
  }

  // ------------------------------------------------------- odd, even, order

  const ARRANGE = {
    odd: ids => ids.filter((_, i) => i % 2 === 0), even: ids => ids.filter((_, i) => i % 2 === 1),
    reverse: ids => [...ids].reverse(),
    shuffle: ids => { const a = [...ids]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; },
    "mirror in": ids => ends(ids), "mirror out": ids => ends(ids).reverse(),
    "first half": ids => ids.slice(0, Math.ceil(ids.length / 2)), "last half": ids => ids.slice(Math.ceil(ids.length / 2))
  };
  const ends = ids => { const out = []; for (let a = 0, b = ids.length - 1; a <= b; a++, b--) { out.push(ids[a]); if (a !== b) out.push(ids[b]); } return out; };
  const PICKS = new Set(["odd", "even", "first half", "last half"]); // fewer lights, same order

  function arrange(raw) {
    const m = raw.match(/^(?:(.+?)\s+)?(odd|even|reverse|shuffle|random order|mirror in|mirror out|first half|(?:last|second) half|every\s+(\d+)(?:\s+from\s+(\d+))?)(?:\s+(.+))?$/i);
    if (!m) return false;
    if ((S().groups || []).some(g => String(g?.name).toLowerCase() === raw.toLowerCase().replace(/^group\s+/, ""))) return false; // a group called "Odd"
    const ids = lightsIn(m[1]);
    if (!ids) return false;
    if (!ids.length) return say("Select some lights first, e.g. 1 thru 10 odd", "warn");
    const word = m[2].toLowerCase().replace(/\s+/g, " ").replace("second half", "last half").replace("random order", "shuffle");
    const n = Number(m[3]), from = Number(m[4] || 1);
    if (m[3] && !(n >= 2 && from >= 1 && from <= n)) return say("every 3 takes one light in three; every 3 from 2 starts at the second", "warn");
    const out = m[3] ? ids.filter((_, i) => i % n === from - 1) : ARRANGE[word](ids);
    if (!out.length) return say("That leaves no lights", "warn");
    select(out, !(m[3] || PICKS.has(word)) || Boolean(arranged()));
    if (m[5]) return window.parseCommand(m[5]), true; // "1 thru 10 odd @ 50"
    return say(`Selected ${count(out.length)}: ${out.length <= 16 ? numbers(out) : `${numbers(out.slice(0, 14))}…`}`);
  }

  // --------------------------------------------------------------- query

  const hueNear = (id, hue) => { const s = stateOf(id), d = Math.abs(((Number(s.hue) || 0) - hue + 540) % 360 - 180); return Number(s.sat) > 15 && d <= 25; };
  const canColour = f => { const m = mapOf(f); return ["r", "colour", "cyan"].some(k => Number.isInteger(m[k])); };
  const canMove = f => { const m = mapOf(f); return Number.isInteger(m.pan) || Number.isInteger(m.tilt); };
  const levelOf = f => Number(stateOf(f.id).intensity) || 0;
  const cueAt = n => { const i = window.cueIndexOf?.(n) ?? -1; return i < 0 ? null : i; };
  const textOf = f => [f.name, f.note || ""].join(" ").toLowerCase();
  // [pattern, (match) => test(fixture)]. A string back instead means it can't be asked.
  const TERMS = [
    [/^(?:on|lit)$/, () => f => levelOf(f) > 0], [/^(?:off|dark)$/, () => f => !(levelOf(f) > 0)],
    [/^(?:above|over|more than|>)\s*(\d+)%?$/, m => f => levelOf(f) > +m[1]], [/^(?:below|under|less than|<)\s*(\d+)%?$/, m => f => levelOf(f) < +m[1]],
    [/^(?:at|@)\s*(\d+)%?$/, m => f => Math.round(levelOf(f)) === +m[1]],
    [/^(?:can )?(?:move|moving|moves)$/, () => canMove], [/^(?:can )?colou?r$/, () => canColour],
    [/^(?:can )?(zoom|iris|focus|frost|gobo|prism|strobe)$/, m => f => Number.isInteger(mapOf(f)[m[1]])],
    [/^(?:in )?cue (\d*\.?\d+)$/, m => { const i = cueAt(m[1]); if (i == null) return `There's no cue ${m[1]}`; const look = window.LXTracking.look(i).fixtureMap; return f => Number(look.get(f.id)?.intensity) > 0; }],
    [/^(?:moves|changes) in cue (\d*\.?\d+)$/, m => { const i = cueAt(m[1]); if (i == null) return `There's no cue ${m[1]}`; const ids = new Set((window.cueMoves(i, window.LXTracking.look(i)) || []).map(([id]) => id)); return f => ids.has(f.id); }],
    [/^(?:in )?group (.+)$/, m => { const { group } = window.LXGroups.find(m[1]); if (!group) return `There's no group “${m[1]}”`; const ids = new Set(window.LXGroups.idsOf(group)); return f => ids.has(f.id); }],
    [/^(?:in )?universe (\d+)$/, m => f => Number(f.uni) === +m[1]],
    [/^type (.+)$/, m => f => String(f.name).toLowerCase().includes(m[1])],
    [/^(?:text|noted|note) (.+)$/, m => f => textOf(f).includes(m[1])],
    [/^parked$/, () => { const ids = new Set((S().parked || []).map(p => p.id)); return f => ids.has(f.id); }],
    [/^captured$/, () => f => Boolean(S().captured?.has?.(f.id))],
    [/^(?:in )?(?:an )?effect$/, () => { const ids = new Set((S().effects || []).flatMap(e => [...(e.ids || [])])); return f => ids.has(String(f.id)); }],
    [/^selected$/, () => { const ids = new Set(S().selected || []); return f => ids.has(f.id); }]
  ];
  function termTest(text) {
    const t = text.trim().replace(/^is /, "");
    if (/^(?:not|isn'?t|can'?t(?: be)?)\s+/.test(t)) { const r = termTest(t.replace(/^(?:not|isn'?t|can'?t(?: be)?)\s+/, "")); return typeof r === "string" ? r : f => !r(f); }
    for (const [pattern, make] of TERMS) { const m = t.match(pattern); if (m) return make(m); }
    const colour = (typeof cueColours === "object" ? cueColours : {})[t];
    if (colour) return f => levelOf(f) > 0 && (Number(colour.sat) > 15 ? hueNear(f.id, colour.hue) : !(Number(stateOf(f.id).sat) > 15));
    return `I can't look for “${t}”. Try: query on and colour, query in cue 5 not group Front, query below 50, query type fresnel`;
  }
  function query(text) {
    const any = [];
    // "on and colour not group Front or parked": or splits it, and / not add to it.
    for (const part of text.toLowerCase().split(/\s+or\s+/)) {
      const terms = part.replace(/\s+and\s+not\s+/g, " not ").replace(/(\S)\s+(not|isn'?t|can'?t)\s+/g, "$1 and $2 ").split(/\s+and\s+/).filter(Boolean).map(termTest);
      const wrong = terms.find(t => typeof t === "string");
      if (wrong) return say(wrong, "warn");
      any.push(f => terms.every(t => t(f)));
    }
    const ids = byNumber(fixtures().filter(f => any.some(t => t(f))).map(f => f.id));
    if (!ids.length) return say("No lights match that", "info");
    select(ids);
    return say(`Selected ${count(ids.length)}: ${numbers(ids.slice(0, 20))}${ids.length > 20 ? "…" : ""}`);
  }

  // ----------------------------------------------------------------- fan

  const FANS = { pan: 255, tilt: 255, zoom: 255, focus: 255, iris: 255, frost: 255 };
  // Where light i of n is, 0-1. Mirror starts from the middle.
  const place = (i, n, mirror) => (n < 2 ? 0 : mirror ? Math.abs(i - (n - 1) / 2) / ((n - 1) / 2) : i / (n - 1));
  function fan(raw) {
    const names = typeof cueColours === "object" ? Object.keys(cueColours).join("|") : "red";
    let m = raw.match(/^(?:(.+?)\s+)??(pan|tilt|zoom|focus|iris|frost|@|at)\s*(\d+(?:\.\d+)?)\s*(?:thru|through|>)\s*(\d+(?:\.\d+)?)(\s+mirror)?$/i);
    const colour = m ? null : raw.match(new RegExp(`^(?:(.+?)\\s+)??(${names})\\s+(?:thru|through|to|>)\\s+(${names})(\\s+mirror)?$`, "i"));
    if (!m && !colour) return false;
    const key = m && (/^(@|at)$/i.test(m[2]) ? "intensity" : m[2].toLowerCase()), mirror = Boolean(m ? m[5] : colour[4]);
    if (key === "intensity" && !mirror) return false; // js/fast-programming.js
    const ids = lightsIn((m || colour)[1]);
    if (!ids) return false;
    if (!ids.length) return say("Select some lights first, or say which: 1 thru 10 pan 90 thru 160", "warn");
    const top = key === "intensity" ? 100 : FANS[key], a = m && Math.min(top, Number(m[3])), b = m && Math.min(top, Number(m[4]));
    const from = colour && cueColours[colour[2].toLowerCase()], to = colour && cueColours[colour[3].toLowerCase()];
    const fits = ids.filter(id => { const f = fixtures().find(x => x.id === id); return key === "intensity" || (colour ? canColour(f) : Number.isInteger(mapOf(f)[key])); });
    if (!fits.length) return say(colour ? "None of those lights change colour" : `None of those lights have ${key}`, "warn");
    const values = new Map(fits.map((id, i) => {
      const p = place(i, fits.length, mirror);
      if (colour) return [id, round(turn(from, to, p))];
      const v = a + (b - a) * p;
      if (key !== "pan" && key !== "tilt") return [id, { [key]: Math.round(v) }];
      return [id, { [key]: Math.floor(v), [`${key}f`]: Math.round((v % 1) * 255) }]; // fine as well
    }));
    if ((m || colour)[1]) select(ids);
    window.LXFastProgramming.setEach(values);
    window.LXFixtureInfo?.claimKeys(fits, Object.keys(values.values().next().value), { kind: "command", label: `“${raw}”`, detail: "typed in the command line" });
    return say(`Spread ${colour ? `${colour[2]} to ${colour[3]}` : `${key} ${a} to ${b}`} across ${count(fits.length)}${mirror ? ", from the middle out" : ""}`);
  }
  // Round the colour wheel the short way, so red to blue goes through purple.
  function turn(a, b, p) {
    const from = Number(a.hue) || 0, d = (((Number(b.hue) || 0) - from + 540) % 360) - 180;
    if (!(Number(a.sat) > 5) || !(Number(b.sat) > 5)) return window.straightColour(a, b, p); // (white has no hue)
    return { hue: (from + d * p + 360) % 360, sat: a.sat + (b.sat - a.sat) * p, light: (a.light ?? 50) + ((b.light ?? 50) - (a.light ?? 50)) * p };
  }
  const round = c => Object.fromEntries(Object.entries(c).map(([k, v]) => [k, Math.round(v * 10) / 10]));

  // The lights start one after another: a delay each, in the cue (js/cues.js cueTiming).
  function fanDelay(raw) {
    const m = raw.match(/^cue\s+(\d+(?:\.\d+)?|\.\d+)\s+(?:spread|delay)\s+(?:(off|none)|(\d*\.?\d+)\s*(?:thru|through|>)\s*(\d*\.?\d+))(\s+mirror)?(?:\s+time\s+(\d*\.?\d+))?(?:\s+(?:for|on)\s+(.+))?$/i);
    if (!m || (m[2] && !/\bspread\b/i.test(raw))) return false;
    const cue = S().cues?.[window.cueIndexOf(m[1])];
    if (!cue) return say(`There's no cue ${m[1]}`, "warn");
    const at = `Cue ${window.formatCueNumber(cue.number)}`, done = text => { window.renderCues?.(); window.LXCueInspector?.render(); return say(text); };
    const keep = (cue.partDelays || []).filter(p => !p.spread);
    if (m[2]) { if (keep.length) cue.partDelays = keep; else delete cue.partDelays; return done(`${at}: its lights all start together`); }
    const ids = lightsIn(m[7]);
    if (!ids?.length) return say(m[7] ? `No lights “${m[7]}”` : `Select the lights first, in the order they should go, or say which: cue ${m[1]} delay 0 thru 3 for 1 thru 10`, "warn");
    const a = Number(m[3]) * 1000, b = Number(m[4]) * 1000;
    const mine = new Set(ids.map(id => String(fixtures().find(f => f.id === id).fixtureNumber)));
    const rows = ids.map((id, i) => ({ lights: String(fixtures().find(f => f.id === id).fixtureNumber), delay: Math.round(a + (b - a) * place(i, ids.length, Boolean(m[5]))), ...(m[6] ? { time: Number(m[6]) * 1000 } : {}), spread: true }));
    cue.partDelays = [...keep, ...(cue.partDelays || []).filter(p => p.spread && !mine.has(String(p.lights))), ...rows];
    return done(`${at}: ${count(ids.length)} start one after another, ${m[3]} to ${m[4]} s${m[5] ? ", from the middle out" : ""}. Undo it with: cue ${m[1]} spread off`);
  }

  // ---------------------------------------------------------------- tint

  const TOWARDS = { warmer: { hue: 32, sat: 100, light: 50 }, cooler: { hue: 212, sat: 100, light: 50 } };
  function tint(raw) {
    const m = raw.match(/^(?:(.+?)\s+)?(?:(warmer|cooler|paler|deeper)|tint\s+([a-z]+))(?:\s+(\d+)%?)?$/i);
    if (!m) return false;
    const ids = lightsIn(m[1]);
    if (!ids) return false;
    const word = (m[2] || "").toLowerCase(), by = Math.max(1, Math.min(100, Number(m[4] || 10))) / 100, named = m[3] && (typeof cueColours === "object" ? cueColours : {})[m[3].toLowerCase()];
    if (m[3] && !named) return say(`There's no colour “${m[3]}”`, "warn");
    const able = ids.filter(id => canColour(fixtures().find(f => f.id === id)));
    if (!able.length) return say(ids.length ? "None of those lights change colour" : "Select some lights first", "warn");
    const values = new Map(able.map(id => {
      const s = stateOf(id), now = { hue: Number(s.hue) || 0, sat: Number(s.sat ?? 0), light: Number(s.light ?? 50) };
      if (!(now.sat > 0)) now.light = 100; // white
      if (word === "paler") return [id, round({ ...now, light: now.light + (100 - now.light) * by })];
      if (word === "deeper") return [id, round({ ...now, sat: now.sat + (100 - now.sat) * (now.sat > 0 ? by : 0), light: now.light + (50 - now.light) * (now.sat > 0 ? by : 0) })];
      return [id, round(window.straightColour(now, named || TOWARDS[word], by))];
    }));
    if (m[1]) select(ids);
    window.LXFastProgramming.setEach(values);
    window.LXFixtureInfo?.claimKeys(able, ["hue", "sat", "light"], { kind: "command", label: `“${raw}”`, detail: "typed in the command line" });
    return say(`${count(able.length)} ${word || `towards ${m[3]}`} by ${Math.round(by * 100)}%`);
  }

  // --------------------------------------------------------------- flash

  let blinking = null; // { ids, on, timer }
  function flash(on) {
    clearInterval(blinking?.timer);
    const was = blinking; blinking = null;
    const ids = on ? current() : [];
    if (on && !ids.length) return say("Select the lights to find first", "warn");
    if (on) {
      blinking = { ids: new Set(ids), on: true };
      blinking.timer = setInterval(() => { blinking.on = !blinking.on; window.updateDMX?.(); window.sendToVisualizer?.(); }, 500);
      window.LXPace?.strip("flash", `Flashing ${count(ids.length)}`, [["Stop", "flash off"]]);
    } else window.LXPace?.strip("flash", "");
    window.updateDMX?.(); window.sendToVisualizer?.();
    return on ? say(`Flashing ${numbers(ids.slice(0, 12))}${ids.length > 12 ? "…" : ""}. flash off stops it`) : was ? say("Flashing stopped") : say("Nothing is flashing", "info");
  }
  function flashLayer(edit) {
    if (blinking) for (const id of blinking.ids) { const s = edit(id); if (s) s.intensity = blinking.on ? 100 : 0; }
  }

  // ------------------------------------------------------------- staging

  // held: every light as the audience sees it. p: how much of the new look is showing.
  let staging = null;
  function stagingLayer(edit, mix) {
    if (!staging) return;
    const running = new Set((S().effects || []).flatMap(e => [...(e.ids || [])]));
    staging.held.forEach((was, id) => {
      if (running.has(String(id))) return;
      const s = edit(id);
      if (!s) return;
      for (const key of new Set([...Object.keys(was), ...Object.keys(s)])) if (s[key] !== was[key]) s[key] = mix(was[key] ?? s[key], s[key] ?? was[key], staging.p);
    });
  }
  const strip = () => window.LXPace?.strip("staging", staging && !staging.going ? "Staging: the lights don't follow you yet" : "", [["Execute", "execute"], ["Throw away", "staging off"]]);
  function stage(on) {
    if (on) {
      if (window.LXStage?.editing()) return say("You're editing a cue blind, which already keeps the lights still", "warn");
      if (staging) return say("Already staging. execute 3 puts it on the lights over 3 seconds", "info");
      window.finishFade?.();
      staging = { held: new Map([...S().fixtureStates].map(([id, s]) => [id, clone(s)])), p: 0 };
      strip();
      return say("Staging: change what you like, the lights won't move. execute 3 fades it on, staging off throws it away");
    }
    if (!staging) return say("Staging isn't on", "info");
    const held = staging.held;
    window.finishFade?.();
    held.forEach((s, id) => { if (S().fixtureStates.has(id)) S().fixtureStates.set(id, clone(s)); });
    staging = null; strip();
    window.updateDMX?.(); window.sendToVisualizer?.(); window.renderFixtures?.(); window.syncControlsFromSelection?.();
    return say("Staging off: back to how the lights are");
  }
  function execute(ms, quiet = false) {
    if (!staging) return say("Nothing is staged. staging on starts it", "info");
    if (staging.going) return true;
    const mine = staging, start = performance.now();
    mine.going = true; strip();
    const step = now => {
      if (staging !== mine) return;
      const x = ms > 0 ? Math.min(1, Math.max(0, now - start) / ms) : 1;
      mine.p = x * x * (3 - 2 * x);
      if (x >= 1) staging = null;
      window.updateDMX?.(); window.sendToVisualizer?.();
      if (staging) window.LXClock.frame(step);
    };
    step(start);
    return quiet || say(ms > 0 ? `Going on over ${ms / 1000} s` : "On");
  }
  // GO always reaches the lights: what was staged goes with it.
  // (And nothing's left blinking in front of an audience.)
  window.addEventListener("lx-cue-started", e => { if (blinking) flash(false); if (staging) execute(window.LXPace?.timesOff() ? 0 : window.cueTiming(e.detail?.cue).total, true); });
  window.addEventListener("lx-show-file", () => { staging = null; strip(); if (blinking) flash(false); });

  // ------------------------------------------------------------ commands

  function command(raw) {
    const text = String(raw ?? "").trim().replace(/\s+/g, " "), c = text.toLowerCase();
    let m;
    if ((m = c.match(/^(?:query|find lights)(?: (.+))?$/))) return m[1] ? query(m[1]) : say("Try: query on, query in cue 5 not group Front, query moves in cue 8, query below 50, query type fresnel, query red", "info");
    if (c === "flash" || c === "flash on") return flash(true);
    if (c === "flash off") return flash(false);
    if ((m = c.match(/^(?:staging|stage mode)(?: (on|off|cancel))?$/))) return stage(m[1] ? m[1] === "on" : !staging);
    if ((m = c.match(/^execute(?: (\d*\.?\d+))?$/))) return execute(Number(m[1] || 0) * 1000);
    if (/^(select|cue|record|update|delete|effect|macro|at|viz|rig|note|save|open|osc|send) /.test(c) && !/^cue /.test(c)) return false;
    return fanDelay(text) || (!/^cue /.test(c) && (arrange(text) || fan(text) || tint(text)));
  }
  window.LXCommands.use("select-tools", previous => function (raw) { return command(raw) ? true : previous.apply(this, arguments); });

  window.LXSelect = Object.freeze({ arranged, current, select, query, stagingLayer, flashLayer, staging: () => Boolean(staging), flashing: () => Boolean(blinking) });
})();
