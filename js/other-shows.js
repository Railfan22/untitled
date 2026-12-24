"use strict";

/*
 * Another show file, next to the one that's open:
 *
 *   compare show   what's different: lights, cues, palettes, groups, macros
 *   import show    bring in only the cues, palettes, groups… you tick
 *
 * The other file is only ever read. Lights are matched by number: light 5 in
 * that show is light 5 here. An imported cue keeps its whole look for lights
 * both shows have (any others here are dark in it), and never changes how your
 * other cues look. "Undo the import" puts everything back.
 */
(function () {
  if (window.LXOtherShow) return;
  const S = () => window.State || {};
  const say = (m, t = "ok") => (window.log?.(m, t), true);
  const esc = v => String(v ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const copy = v => (v == null ? v : JSON.parse(JSON.stringify(v)));
  const label = n => window.formatCueNumber(Number(n));
  const list = v => (Array.isArray(v) ? v.filter(Boolean) : []);
  const effectsOf = show => Object.values(show.savedEffects || show.effects || {}).filter(e => e?.name);
  const num = v => Number(v) || 0;

  // Every cue's whole look in a show file: [{ cue, look: Map(id -> state) }].
  function looks(show) {
    let now = new Map();
    return list(show.cues).map(cue => {
      if (cue.mode !== "track") now = new Map(); else now = new Map([...now].map(([id, st]) => [id, { ...st }]));
      for (const e of cue.fixtureStates || []) if (Array.isArray(e) && e[0] != null && e[1]) now.set(String(e[0]), { ...now.get(String(e[0])), ...copy(e[1]) });
      return { cue, look: now };
    });
  }
  const numbersIn = show => new Map(list(show.fixtures).map(f => [String(f.id), Number(f.fixtureNumber)]));

  // ------------------------------------------------------------- compare

  const PARTS = [["intensity", ["intensity"]], ["colour", ["hue", "sat", "light", "w", "amber", "uv", "lime", "cyan", "magenta", "yellow", "cto", "warmWhite", "coolWhite", "naturalWhite", "cct"]], ["position", ["pan", "tilt"]], ["beam", ["zoom", "focus", "iris", "frost", "gobo", "gobo2", "prism", "strobe"]]];
  const LIMIT = { intensity: 0.5, hue: 1, sat: 1, light: 1 };
  function partsChanged(a = {}, b = {}) {
    // The colour or position of a light that's off in both can't be seen.
    if (num(a.intensity) < 0.5 && num(b.intensity) < 0.5) return [];
    return PARTS.filter(([, keys]) => keys.some(k => {
      if (a[k] == null && b[k] == null) return false;
      let d = Math.abs(num(a[k]) - num(b[k]));
      if (k === "hue") { d = Math.min(d, 360 - d); if (num(a.sat) < 1 && num(b.sat) < 1) return false; }
      return d > (LIMIT[k] ?? 0.9);
    })).map(([name]) => name);
  }
  const run = n => { n = [...new Set(n)].sort((a, b) => a - b); const out = []; for (let i = 0; i < n.length; i++) { let j = i; while (n[j + 1] === n[j] + 1) j++; out.push(j > i + 1 ? `${n[i]}-${n[j]}` : n.slice(i, j + 1).join(", ")); i = j; } return out.join(", "); };

  // What `now` has that `then` hasn't, and so on: [{ area, kind: "added|removed|changed", what, detail }].
  function compare(then, now) {
    const out = [], note = (area, kind, what, detail = "") => out.push({ area, kind, what, detail });
    const pairs = (a, b, key) => { const A = new Map(a.map(x => [key(x), x])), B = new Map(b.map(x => [key(x), x])); return [...new Set([...A.keys(), ...B.keys()])].map(k => [k, A.get(k), B.get(k)]); };
    const byNumber = (x, y) => Number(x[0]) - Number(y[0]);

    for (const [n, a, b] of pairs(list(then.fixtures), list(now.fixtures), f => Number(f.fixtureNumber)).sort(byNumber)) {
      if (!a) note("Lights", "added", `Light ${n}`, b.name); else if (!b) note("Lights", "removed", `Light ${n}`, a.name);
      else {
        const d = [], at = f => `${f.uni ?? f.universe ?? 1}/${f.addr ?? f.address ?? "?"}`;
        if (a.name !== b.name) d.push(`${a.name} → ${b.name}`);
        if (at(a) !== at(b)) d.push(`address ${at(a)} → ${at(b)}`);
        if (JSON.stringify(a.rig || {}) !== JSON.stringify(b.rig || {})) d.push("rig settings (flip, limits, curve…)");
        if (d.length) note("Lights", "changed", `Light ${n}`, d.join("; "));
      }
    }
    const A = numbersIn(then), B = numbersIn(now), byLight = (look, names) => new Map([...look].filter(([id]) => names.has(id)).map(([id, st]) => [names.get(id), st]));
    const TIMES = [["name", "name"], ["fade", "fade"], ["delay", "delay"], ["follow", "follow"], ["followEnabled", "follow"], ["macro", "command"], ["note", "notes"], ["goNote", "GO note"], ["timecode", "timecode"], ["link", "link"], ["disabled", "disabled"], ["timing", "split times"], ["curtain", "curtain"], ["curve", "curve"], ["rate", "rate"]];
    for (const [n, a, b] of pairs(looks(then), looks(now), x => Number(x.cue.number)).sort(byNumber)) {
      const name = `Cue ${label(n)}`;
      if (!a) { note("Cues", "added", name, b.cue.name); continue; }
      if (!b) { note("Cues", "removed", name, a.cue.name); continue; }
      const d = [];
      for (const [k, word] of TIMES) {
        const x = a.cue[k], y = b.cue[k];
        if (JSON.stringify(x || null) === JSON.stringify(y || null)) continue;
        const text = k === "fade" || k === "delay" ? `${word} ${num(x) / 1000} → ${num(y) / 1000} s` : k === "name" ? `renamed from “${x || ""}”` : word;
        if (!d.includes(text)) d.push(text);
      }
      const la = byLight(a.look, A), lb = byLight(b.look, B), changed = {};
      for (const light of new Set([...la.keys(), ...lb.keys()])) for (const part of partsChanged(la.get(light), lb.get(light))) (changed[part] ||= []).push(light);
      for (const [part, lights] of Object.entries(changed)) d.push(`${part} of light${lights.length === 1 ? "" : "s"} ${run(lights)}`);
      if (d.length) note("Cues", "changed", `${name}${b.cue.name ? ` ${b.cue.name}` : ""}`, d.join("; "));
    }
    // The rest by name, with light ids turned into numbers so both files say the same thing.
    const plain = (x, names) => JSON.stringify(x, (k, v) => (k === "id" || k === "createdAt" || k === "updatedAt" || k === "refs" ? undefined : v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).map(([p, q]) => [names.has(p) ? `#${names.get(p)}` : p, q]).sort((p, q) => (p[0] < q[0] ? -1 : 1))) : typeof v === "string" && names.has(v) ? `#${names.get(v)}` : v));
    for (const [area, of, key] of [["Groups", s => list(s.groups), x => x.name], ["Palettes", s => list(s.palettes), x => x.name], ["Effects", effectsOf, x => x.name], ["Macros", s => list(s.macros), x => `${x.number} ${x.name}`]])
      for (const [k, a, b] of pairs(of(then), of(now), key)) {
        if (!a) note(area, "added", k); else if (!b) note(area, "removed", k);
        else if (plain(a, A) !== plain(b, B)) note(area, "changed", k);
      }
    return out;
  }

  // -------------------------------------------------------------- import

  let undo = null;
  const KEEP = ["cues", "groups", "palettes", "savedEffects", "macros"];

  // pick: { cues: [numbers], groups: [names], palettes: [names], effects: [names], macros: [numbers] }
  // clash: "replace" what has the same number or name, "skip" it, or (cues) "after" the last cue here.
  function bring(show, pick, clash = "after") {
    const s = S(), from = numbersIn(show), here = new Map(list(s.fixtures).map(f => [Number(f.fixtureNumber), f.id]));
    const to = id => here.get(from.get(String(id)));
    const ids = v => list(v).map(to).filter(id => id != null);
    const byLight = o => Object.fromEntries(Object.entries(o || {}).map(([id, v]) => [to(id), v]).filter(([id]) => id !== "undefined" && id != null));
    const effect = e => { const x = copy(e); if (x?.fixtureIds) x.fixtureIds = ids(x.fixtureIds); if (x?.levels) x.levels = byLight(x.levels); return x; };
    const before = Object.fromEntries(KEEP.map(k => [k, copy(s[k])])), was = s.currentCue;
    const count = {}, did = (k, n = 1) => { count[k] = (count[k] || 0) + n; };
    const id = kind => `${kind}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const place = (target, item, same) => { const i = target.findIndex(same); if (i >= 0) { if (clash === "skip") return false; target[i] = { ...item, id: target[i].id ?? item.id }; } else target.push(item); return true; };

    s.groups ||= []; s.palettes ||= []; s.savedEffects ||= {}; s.macros ||= [];
    for (const g of list(show.groups)) if (pick.groups?.includes(g.name)) {
      const numbers = list(g.members).map(m => (from.has(String(m)) ? to(m) : here.has(Number(m)) ? here.get(Number(m)) : null)).filter(x => x != null);
      if (place(s.groups, { ...copy(g), members: numbers }, x => x?.name === g.name)) did("groups");
    }
    for (const p of list(show.palettes)) if (pick.palettes?.includes(p.name)) {
      const next = { ...copy(p), id: id("palette"), fixtures: ids(p.fixtures) };
      if (p.perFixture) next.perFixture = byLight(copy(p.perFixture));
      delete next.refs;
      if (place(s.palettes, next, x => x?.name === p.name)) did("palettes");
    }
    for (const e of effectsOf(show)) if (pick.effects?.includes(e.name)) { if (s.savedEffects[e.name] && clash === "skip") continue; s.savedEffects[e.name] = effect(e); did("effects"); }
    for (const m of list(show.macros)) if (pick.macros?.includes(m.number)) {
      const taken = s.macros.some(x => x.number === m.number), next = copy(m);
      if (taken && clash === "after") next.number = Math.max(0, ...s.macros.map(x => x.number)) + 1;
      if (place(s.macros, next, x => x.number === next.number)) did("macros");
    }

    const chosen = looks(show).filter(({ cue }) => pick.cues?.includes(Number(cue.number)));
    if (chosen.length) {
      window.finishFade?.();
      const liveCue = s.cues?.[was], taken = new Set(list(s.cues).map(c => Number(c.number)));
      const last = Math.max(0, ...taken), clashes = chosen.some(({ cue }) => taken.has(Number(cue.number)));
      const shift = clash === "after" && clashes ? Math.floor(last) + 1 - Math.floor(Number(chosen[0].cue.number)) : 0;
      for (const { cue, look } of chosen) {
        const number = Math.round((Number(cue.number) + shift) * 1000) / 1000;
        if (taken.has(number) && clash === "skip") continue;
        let i = window.cueIndexOf(number);
        if (i < 0) i = window.insertCueSlot(number);
        const states = new Map(list(s.fixtures).map(f => [f.id, { ...copy(s.fixtureStates?.get(f.id) || {}), intensity: 0 }]));
        for (const [old, st] of look) if (to(old) != null) states.set(to(old), copy(st));
        const { mode, blocked, refs, chase, fixtureStates, ...rest } = copy(cue);
        if (rest.effect) rest.effect = effect(rest.effect);
        if (rest.effects) rest.effects = list(rest.effects).map(effect);
        if (rest.parts) rest.parts = rest.parts.map(p => ({ ...p, lights: ids(p.lights) }));
        if (rest.link != null && rest.link !== "" && shift) rest.link = Number(rest.link) + shift;
        window.LXTracking.store(i, { ...rest, number }, true, [...states]);
        did("cues");
      }
      if (liveCue) s.currentCue = s.cues.indexOf(liveCue);
    }
    undo = { before, count };
    refresh();
    return count;
  }
  function refresh() {
    window.LXTracking?.remember();
    for (const fn of ["renderCues", "renderGroups", "renderEffectsList", "updateInspectorList"]) try { window[fn]?.(); } catch (_) {}
    window.Palettes?.refresh?.(); window.LXTools?.redraw();
  }
  function undoImport() {
    if (!undo) return say("There's no import to undo", "info");
    const s = S(), live = s.cues?.[s.currentCue]?.number;
    for (const k of KEEP) s[k] = undo.before[k] ?? (k === "savedEffects" ? {} : []);
    s.currentCue = live != null ? window.cueIndexOf(live) : -1;
    undo = null; refresh();
    return say("Import undone: everything is as it was before it");
  }

  // ---------------------------------------------------------------- page

  let other = null, mode = "compare", shows = [], results = null; // other: { name, show }
  async function look() { try { shows = (await window.LXShowFiles?.list?.()) || []; } catch (_) { shows = []; } window.LXTools?.redraw(); }
  function use(name, show) {
    if (!show || typeof show !== "object" || !Array.isArray(show.cues) || !Array.isArray(show.fixtures)) return say("That isn't a Light Spark show", "warn");
    other = { name, show }; results = null;
    if (mode === "compare") results = compare(show, window.LXShowCommands.snapshot());
    window.LXTools?.redraw();
    return true;
  }
  async function openFile(path) {
    try { const r = await window.LXShowFiles.load(path); if (r?.show) use(String(path).split(/[\\/]/).pop().replace(/\.json$/i, ""), r.show); }
    catch (e) { say(e.message, "warn"); }
  }
  function browse() {
    const i = document.createElement("input"); i.type = "file"; i.accept = ".json,application/json";
    i.onchange = async () => { const f = i.files[0]; if (!f) return; try { use(f.name.replace(/\.json$/i, ""), JSON.parse(await f.text())); } catch (_) { say("That file couldn't be read as a show", "warn"); } };
    i.click();
  }
  function ticks(title, kind, items) {
    return items.length ? `<section class="tl-box"><div class="tl-row"><h4>${title}</h4><button type="button" class="btn-secondary" data-osall="${kind}">All or none</button></div><div class="tl-ticks">${items.map(([v, t]) => `<label><input type="checkbox" data-ospick="${kind}" value="${esc(v)}"> ${esc(t)}</label>`).join("")}</div></section>` : "";
  }
  function html() {
    const picker = `<section class="tl-box"><div class="tl-row"><button type="button" class="btn-secondary${mode === "compare" ? " on" : ""}" data-osmode="compare">See what changed</button><button type="button" class="btn-secondary${mode === "import" ? " on" : ""}" data-osmode="import">Copy things from it</button>${undo ? `<button type="button" class="btn-secondary" data-osundo>Undo the import</button>` : ""}</div>
      <p class="tl-note">${mode === "compare" ? "Choose an older copy of this show, or another one, to see what's different now. Older copies are in the Backups folder inside your Shows folder." : "Choose a show, then tick what you want from it. Lights are matched by number: its light 5 is your light 5."}</p>
      <div class="tl-row"><select class="tl-in" id="osShow"><option value="">${other ? esc(other.name) : "Choose a show…"}</option>${shows.map(s => `<option value="${esc(s.path)}">${esc(s.name)}</option>`).join("")}</select><button type="button" class="btn-secondary" data-osbrowse>Find a file…</button></div></section>`;
    if (!other) return picker;
    const show = other.show;
    if (mode === "compare") {
      const colour = { added: "#7fd79a", removed: "#ff8a8a", changed: "#f2c66d" };
      return `${picker}<h4>Your open show, compared with “${esc(other.name)}”</h4>${results?.length ? `<table class="tl-table"><tbody>${results.map((r, i) => `${i === 0 || results[i - 1].area !== r.area ? `<tr><th colspan="3">${r.area}</th></tr>` : ""}<tr><td style="color:${colour[r.kind]};width:70px">${r.kind}</td><td style="white-space:nowrap"><b>${esc(r.what)}</b></td><td>${esc(r.detail)}</td></tr>`).join("")}</tbody></table>` : `<p class="tl-on">They're the same: no lights, cues, palettes, groups, effects or macros are different.</p>`}`;
    }
    const here = new Set(list(S().fixtures).map(f => Number(f.fixtureNumber))), missing = list(show.fixtures).filter(f => !here.has(Number(f.fixtureNumber))).map(f => Number(f.fixtureNumber));
    const kinds = new Map(list(S().fixtures).map(f => [Number(f.fixtureNumber), f.name])), differ = list(show.fixtures).filter(f => kinds.has(Number(f.fixtureNumber)) && kinds.get(Number(f.fixtureNumber)) !== f.name).map(f => Number(f.fixtureNumber));
    return `${picker}${missing.length ? `<p class="tl-rec">You don't have its light${missing.length === 1 ? "" : "s"} ${run(missing)}, so ${missing.length === 1 ? "that" : "those"} will be left out.</p>` : ""}${differ.length ? `<p class="tl-rec">Light${differ.length === 1 ? "" : "s"} ${run(differ)} ${differ.length === 1 ? "is a different type" : "are different types"} here, so check how ${differ.length === 1 ? "it looks" : "they look"} afterwards.</p>` : ""}
      ${ticks("Cues", "cues", list(show.cues).map(c => [c.number, `${label(c.number)} ${c.name || ""}`]))}${ticks("Palettes", "palettes", list(show.palettes).map(p => [p.name, p.name]))}${ticks("Groups", "groups", list(show.groups).map(g => [g.name, g.name]))}${ticks("Effects", "effects", effectsOf(show).map(e => [e.name, e.name]))}${ticks("Macros", "macros", list(show.macros).map(m => [m.number, `${m.number} ${m.name}`]))}
      <div class="tl-row"><label>If you already have one with that number or name <select class="tl-in" id="osClash"><option value="after">cues go after your last cue, others replace</option><option value="skip">keep mine</option><option value="replace">replace mine</option></select></label><button type="button" class="btn-primary" data-osgo>Import</button></div>`;
  }
  document.addEventListener("click", e => {
    const b = e.target.closest?.("#toolsBody button"); if (!b) return;
    const d = b.dataset;
    if (d.osmode) { mode = d.osmode; if (other) use(other.name, other.show); else window.LXTools.redraw(); }
    else if (d.osbrowse != null) browse();
    else if (d.osundo != null) undoImport();
    else if (d.osall) { const all = [...document.querySelectorAll(`[data-ospick="${d.osall}"]`)], on = !all.every(x => x.checked); all.forEach(x => { x.checked = on; }); }
    else if (d.osgo != null) {
      const pick = {}; let any = 0;
      document.querySelectorAll("[data-ospick]:checked").forEach(x => { const k = x.dataset.ospick; (pick[k] ||= []).push(k === "cues" || k === "macros" ? Number(x.value) : x.value); any++; });
      if (!any) return void say("Tick something to import first", "warn");
      const count = bring(other.show, pick, document.getElementById("osClash").value);
      say(`Imported from “${other.name}”: ${Object.entries(count).map(([k, n]) => `${n} ${n === 1 ? k.slice(0, -1) : k}`).join(", ") || "nothing new"}`);
    }
  });
  document.addEventListener("change", e => { if (e.target.id === "osShow" && e.target.value) openFile(e.target.value); });
  window.LXTools?.add("shows", "Other shows", html);
  window.addEventListener("lx-show-file", () => { undo = null; other = null; results = null; });

  window.LXCommands.use("other-shows", previous => function (raw) {
    const text = String(raw ?? "").trim();
    if (/^undo import$/i.test(text)) return undoImport();
    const m = text.match(/^(compare|import)(?: (?:from )?(?:an? |another |other )?shows?)$/i);
    if (!m) return previous.apply(this, arguments);
    mode = m[1].toLowerCase(); window.LXTools?.show("shows"); look();
    return true;
  });
  window.addEventListener("load", () => setTimeout(look, 3000));

  window.LXOtherShow = Object.freeze({ compare, bring, undo: undoImport, looks, use });
})();
