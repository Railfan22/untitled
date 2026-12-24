"use strict";

/*
 * Changing the show itself:
 *
 *   show history       what's been changed since the show was opened
 *   undo show          take back the last change to cues, groups, palettes,
 *   redo show          effects, macros or other cue lists
 *   record only cue 5 Moon      just what you've changed goes in the cue;
 *   record only colour cue 5    the rest carries on from the cue before
 *
 * ("undo" by itself is for light levels: js/command-line.js.)
 *
 * The show is looked at every two seconds, never during a fade. If it's
 * different from last time, how it was goes on the list. Only the parts that
 * changed are kept, as text, and only in memory.
 */
(function () {
  if (window.LXHistory) return;
  const S = () => window.State || {};
  const say = (m, t = "ok") => (window.log?.(m, t), true);
  const esc = v => String(v ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  const PARTS = { cues: "cue", groups: "group", palettes: "palette", savedEffects: "effect", chases: "chase", cueLists: "cue list", macros: "macro" };
  const MOST = 60, MOST_TEXT = 60e6; // characters kept
  let now = null, done = [], undone = []; // { at, what, was: { part: text }, is: { part: text } }

  const take = () => Object.fromEntries(Object.keys(PARTS).map(p => [p, JSON.stringify(S()[p] ?? null)]));
  const items = text => { const v = JSON.parse(text); return (Array.isArray(v) ? v : Object.values(v || {})).filter(Boolean); };
  const keyOf = (part, x) => String(part === "cues" || part === "cueLists" || part === "macros" ? x.number : x.name);
  const label = (part, x) => (part === "cues" ? `cue ${window.formatCueNumber(x.number)}` : part === "cueLists" ? `cue list ${x.number}` : part === "macros" ? `macro ${x.number}` : `${part === "palettes" && x.category === "Preset" ? "preset" : PARTS[part]} “${x.name}”`);
  function compare(part, was, is) {
    const a = new Map(items(was).map(x => [keyOf(part, x), x])), b = new Map(items(is).map(x => [keyOf(part, x), x])), out = [];
    const list = (word, xs) => { if (xs.length) out.push(xs.length > 3 ? `${xs.length} ${PARTS[part]}s ${word}` : `${xs.map(x => label(part, x)).join(", ")} ${word}`); };
    list("added", [...b].filter(([k]) => !a.has(k)).map(([, x]) => x));
    list("deleted", [...a].filter(([k]) => !b.has(k)).map(([, x]) => x));
    list("changed", [...b].filter(([k, x]) => a.has(k) && JSON.stringify(a.get(k)) !== JSON.stringify(x)).map(([, x]) => x));
    return out.length ? out.join(", ") : `${PARTS[part]}s put in another order`;
  }

  const busy = () => S().fading != null || window.LXStage?.editing?.() || window.LXStage?.inEditor?.();
  function check() {
    if (!now) { now = take(); return false; }
    const next = take(), parts = Object.keys(PARTS).filter(p => next[p] !== now[p]);
    if (!parts.length) return false;
    const pick = from => Object.fromEntries(parts.map(p => [p, from[p]]));
    const what = parts.map(p => { try { return compare(p, now[p], next[p]); } catch (_) { return `${PARTS[p]}s changed`; } }).join("; ");
    done.push({ at: Date.now(), what: what[0].toUpperCase() + what.slice(1), was: pick(now), is: pick(next) });
    undone = []; now = next;
    const size = () => done.reduce((n, e) => n + Object.values(e.was).join("").length + Object.values(e.is).join("").length, 0);
    while (done.length > MOST || (done.length > 1 && size() > MOST_TEXT)) done.shift();
    window.LXTools?.refresh();
    return true;
  }
  setInterval(() => { if (!busy()) try { check(); } catch (e) { console.warn("[HISTORY]", e); } }, 2000);
  function reset() { done = []; undone = []; now = take(); window.LXTools?.refresh(); }
  window.addEventListener("lx-show-file", () => setTimeout(reset, 300));

  function put(parts) {
    const s = S(), live = s.cues?.[s.currentCue]?.number;
    if (parts.cueLists) window.LXCueLists?.releaseAll(0, true);
    for (const [p, text] of Object.entries(parts)) s[p] = JSON.parse(text);
    // The live cue is still live, wherever it is in the list now. (The lights don't change.)
    if (parts.cues && live != null) s.currentCue = window.cueIndexOf(live);
    window.rememberLooks?.();
    for (const f of ["renderGroups", "renderCues", "renderChases", "renderEffectsList", "updateInspectorList", "updateDMX", "sendToVisualizer"]) try { window[f]?.(); } catch (e) { console.warn("[HISTORY]", f, e); }
    window.Palettes?.refresh?.(); window.LXCueList?.refresh?.(); window.LXCueInspector?.render?.(); window.LXFaders?.refresh?.(); window.LXFaders?.render?.();
    now = take();
    window.LXTools?.redraw();
  }
  function step(back) {
    if (window.LXStage?.inEditor?.()) return say("Finish editing the cue blind first", "warn");
    window.finishFade?.();
    check(); // anything from the last two seconds
    const e = (back ? done : undone).pop();
    if (!e) return say(back ? "No show changes to undo" : "Nothing to redo", "info");
    put(back ? e.was : e.is);
    (back ? undone : done).push(e);
    window.LXTools?.redraw();
    return say(`${back ? "Undid" : "Did again"}: ${e.what}`);
  }

  function html() {
    const time = t => new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    return `<div class="tl-row"><button type="button" class="btn-primary" data-cmd="undo show"${done.length ? "" : " disabled"}>Undo the last change</button><button type="button" class="btn-secondary" data-cmd="redo show"${undone.length ? "" : " disabled"}>Redo</button></div>
      <section class="tl-box"><h4>Changes since you opened the show</h4><div class="tl-list">${[...done].reverse().map((e, i) => `<div class="tl-item"><b>${time(e.at)}</b><span>${esc(e.what)}${i ? "" : " <i>undone first</i>"}</span></div>`).join("") || `<p class="tl-note">Nothing yet.</p>`}</div></section>`;
  }
  window.LXTools?.add("history", "Undo show changes", html);

  // -------------------------------------------------------- record only

  function recordOnly(part, number, name) {
    const F = window.LXFastProgramming, s = S(), partKey = part ? F.partNamed(part) : null;
    if (part && !partKey) return say(`Only what? Try: record only colour cue ${number}`, "warn");
    if (window.LXStage?.inEditor?.()) return say("You're editing a cue blind. Finish that first", "warn");
    if (!(s.currentCue >= 0)) return say("Record only keeps what's changed since the live cue, and no cue is live. Press GO first, or record it the usual way", "warn");
    window.finishFade?.();
    const changed = F.changedValues((s.fixtures || []).filter(Boolean).map(f => f.id), partKey);
    if (!changed.size) return say(`Nothing${part ? ` about the ${part}` : ""} has changed since the live cue`, "warn");
    const index = window.cueIndexOf(number), there = index >= 0;
    if (!there) {
      // A new cue starts as the look of the one before it, then has the changes put in.
      const lights = S().fixtureStates, before = [...(s.cues || [])].map((c, i) => [c, i]).filter(([c]) => c && Number(c.number) < Number(number)).pop();
      const base = before ? window.LXTracking.look(before[1]).fixtureMap : new Map();
      S().fixtureStates = new Map([...lights].map(([id, st]) => [id, { ...st, ...(before ? base.get(id) : { intensity: 0 }), ...(changed.get(id) || {}) }]));
      try { if (window.recordCue(number, name) === false) return true; } finally { S().fixtureStates = lights; }
    } else {
      const cue = s.cues[index];
      changed.forEach((values, id) => F.writeInto(cue, id, values));
      if (name) cue.name = name;
      window.rememberLooks?.(); window.renderCues?.(); window.LXCueList?.refresh?.(); window.LXCueInspector?.render?.();
    }
    window.updateDMX?.();
    return say(`Cue ${number}: only what you changed ${part ? `(${part}) ` : ""}went in, on ${changed.size} light${changed.size === 1 ? "" : "s"}`);
  }

  window.LXCommands.use("show-edit", previous => function (raw) {
    const text = String(raw ?? "").trim().replace(/\s+/g, " ");
    if (/^undo show$/i.test(text)) return step(true);
    if (/^redo show$/i.test(text)) return step(false);
    if (/^show history$/i.test(text)) { check(); window.LXTools?.show("history"); return true; }
    const m = text.match(/^record only (?:([a-z]+) )?cue (\d+(?:\.\d+)?|\.\d+)(?: (.+))?$/i);
    if (m) return recordOnly(m[1]?.toLowerCase(), m[2], m[3]);
    if (/^record only\b/i.test(text)) return say("Try: record only cue 5 Moonlight, or record only colour cue 5", "warn");
    return previous.apply(this, arguments);
  });

  window.LXHistory = Object.freeze({ check, undo: () => step(true), redo: () => step(false), list: () => done.map(e => e.what), reset });
})();
