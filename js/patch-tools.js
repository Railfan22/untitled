"use strict";

/*
 * Tools → Patch and DMX:
 *
 *   dmx                      every channel that's leaving, as numbers
 *   check address 47         that channel comes on full, whatever's patched there
 *   check next / last        the one after, to find what's plugged in where
 *   check off
 *   note 5 Lee 201, top hat  something to remember about light 5 (note 5 off)
 *   export patch             the patch as a spreadsheet file (.csv)
 *   import patch             lights from one: Number, Type, Universe, Address, Note
 *   new from template        your lights, groups, palettes and effects, no cues
 */
(function () {
  if (window.LXPatchTools) return;
  const S = () => window.State || {};
  const say = (m, t = "ok") => (window.log?.(m, t), true);
  const esc = v => String(v ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const fixtures = () => (S().fixtures || []).filter(f => f && f.id != null);
  const channelsOf = f => { const d = window.getFixtureDefinition?.(f) || {}; return Number(d.channels || d.channelCount) || 1; };
  const mapOf = f => window.getFixtureDefinition?.(f)?.map || {};
  const at = (universe, address) => fixtures().find(f => Number(f.uni) === universe && address >= Number(f.addr) && address < Number(f.addr) + channelsOf(f));
  const NAMES = { r: "red", g: "green", b: "blue", w: "white", panf: "pan fine", tiltf: "tilt fine", colour: "colour wheel" };
  function whatIs(universe, address) {
    const f = at(universe, address);
    if (!f) return "nothing patched";
    const offset = address - Number(f.addr), key = Object.keys(mapOf(f)).find(k => mapOf(f)[k] === offset);
    return `light ${f.fixtureNumber}${key ? ` ${NAMES[key] || key}` : `, channel ${offset + 1}`}`;
  }

  // ------------------------------------------------------- address check

  // Parked, so the grand master, blackout and cues leave it alone. What was
  // parked there before goes back after.
  let checking = null; // { universe, address, was }
  function check(universe, address, level = 100) {
    checkOff();
    if (!(address >= 1 && address <= 512 && universe >= 1 && universe * 512 <= (S().dmx?.length || 512))) return say("There's no such address", "warn");
    const was = window.LXLayers.parked().find(p => p.universe === universe && p.address === address);
    checking = { universe, address, level, was: was ? was.value : null };
    window.LXLayers.parkAddress(universe, address, Math.round(level * 2.55));
    window.updateDMX?.();
    const words = `Address ${universe}/${address} at ${level}%: ${whatIs(universe, address)}`;
    window.LXPace?.strip("address", words, [["Last", "check last"], ["Next", "check next"], ["Stop", "check off"]], "plain");
    window.LXTools?.refresh();
    return say(words);
  }
  function checkOff() {
    if (!checking) return false;
    const c = checking; checking = null;
    if (c.was != null) window.LXLayers.parkAddress(c.universe, c.address, c.was);
    else window.LXLayers.unpark(p => p.universe === c.universe && p.address === c.address);
    window.LXPace?.strip("address", ""); window.updateDMX?.(); window.LXTools?.refresh();
    return true;
  }
  window.addEventListener("lx-show-file", () => { checking = null; window.LXPace?.strip("address", ""); });

  // ---------------------------------------------------------------- csv

  const HEAD = ["Number", "Type", "Universe", "Address", "Channels", "Note"];
  const cell = v => { let t = String(v ?? ""); if (/^[=+@-]/.test(t)) t = `'${t}`; return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; }; // (a note can't start a formula)
  const toCsv = () => [HEAD, ...fixtures().sort((a, b) => a.fixtureNumber - b.fixtureNumber).map(f => [f.fixtureNumber, f.name, f.uni, f.addr, channelsOf(f), f.note || ""])].map(r => r.map(cell).join(",")).join("\r\n") + "\r\n";
  function rows(text) {
    const out = [[""]]; let quoted = false;
    text = text.replace(/^\ufeff/, "");
    const mark = (text.split(/\r?\n/)[0].match(/[;\t,]/) || [","])[0];
    for (let i = 0; i < text.length; i++) {
      const c = text[i], row = out[out.length - 1];
      if (quoted) { if (c !== '"') row[row.length - 1] += c; else if (text[i + 1] === '"') { row[row.length - 1] += c; i++; } else quoted = false; }
      else if (c === '"') quoted = true;
      else if (c === mark) row.push("");
      else if (c === "\n") out.push([""]);
      else if (c !== "\r") row[row.length - 1] += c;
    }
    return out.map(r => r.map(x => x.trim())).filter(r => r.some(Boolean));
  }
  // What a file would do. Nothing's changed until it's confirmed.
  function readCsv(text) {
    const [head, ...lines] = rows(text), find = (...names) => (head || []).findIndex(h => names.includes(h.toLowerCase()));
    const col = { number: find("number", "channel", "fixture", "chan", "fixture number"), type: find("type", "fixture type", "name", "instrument type"), universe: find("universe", "uni"), address: find("address", "dmx", "dmx address"), note: find("note", "notes", "label") };
    if (col.number < 0 || col.address < 0) return { error: "The first line needs to name the columns: Number, Type, Universe, Address" };
    const known = new Map(Object.keys(window.FixtureLibrary || {}).map(k => [k.toLowerCase(), k])), add = [], change = [], wrong = [], seen = new Set();
    lines.forEach((r, i) => {
      const number = Number(r[col.number]), was = fixtures().find(f => Number(f.fixtureNumber) === number), type = r[col.type] ? known.get(r[col.type].toLowerCase()) : was?.name;
      const place = String(r[col.address]).match(/^(?:(\d+)[/.:])?(\d+)$/), uni = Number(place?.[1] || r[col.universe] || 1), addr = Number(place?.[2]);
      const bad = why => wrong.push(`Line ${i + 2}: ${why}`);
      if (!Number.isInteger(number) || number < 1) return bad(`“${r[col.number]}” isn't a light number`);
      if (seen.has(number)) return bad(`light ${number} is in the file twice`);
      if (!type) return bad(`Light Spark doesn't have “${r[col.type] || "no type"}”`);
      const many = channelsOf({ name: type });
      if (!Number.isInteger(uni) || uni < 1 || uni * 512 > (S().dmx?.length || 512) || !(addr >= 1 && addr + many - 1 <= 512)) return bad(`light ${number} doesn't fit at ${uni}/${r[col.address]}`);
      seen.add(number);
      const next = { number, name: type, uni, addr, note: col.note < 0 ? was?.note || "" : String(r[col.note] || "").replace(/^'(?=[=+@-])/, "") };
      if (!was) add.push(next);
      else if (was.name !== type || Number(was.uni) !== uni || Number(was.addr) !== addr || (was.note || "") !== next.note) change.push({ ...next, was });
    });
    return { add, change, wrong };
  }
  async function importCsv(text) {
    const r = readCsv(text);
    if (r.error) return say(r.error, "warn");
    const { add, change, wrong } = r;
    if (!add.length && !change.length) return say(wrong.length ? wrong.slice(0, 3).join(". ") : "The file matches your patch already", wrong.length ? "warn" : "info");
    const some = xs => xs.slice(0, 8).map(x => x.number).join(", ") + (xs.length > 8 ? "…" : "");
    const yes = await window.LXAsk?.("Import this patch?", [], { ok: "Import", safe: change.length > 0, message: [add.length && `${add.length} new light${add.length === 1 ? "" : "s"}: ${some(add)}.`, change.length && `${change.length} changed: ${some(change)}. Your cues keep their levels.`, wrong.length && `${wrong.length} line${wrong.length === 1 ? "" : "s"} can't be used. ${wrong.slice(0, 3).join(". ")}.`, "Lights that aren't in the file stay."].filter(Boolean).join(" ") });
    if (!yes) return false;
    for (const c of change) { Object.assign(c.was, { name: c.name, uni: c.uni, addr: c.addr }); if (c.note) c.was.note = c.note; else delete c.was.note; }
    for (const a of add) {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      S().fixtures.push({ id, name: a.name, uni: a.uni, addr: a.addr, fixtureNumber: a.number, ...(a.note ? { note: a.note } : {}) });
      S().fixtureStates?.set(id, typeof window.createFixtureState === "function" ? window.createFixtureState({}) : {});
    }
    S().fixtures.sort((a, b) => Number(a?.fixtureNumber) - Number(b?.fixtureNumber));
    window.renderFixtures?.(); window.updateControlVisibility?.(); window.updateDMX?.(); window.sendToVisualizer?.(); window.LXPatch?.refresh?.(true); window.LXTools?.redraw();
    return say(`Patch imported: ${add.length} added, ${change.length} changed${wrong.length ? `, ${wrong.length} left out` : ""}`, wrong.length ? "warn" : "ok");
  }
  function exportCsv() {
    if (!fixtures().length) return say("There are no lights to export", "warn");
    const url = URL.createObjectURL(new Blob([toCsv()], { type: "text/csv" })), a = document.createElement("a");
    a.href = url; a.download = `${window.LXShowCommands?.name?.() || "Light Spark"} patch.csv`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    return say(`Patch exported: ${fixtures().length} lights`);
  }
  function chooseCsv() {
    const input = document.createElement("input");
    input.type = "file"; input.accept = ".csv,.txt,.tsv";
    input.onchange = async () => { const f = input.files?.[0]; if (f) importCsv(await f.text()); };
    input.click();
    return true;
  }

  // ----------------------------------------------------------- template

  const KEEP = ["format", "version", "fixtures", "groups", "savedEffects", "palettes", "targets", "faders", "macros", "sheets", "snapshots", "pixelMaps", "lampControl", "visualizer", "externalSettings", "current"];
  function templateOf(show) {
    const out = Object.fromEntries(KEEP.filter(k => k in show).map(k => [k, show[k]]));
    out.fixtureStates = (show.fixtureStates || []).map(([id, st]) => [id, { ...st, intensity: 0 }]);
    if (out.faders) { const f = JSON.parse(JSON.stringify(out.faders)); f.grand = 100; for (const p of f.pages || []) for (const x of p || []) if (x) x.level = x.type === "limit" ? 100 : 0; out.faders = f; }
    return { ...out, cues: [], chases: [], cueLists: [], parked: [], timedEvents: [], currentCue: -1 };
  }
  async function newFromTemplate() {
    if (!fixtures().length) return say("Open the show you want to start from first", "warn");
    const C = window.LXShowCommands, name = C.name() || "this show";
    const yes = await window.LXAsk?.("Start a new show with these lights?", [], { ok: "Start new show", safe: true, message: `It keeps the lights, groups, palettes, effects, macros and faders from “${name}”, with no cues. “${name}” itself isn't changed${C.isDirty() ? ", but it has changes you haven't saved, and they'd be lost" : ""}.` });
    if (!yes) return false;
    C.openBuiltIn(templateOf(C.snapshot()));
    return say("New show started with your lights. Press Save to give it a name");
  }

  // --------------------------------------------------------------- page

  let universe = 1;
  function html() {
    const total = Math.max(1, Math.floor((S().dmx?.length || 512) / 512)), used = [...new Set([1, ...fixtures().map(f => Number(f.uni))])].filter(u => u >= 1 && u <= total).sort((a, b) => a - b);
    if (!used.includes(universe)) universe = used[0];
    const owner = Array(512).fill(null);
    for (const f of fixtures()) if (Number(f.uni) === universe) for (let i = 0; i < channelsOf(f); i++) if (owner[Number(f.addr) - 1 + i] === null) owner[Number(f.addr) - 1 + i] = f;
    const order = [...new Set(owner.filter(Boolean))];
    return `<style>.dv{display:grid;grid-template-columns:repeat(auto-fill,minmax(46px,1fr));gap:3px}#toolsBody .dv button{position:relative;height:38px;min-height:0;padding:0;border:1px solid #20292d;border-radius:4px;background:#0d1214;color:#5d6a6c;font-size:12px;font-variant-numeric:tabular-nums;letter-spacing:0;overflow:hidden}.dv small{position:absolute;top:1px;left:4px;font-size:9px;color:#6f7d7f}.dv .p0{background:#131b1e!important;color:#dfe8e5!important}.dv .p1{background:#1b2529!important;color:#dfe8e5!important}.dv .lit{box-shadow:inset 0 -3px 0 #d8a43a}.dv .now{outline:2px solid #d8a43a}</style>
      <section class="tl-box"><h4>What's leaving Light Spark</h4><div class="tl-row"><label>Universe <select class="tl-in" id="dvUni">${used.map(u => `<option${u === universe ? " selected" : ""}>${u}</option>`).join("")}</select></label>${checking ? `<button type="button" class="btn-primary" data-cmd="check off">Stop checking ${checking.universe}/${checking.address}</button>` : ""}<span class="tl-note">0 to 255. Click a channel to bring it on full and see what it is.</span></div>
      <div class="dv" id="dvGrid">${owner.map((f, i) => { const c = [f ? `p${order.indexOf(f) % 2}` : "", checking?.universe === universe && checking.address === i + 1 ? "now" : ""].filter(Boolean).join(" "); return `<button type="button" data-dv="${i + 1}" class="${c}" title="${universe}/${i + 1}: ${esc(whatIs(universe, i + 1))}"><small>${i + 1}</small><span>0</span></button>`; }).join("")}</div></section>
      <section class="tl-box"><h4>Patch as a spreadsheet</h4><p class="tl-note">Opens in Excel, Numbers or Sheets. Change it there, then bring it back in.</p><div class="tl-row"><button type="button" class="btn-secondary" data-cmd="export patch">Export</button><button type="button" class="btn-secondary" data-cmd="import patch">Import…</button></div></section>
      <section class="tl-box"><h4>A new show in the same place</h4><p class="tl-note">Keeps your lights, groups, palettes and effects, and starts with no cues.</p><div class="tl-row"><button type="button" class="btn-secondary" data-cmd="new from template">New show from this one…</button></div></section>`;
  }
  setInterval(() => {
    const grid = document.getElementById("dvGrid");
    if (!grid?.offsetParent) return;
    const dmx = window.LXRig?.wire(S().dmx) || S().dmx, from = (universe - 1) * 512;
    for (let i = 0; i < grid.children.length; i++) {
      const v = String(dmx?.[from + i] ?? 0), el = grid.children[i], span = el.lastElementChild;
      if (span.textContent !== v) { span.textContent = v; el.classList.toggle("lit", v !== "0"); }
    }
  }, 100);
  document.addEventListener("change", e => { if (e.target.id === "dvUni") { universe = Number(e.target.value); setTimeout(() => window.LXTools?.redraw(), 0); } });
  document.addEventListener("click", e => {
    const b = e.target.closest?.("#dvGrid [data-dv]");
    if (!b) return;
    const a = Number(b.dataset.dv);
    window.parseCommand(checking?.universe === universe && checking.address === a ? "check off" : `check address ${universe}/${a}`);
  });
  window.LXTools?.add("patch", "Patch and DMX", html);

  window.LXCommands.use("patch-tools", previous => function (raw) {
    const text = String(raw ?? "").trim().replace(/\s+/g, " "), c = text.toLowerCase();
    let m;
    if (/^(dmx|dmx output)$/.test(c)) { window.LXTools?.show("patch"); return true; }
    if ((m = c.match(/^check address (?:(\d+)[/.])?(\d+)(?: (?:at|@) (\d+)%?)?$/))) return check(Number(m[1] || 1), Number(m[2]), Math.min(100, Number(m[3] || 100)));
    if (checking && /^check (next|last)$/.test(c)) { const i = (checking.universe - 1) * 512 + checking.address - 1 + (c.endsWith("next") ? 1 : -1); return check(Math.floor(i / 512) + 1, (i % 512) + 1, checking.level); }
    if (/^check off$/.test(c)) return checkOff() ? say("Address check off") : say("No address is being checked", "info");
    if ((m = text.match(/^note (.+?)(?: (off|none))$/i) || text.match(/^note ((?:group \S+|[\d ,+]|thru)+?) (?=[^\d\s])(.+)$/i))) {
      const ids = window.LXCommandLine?.lights(m[1])?.ids || [], note = /^(off|none)$/i.test(m[2]) ? "" : m[2].trim();
      if (!ids.length) return say(`No lights “${m[1]}”`, "warn");
      for (const f of fixtures()) if (ids.includes(f.id)) { if (note) f.note = note; else delete f.note; }
      window.renderFixtures?.(); window.LXPatch?.refresh?.(true);
      return say(note ? `Noted on ${ids.length} light${ids.length === 1 ? "" : "s"}: ${note}` : "Note removed");
    }
    if (c === "export patch") return exportCsv();
    if (c === "import patch") return chooseCsv();
    if (c === "new from template") { newFromTemplate(); return true; }
    return previous.apply(this, arguments);
  });

  window.LXPatchTools = Object.freeze({ toCsv, readCsv, importCsv, templateOf, newFromTemplate, checking: () => checking });
})();
