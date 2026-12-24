"use strict";

/*
 * The Tools page: other cue lists, macros, snapshots, followspots, park and
 * capture, and sheets you lay out yourself. Every button here has a typed
 * command too (js/tool-commands.js).
 *
 *   LXTools.show(tab, name)   open the page
 *   LXTools.refresh()         something it shows has changed
 *   LXTools.spotSheet()       print the followspot cue sheet
 *
 * State.sheets = [{ name, items: [{ type, ref, label, x, y, w, h, colour }] }]
 * x, y, w and h are percentages of the sheet, so it fits any screen.
 */
(function () {
  if (window.LXTools) return;
  const S = () => window.State || {};
  const $ = id => document.getElementById(id);
  const say = (m, t = "ok") => (window.log?.(m, t), true);
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const secs = ms => Math.round((Number(ms) || 0) / 10) / 100;
  const num = n => window.formatCueNumber(n);
  const run = text => window.parseCommand?.(text);
  const TC = () => window.LXToolCommands;
  // The menu, in the order it's shown. about: under the title. help: behind “How it works”.
  const MENU = [
    ["Run the show", [
      ["lists", "Cue lists", "Extra lists with their own GO", "Play something on top of your main cues, with its own GO: a fire, the band, a storm.", "Your main cue list is list 1. Another list holds only the lights you record into it. If a main cue moves one of those lights, the main cue takes it back."],
      ["macros", "Macros", "Lots of commands, one button", "Write down a few commands once, then run them all with one button.", "One command on each line. <code>wait 2</code> waits 2 seconds. <code>repeat 3</code> … <code>end</code> does the lines in between 3 times, and <code>repeat forever</code> keeps going until you stop it."],
      ["events", "Timed events", "Run something at a set time", "Light Spark watches the clock and runs a command for you.", "Light Spark has to be open and the computer awake. If the time was missed, it's skipped, never run late."],
      ["spots", "Followspots", "What to tell the operators", "Write what each followspot does in each cue, then read it out or print it.", "Type who, size, colour, level and time, with commas: <code>Elsa, half body, lavender, 80%, 2s</code>. Leave a cue empty if nothing changes. Type <code>out</code> to fade out."],
      ["hold", "Hold lights", "Stop cues moving a light", "Keep some lights where they are while the show carries on."]
    ]],
    ["Make a look", [
      ["builder", "Effect builder", "Make your own effects", "Build a chase, a wave, or a list of looks the lights go through.", "Select the lights in the order they should go, choose a kind, press Try it, and change things while it runs. Save it, and it's on the Effects page like any other. Record a cue while it runs and the cue keeps it."],
      ["pixels", "Pixels", "Moving patterns and LED tape", "Play a moving pattern, words, a picture or a video across your lights.", "Each light is one dot of the picture. To use it in a show, put <code>pixels 1 go</code> in a cue's Command on GO, and <code>pixels 1 stop</code> in a later cue."]
    ]],
    ["Your screen", [
      ["sheet", "My sheet", "Your own page of buttons", "Lay out your lights with the groups, palettes, macros and cues you use most."],
      ["snapshots", "Snapshots", "Save how your screen looks", "Save which page and windows are open, and get them back with one click.", "A snapshot doesn't change any lights, unless you save the fader levels with it."]
    ]],
    ["Set up", [
      ["history", "Undo show changes", "Take back a mistake", "Deleted a cue, or recorded over one? Take it back here.", "This is for cues, groups, palettes, effects, macros and cue lists. For light levels, type <code>undo</code>. The list starts again when you open a show."],
      ["patch", "Patch and DMX", "See every channel", "See what's being sent, find what's plugged in where, and move your patch in and out."],
      ["rig", "Rig", "Fix how real lights behave", "For a real light that moves the wrong way or fades oddly. Your cues don't change."],
      ["osc", "OSC", "Talk to QLab and other apps", "Send short messages to other show software, or take them from it."],
      ["shows", "Other shows", "Compare, or borrow cues", "See what's different from another show, or copy things out of it. The other file is never changed."]
    ]]
  ];
  const ENTRY = new Map(MENU.flatMap(([, items]) => items).map(t => [t[0], t]));

  let tab = "lists", openList = null, macroOpen = null, sheetAt = 0, editing = false, picked = -1, due = false, helping = false;
  const visible = () => $("page-tools")?.classList.contains("active");

  // ------------------------------------------------------------ cue lists

  function listsHtml() {
    const L = window.LXCueLists, all = L.lists();
    if (!all.some(l => l.number === openList)) openList = all[0]?.number ?? null;
    const cards = all.map(l => {
      const at = L.active(l), cue = l.cues[at], next = l.cues[L.next(l)];
      return `<div class="tl-card${l.number === openList ? " on" : ""}${at >= 0 ? " live" : ""}" data-open="${l.number}">
        <div class="tl-top"><b>${l.number}</b><span>${esc(l.name)}</span><i>${at >= 0 ? `cue ${num(cue.number)}` : "off"}${next ? ` → ${num(next.number)}` : ""}</i></div>
        <div class="tl-row"><button type="button" class="btn-primary" data-cmd="go list ${l.number}">GO</button><button type="button" class="btn-secondary" data-cmd="back list ${l.number}">Back</button><button type="button" class="btn-secondary" data-cmd="release list ${l.number}">Release</button>
        <label>Level <input type="range" min="0" max="100" value="${Number(l.level ?? 100)}" data-level="${l.number}"></label></div></div>`;
    }).join("");
    const l = L.byNumber(openList);
    const field = (c, f, v, ph = "", w = 56) => `<input class="tl-in" style="width:${w}px" data-cue="${c.number}" data-f="${f}" value="${esc(v)}" placeholder="${ph}">`;
    const rows = l ? l.cues.map((c, i) => `<tr class="${L.active(l) === i ? "live" : ""}"><td><b>${num(c.number)}</b></td><td>${field(c, "name", c.name, "", 150)}</td><td>${field(c, "time", secs(c.fade))}</td><td>${field(c, "delay", c.delay ? secs(c.delay) : "", "0")}</td>
      <td>${field(c, "follow", c.followEnabled ? c.follow || 0 : "", "wait")}</td><td>${field(c, "link", c.link != null ? num(c.link) : "", "next")}</td><td>${field(c, "command", c.macro || "", "", 130)}</td><td>${c.fixtureStates.length}</td>
      <td class="tl-btns"><button type="button" class="btn-secondary" data-cmd="go ${l.number}/${num(c.number)}">Go</button><button type="button" class="btn-secondary" data-cmd="blind ${l.number}/${num(c.number)}">Edit blind</button><button type="button" class="btn-secondary" data-cmd="update ${l.number}/${num(c.number)}">Update</button><button type="button" class="btn-secondary" data-cmd="delete ${l.number}/${num(c.number)}">Delete</button></td></tr>`).join("") : "";
    const parts = [["", "everything"], ["intensity", "intensity only"], ["colour", "colour only"], ["position", "position only"], ["beam", "beam only"]];
    const only = l?.only?.length === 1 ? (l.only[0] === "focus" ? "position" : l.only[0]) : "";
    return `<div class="tl-row"><button type="button" class="btn-primary" data-a="newlist">＋ New list from selected lights</button><button type="button" class="btn-secondary" data-cmd="release lists">Release all</button></div>
      <div class="tl-cards">${cards || `<p class="tl-empty">No other lists yet.<br>Set some lights on Live Control, keep them selected, then press New list.</p>`}</div>
      ${l ? `<section class="tl-box"><div class="tl-form"><label>List name<input class="tl-in" style="width:180px" data-listname="${l.number}" value="${esc(l.name)}"></label>
        <label>Priority <input class="tl-in" type="number" min="1" max="10" style="width:52px" data-priority="${l.number}" value="${l.priority || 5}"></label>
        <label>Plays <select class="tl-in" data-only="${l.number}">${parts.map(([v, t]) => `<option value="${v}"${v === only ? " selected" : ""}>${t}</option>`).join("")}</select></label>
        <label>If two lists share a light <select class="tl-in" data-wins="${l.number}"><option value="latest">latest wins</option><option value="highest"${l.highest ? " selected" : ""}>brighter wins</option></select></label>
        </div><div class="tl-row"><button type="button" class="btn-primary" data-a="reccue">● Record next cue</button><button type="button" class="btn-secondary" data-cmd="delete list ${l.number}">Delete list</button></div>
        <div class="tl-scroll"><table class="tl-table"><thead><tr><th>Cue</th><th>Name</th><th>Fade (s)</th><th>Delay (s)</th><th>Follow (s)</th><th>Then go to</th><th>Command</th><th>Lights</th><th></th></tr></thead><tbody>${rows}</tbody></table></div></section>` : ""}`;
  }
  // The next whole number after a list's last cue.
  const nextCue = l => Math.floor(l?.cues.length ? l.cues[l.cues.length - 1].number : 0) + 1;

  // --------------------------------------------------------------- macros

  function macrosHtml() {
    const M = window.LXMacros, all = M.list(), learning = M.learning();
    if (macroOpen !== "new" && !all.some(m => m.number === macroOpen)) macroOpen = all[0]?.number ?? "new";
    const m = all.find(x => x.number === macroOpen);
    return `<div class="tl-row">${learning ? `<b class="tl-rec">● Learning “${esc(learning)}”: type the commands</b><button type="button" class="btn-primary" data-cmd="learn stop">Finish</button>` : `<button type="button" class="btn-primary" data-a="learn">● Learn as I type</button><button type="button" class="btn-secondary" data-a="newmacro">＋ Write one</button>`}<button type="button" class="btn-secondary" data-cmd="stop macros">Stop all</button>${M.playing().length ? `<span class="tl-on">Running: ${esc(M.playing().join(", "))}</span>` : ""}</div>
      <div class="tl-split"><div class="tl-list">${all.map(x => `<div class="tl-item${x.number === macroOpen ? " on" : ""}" data-macro="${x.number}"><b>${x.number}</b><span>${esc(x.name)}</span><button type="button" class="btn-primary" data-cmd="macro ${x.number}">Run</button></div>`).join("") || `<p class="tl-empty">No macros yet. Write one here, or press Learn as I type.</p>`}</div>
      <div class="tl-edit tl-box"><h4>${m ? `Macro ${m.number}` : "New macro"}</h4><input class="tl-in" id="tlMacroName" placeholder="Name, e.g. Storm" value="${esc(m?.name || "")}"><textarea class="tl-in" id="tlMacroText" rows="12" spellcheck="false" placeholder="1 thru 6 @ 100&#10;wait 2&#10;go list 2">${esc(m?.text || "")}</textarea>
      <div class="tl-row"><button type="button" class="btn-primary" data-a="savemacro">Save</button>${m ? `<button type="button" class="btn-secondary" data-cmd="delete macro ${m.number}">Delete</button>` : ""}</div></div></div>`;
  }

  // ------------------------------------------------------------ snapshots

  function snapshotsHtml() {
    return `<section class="tl-box"><h4>Save the screen as it is now</h4><div class="tl-row"><input class="tl-in" id="tlSnapName" placeholder="Name, e.g. Tech"><label><input type="checkbox" id="tlSnapFaders"> with fader levels</label><button type="button" class="btn-primary" data-a="snap">Save this layout</button></div></section>
      <div class="tl-list">${TC().snapshots().map(s => `<div class="tl-item"><b>${s.number}</b><span>${esc(s.name)} <i>${esc(s.page)} page, ${(s.windows || []).length} windows${s.faders ? ", faders" : ""}</i></span><button type="button" class="btn-primary" data-cmd="snapshot ${s.number}">Recall</button><button type="button" class="btn-secondary" data-cmd="delete snapshot ${s.number}">Delete</button></div>`).join("") || `<p class="tl-empty">No snapshots yet.</p>`}</div>`;
  }

  // ---------------------------------------------------------- followspots

  const spotNumbers = () => [...new Set(["1", "2", ...(S().cues || []).flatMap(c => Object.keys(c?.spots || {}))])].sort((a, b) => a - b);
  const describe = s => TC().SPOT_FIELDS.map(f => s?.[f]).filter(Boolean).join(", ");
  function spotsHtml() {
    const s = S(), cues = (s.cues || []).filter(Boolean), at = s.cues?.[s.currentCue], spots = spotNumbers();
    if (!cues.length) return `<p class="tl-empty">Record some cues first, then fill in what each followspot does in them.</p>`;
    const next = s.cues[window.peekNextCue?.() ?? -1];
    return `<div class="tl-row"><button type="button" class="btn-secondary" data-cmd="spot sheet">🖨 Print for the operators</button></div>
      <div class="tl-calls">${spots.map(n => `<div><b>Spot ${n}</b><span>Now: ${esc(describe(at?.spots?.[n]) || "no change")}</span><span>Next: ${esc(describe(next?.spots?.[n]) || "no change")}</span></div>`).join("")}</div>
      <table class="tl-table"><thead><tr><th>Cue</th><th>Name</th>${spots.map(n => `<th>Spot ${n}</th>`).join("")}</tr></thead><tbody>${cues.map(c => `<tr class="${c === at ? "live" : ""}"><td><b>${num(c.number)}</b></td><td>${esc(c.name || "")}</td>${spots.map(n => `<td><input class="tl-in" style="width:100%" data-spot="${n}" data-cue="${c.number}" value="${esc(describe(c.spots?.[n]))}"></td>`).join("")}</tr>`).join("")}</tbody></table>`;
  }
  function spotSheet({ print = true } = {}) {
    const spots = spotNumbers(), cues = (S().cues || []).filter(c => c?.spots && Object.keys(c.spots).length);
    if (!cues.length) return say("No followspot calls yet: cue 5 spot 1 Elsa, half body, lavender, 80%, 2s", "warn"), "";
    const name = window.LXShowCommands?.name?.() || "Light Spark show", F = TC().SPOT_FIELDS;
    const pages = spots.filter(n => cues.some(c => c.spots[n])).map(n => `<section><h1>${esc(name)}: followspot ${esc(n)}</h1><table><thead><tr><th>LX cue</th><th>Cue</th><th>Who</th><th>Size</th><th>Colour</th><th>Level</th><th>Time</th><th>Note</th></tr></thead><tbody>${cues.filter(c => c.spots[n]).map(c => `<tr><td class="n">${num(c.number)}</td><td>${esc(c.name || "")}</td>${F.map(f => `<td>${esc(c.spots[n][f] || "")}</td>`).join("")}</tr>`).join("")}</tbody></table></section>`).join("");
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(name)} — followspots</title><style>@page{size:A4;margin:12mm}body{font:12px/1.4 -apple-system,Segoe UI,Arial,sans-serif;color:#111}section{page-break-after:always}section:last-child{page-break-after:auto}h1{font-size:18px}table{width:100%;border-collapse:collapse}th{text-align:left;font-size:9px;text-transform:uppercase;border-bottom:2px solid #111;padding:4px 6px}td{border-bottom:1px solid #ccc;padding:7px 6px}td.n{font-weight:800;font-size:16px}tr{page-break-inside:avoid}</style></head><body>${pages}</body></html>`;
    if (!print) return html;
    const frame = document.createElement("iframe");
    frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0";
    document.body.appendChild(frame);
    frame.srcdoc = html;
    frame.onload = () => { try { frame.contentWindow.focus(); frame.contentWindow.print(); } catch (_) {} setTimeout(() => frame.remove(), 60000); };
    say("Followspot sheet: a page for each spot — choose a printer or Save as PDF");
    return html;
  }

  // ----------------------------------------------------------------- hold

  function holdHtml() {
    const parked = window.LXLayers.parked(), ids = [...new Set(parked.filter(p => p.id).map(p => p.id))], dmx = parked.filter(p => p.address), captured = [...(S().captured || [])];
    const light = id => (S().fixtures || []).find(f => f.id === id);
    const what = id => { const mine = parked.filter(p => p.id === id), i = mine.find(p => p.key === "intensity"); return mine.length === 1 && i ? `${Math.round(i.value)}%` : `${i ? `${Math.round(i.value)}%, ` : ""}${mine.length} values`; };
    return `<section class="tl-box"><h4>Park</h4><p class="tl-note">Nothing moves a parked light, not even a blackout. Good for worklights, or a light that's misbehaving. Only emergency white overrides it.</p>
      <div class="tl-row"><button type="button" class="btn-primary" data-cmd="park">Park selected as they are</button><button type="button" class="btn-secondary" data-cmd="park @ 0">Park selected off</button><button type="button" class="btn-secondary" data-cmd="unpark all">Unpark all</button></div>
      <div class="tl-list">${ids.map(id => `<div class="tl-item"><b>${light(id)?.fixtureNumber ?? "?"}</b><span>${esc(light(id)?.name || "not patched")} <i>${what(id)}</i></span><button type="button" class="btn-secondary" data-unpark="${esc(id)}">Unpark</button></div>`).join("")}${dmx.map(p => `<div class="tl-item"><b>DMX</b><span>${p.universe}/${p.address} <i>at ${p.value}</i></span><button type="button" class="btn-secondary" data-cmd="unpark dmx ${p.universe}/${p.address}">Unpark</button></div>`).join("") || (ids.length ? "" : `<p class="tl-empty">Nothing is parked.</p>`)}</div>
      </section><section class="tl-box"><h4>Capture</h4><p class="tl-note">Cues leave a captured light alone, so you can run it by hand. Blackout still works on it.</p>
      <div class="tl-row"><button type="button" class="btn-primary" data-cmd="capture">Capture selected</button><button type="button" class="btn-secondary" data-cmd="uncapture">Let go of all</button><span>${captured.length ? `Captured: ${esc(TC().numbersOf(captured))}` : "Nothing is captured"}</span></div>
      </section><section class="tl-box"><h4>Share the lights between two computers</h4><p class="tl-note">The only lights this computer may change, e.g. 1 thru 10 or group Spots. Leave it empty for all of them.</p>
      <div class="tl-row"><input class="tl-in" id="tlPartition" style="width:240px" placeholder="every light" value="${esc(window.LXPartition.text())}"></div></section>`;
  }

  // ------------------------------------------------------------- my sheet

  const sheets = () => (Array.isArray(S().sheets) ? S().sheets : (S().sheets = []));
  const TYPES = { light: "Light", group: "Group", palette: "Palette or preset", cue: "Cue", list: "Cue list GO", macro: "Macro", snapshot: "Snapshot", command: "Command", text: "Text" };
  const COMMAND = { group: r => `group ${r}`, palette: r => `palette ${r}`, cue: r => `go cue ${r}`, list: r => `go list ${r}`, macro: r => `macro ${r}`, snapshot: r => `snapshot ${r}`, command: r => r };
  const lightOf = item => (S().fixtures || []).find(f => Number(f.fixtureNumber) === Number(item.ref));
  function choices(type) {
    const s = S();
    switch (type) {
      case "group": return (s.groups || []).filter(g => g?.name).map(g => [g.name, g.name]);
      case "palette": return (s.palettes || []).filter(p => p?.name).map(p => [p.name, p.name]);
      case "cue": return (s.cues || []).filter(Boolean).map(c => [num(c.number), `${num(c.number)} ${c.name || ""}`]);
      case "list": return window.LXCueLists.lists().map(l => [String(l.number), `${l.number} ${l.name}`]);
      case "macro": return window.LXMacros.list().map(m => [String(m.number), `${m.number} ${m.name}`]);
      case "snapshot": return TC().snapshots().map(x => [String(x.number), `${x.number} ${x.name}`]);
      default: return null;
    }
  }
  const labelOf = item => item.label || choices(item.type)?.find(([v]) => v === String(item.ref))?.[1] || String(item.ref || TYPES[item.type]);
  const paletteColour = item => { const p = item.type === "palette" && window.Palettes.find(item.ref), v = p && (p.category === "Preset" ? Object.values(p.perFixture || {})[0] : p.values); return v && v.hue != null ? `hsl(${v.hue} ${v.sat ?? 100}% ${Math.max(30, Math.min(75, v.light ?? 50))}%)` : ""; };

  function sheetHtml() {
    const all = sheets();
    sheetAt = Math.max(0, Math.min(all.length - 1, sheetAt));
    const sheet = all[sheetAt];
    return `<div class="tl-row">${all.map((x, i) => `<button type="button" class="btn-secondary${i === sheetAt ? " on" : ""}" data-sheet="${i}">${esc(x.name)}</button>`).join("")}<button type="button" class="btn-secondary" data-a="newsheet">＋ New sheet</button>
      ${sheet ? `<button type="button" class="${editing ? "btn-primary" : "btn-secondary"}" data-a="editsheet">${editing ? "Done" : "Edit"}</button>` : ""}
      ${sheet && editing ? `<select class="tl-in" id="tlAdd"><option value="">＋ Add…</option>${Object.entries(TYPES).map(([k, t]) => `<option value="${k}">${t}</option>`).join("")}</select><button type="button" class="btn-secondary" data-a="addselected">Add selected lights</button><button type="button" class="btn-secondary" data-a="addrig">Add the whole rig</button><button type="button" class="btn-secondary" data-a="renamesheet">Rename</button><button type="button" class="btn-secondary" data-a="delsheet">Delete sheet</button>` : ""}</div>
      ${sheet ? `${editing ? `<p class="tl-note">Drag things where you want them, drag a corner to resize, double-click to change or remove.</p>` : ""}<div class="tl-sheet${editing ? " edit" : ""}" id="tlSheet">${sheet.items.map((it, i) => {
        const box = `left:${it.x}%;top:${it.y}%;width:${it.w}%;height:${it.h}%`;
        if (it.type === "light") return `<div class="tl-it light${i === picked ? " picked" : ""}" data-i="${i}" style="${box}"><u></u><b>${esc(it.label || it.ref)}</b><i></i>${editing ? "<s></s>" : ""}</div>`;
        const c = it.colour || paletteColour(it);
        return `<div class="tl-it ${it.type}${i === picked ? " picked" : ""}" data-i="${i}" style="${box}${c ? `;--c:${esc(c)}` : ""}"><b>${esc(labelOf(it))}</b>${editing ? "<s></s>" : ""}</div>`;
      }).join("")}${sheet.items.length ? "" : `<p class="tl-empty">An empty sheet. ${editing ? "Add the whole rig to start from your lights where they hang." : "Press Edit to put things on it."}</p>`}</div>` : `<p class="tl-empty">No sheets yet. Press New sheet, then add the whole rig and the buttons you use most.</p>`}`;
  }

  // The lights on the sheet show what they're doing.
  function paintSheet() {
    const sheet = sheets()[sheetAt], el = $("tlSheet");
    if (!sheet || !el) return;
    const states = window.LXStage.inEditor() ? S().fixtureStates : window.LXLayers.effective(S().fixtureStates || new Map());
    el.querySelectorAll(".light").forEach(node => {
      const f = lightOf(sheet.items[node.dataset.i] || {}), st = f && states.get(f.id), level = Math.round(Number(st?.intensity) || 0);
      node.classList.toggle("sel", Boolean(f && S().selected?.has(f.id)));
      node.classList.toggle("gone", !f);
      node.querySelector("u").style.cssText = `background:hsl(${Number(st?.hue) || 0} ${Number(st?.sat) || 0}% ${Math.max(35, Number(st?.light ?? 100))}%);opacity:${level / 100}`;
      const text = f ? `${level}` : "?";
      if (node.lastChild && node.querySelector("i").textContent !== text) node.querySelector("i").textContent = text;
    });
  }

  function addLights(fixtures) {
    const sheet = sheets()[sheetAt], have = new Set(sheet.items.filter(i => i.type === "light").map(i => Number(i.ref)));
    const list = fixtures.filter(f => !have.has(Number(f.fixtureNumber)));
    if (!list.length) return say("They're all on this sheet already", "info");
    // As they hang: left to right, upstage at the top (read from the visualiser, never written to it).
    const at = S().visualizer?.positions || {}, placed = list.map(f => at[String(f.id)]).every(p => p && Number.isFinite(p.x) && Number.isFinite(p.z));
    if (placed) {
      const rows = [];
      [...list].sort((a, b) => at[a.id].z - at[b.id].z).forEach(f => { const row = rows[rows.length - 1]; if (row && Math.abs(row.z - at[f.id].z) < 0.7) row.f.push(f); else rows.push({ z: at[f.id].z, f: [f] }); });
      const gap = Math.min(16, 88 / rows.length);
      rows.forEach((row, r) => { row.f.sort((a, b) => at[a.id].x - at[b.id].x); const w = Math.min(6, 92 / row.f.length - 0.5); row.f.forEach((f, i) => sheet.items.push({ type: "light", ref: Number(f.fixtureNumber), x: 4 + (i + 0.5) * 92 / row.f.length - w / 2, y: 3 + r * gap, w, h: Math.min(12, gap - 1) })); });
    } else list.forEach((f, i) => sheet.items.push({ type: "light", ref: Number(f.fixtureNumber), x: 3 + (i % 14) * 6.7, y: 3 + Math.floor(i / 14) * 13, w: 6, h: 12 }));
    render();
  }
  async function editItem(item, isNew = false) {
    const options = choices(item.type), sheet = sheets()[sheetAt];
    if (options && !options.length) return say(`There's no ${TYPES[item.type].toLowerCase()} to add yet`, "warn");
    const fields = [];
    if (options) fields.push({ key: "ref", label: TYPES[item.type], type: "select", value: item.ref ?? options[0][0], options });
    else if (item.type !== "text") fields.push({ key: "ref", label: item.type === "light" ? "Light number" : "Command", value: item.ref ?? "" });
    fields.push({ key: "label", label: item.type === "text" ? "Text" : "Label (optional)", value: item.label || "" });
    if (item.type !== "light") fields.push({ key: "colour", label: "Colour", type: "select", value: item.colour || "", options: [["", "None"], ["#d64545", "Red"], ["#d98b2b", "Amber"], ["#3f9d5a", "Green"], ["#3c7fd6", "Blue"], ["#8f5bd0", "Purple"]] });
    if (!isNew) fields.push({ key: "what", label: "Keep or remove", type: "select", value: "keep", options: [["keep", "Keep it"], ["remove", "Remove it from the sheet"]] });
    const a = await window.LXAsk?.(isNew ? `Add ${TYPES[item.type].toLowerCase()}` : TYPES[item.type], fields, { ok: isNew ? "Add" : "Save" });
    if (!a) return;
    if (a.what === "remove") { const i = sheet.items.indexOf(item); if (i >= 0) sheet.items.splice(i, 1); return render(); }
    if (item.type !== "text" && !String(a.ref ?? "").trim()) return say("Nothing chosen, so nothing was added", "warn");
    if (a.ref != null) item.ref = item.type === "light" ? Number(a.ref) : String(a.ref).trim();
    if (a.label?.trim()) item.label = a.label.trim(); else delete item.label;
    if (a.colour) item.colour = a.colour; else delete item.colour;
    if (isNew) sheet.items.push(item);
    render();
  }

  let drag = null;
  function sheetDown(e) {
    const node = e.target.closest(".tl-it"), el = $("tlSheet"), sheet = sheets()[sheetAt];
    if (!el || !sheet || !el.contains(e.target)) return;
    if (!node) { if (!editing && S().selected?.size) { S().selected.clear(); window.renderFixtures?.(); window.updateControlsForSelection?.(); paintSheet(); } return; }
    const i = Number(node.dataset.i), item = sheet.items[i];
    if (!editing) {
      if (item.type === "light") {
        const f = lightOf(item);
        if (!f) return say(`Light ${item.ref} isn't patched`, "warn");
        if (S().selected.has(f.id)) S().selected.delete(f.id); else S().selected.add(f.id);
        window.renderFixtures?.(); window.updateControlsForSelection?.(); window.syncControlsFromSelection?.(); paintSheet();
      } else if (item.type !== "text") run(COMMAND[item.type](item.ref));
      return;
    }
    picked = i;
    const r = el.getBoundingClientRect();
    drag = { item, node, r, x: e.clientX, y: e.clientY, from: { ...item }, size: e.target.tagName === "S" };
    node.setPointerCapture?.(e.pointerId);
  }
  function sheetMove(e) {
    if (!drag) return;
    const { item, node, r, from } = drag, dx = (e.clientX - drag.x) / r.width * 100, dy = (e.clientY - drag.y) / r.height * 100, round = v => Math.round(v * 2) / 2;
    if (drag.size) { item.w = Math.max(3, Math.min(100 - item.x, round(from.w + dx))); item.h = Math.max(4, Math.min(100 - item.y, round(from.h + dy))); }
    else { item.x = Math.max(0, Math.min(100 - item.w, round(from.x + dx))); item.y = Math.max(0, Math.min(100 - item.h, round(from.y + dy))); }
    Object.assign(node.style, { left: `${item.x}%`, top: `${item.y}%`, width: `${item.w}%`, height: `${item.h}%` });
  }

  // ----------------------------------------------------------------- page

  const HTML = { lists: listsHtml, macros: macrosHtml, snapshots: snapshotsHtml, spots: spotsHtml, hold: holdHtml, sheet: sheetHtml };
  function render() {
    const body = $("toolsBody");
    if (!body) return;
    if (!HTML[tab]) tab = "lists";
    const [, title, , about, help] = ENTRY.get(tab) || [tab, tab], top = body.dataset.tab === tab ? body.scrollTop : 0;
    if (body.dataset.tab !== tab) helping = false;
    body.dataset.tab = tab;
    const menu = MENU.map(([name, items]) => `<h5>${name}</h5>${items.filter(([k]) => HTML[k]).map(([k, t, hint]) => `<button type="button" data-tab="${k}" class="${k === tab ? "on" : ""}"${k === tab ? ' aria-current="page"' : ""}><b>${t}</b><span>${hint || ""}</span></button>`).join("")}`).join("");
    if ($("toolsMenu").dataset.now !== menu) { $("toolsMenu").innerHTML = menu; $("toolsMenu").dataset.now = menu; }
    $("toolsHead").innerHTML = `<div><h3>${title}</h3>${help ? `<button type="button" class="btn-secondary" data-help aria-expanded="${helping}">${helping ? "Hide help" : "How it works"}</button>` : ""}</div><p>${about || ""}</p>${help && helping ? `<p class="tl-help">${help}</p>` : ""}`;
    body.innerHTML = HTML[tab]();
    body.scrollTop = top;
    if (tab === "sheet") paintSheet();
  }
  // Soon, once, and never while something on the page is being typed or dragged.
  function refresh() {
    if (due) return;
    due = true;
    setTimeout(() => {
      due = false;
      if (!visible()) return;
      const a = document.activeElement;
      if (drag || ($("toolsBody")?.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return;
      render();
    }, 30);
  }
  function show(which, name) {
    if (HTML[which]) tab = which;
    if (which === "sheet" && name) { const i = sheets().findIndex((x, n) => x.name.toLowerCase() === String(name).toLowerCase() || String(n + 1) === String(name)); if (i < 0) say(`There's no sheet ${name}`, "warn"); else sheetAt = i; }
    document.querySelector('.nav-link[data-page="tools"]')?.click();
    render();
  }

  async function action(a) {
    const sheet = sheets()[sheetAt];
    switch (a) {
      case "newlist": {
        const n = window.LXCueLists.lists().reduce((m, l) => Math.max(m, l.number), 1) + 1;
        if (!S().selected?.size) return say("Select the lights for the new list first", "warn");
        const r = await window.LXAsk?.(`New cue list ${n}`, [{ key: "name", label: "Name", value: `List ${n}` }], { ok: "Record cue 1" });
        if (!r) return;
        if (window.LXCueLists.record(n, 1)) { window.LXCueLists.byNumber(n).name = r.name.trim() || `List ${n}`; openList = n; }
        return render();
      }
      case "reccue": { const l = window.LXCueLists.byNumber(openList); if (l) window.LXCueLists.record(l.number, String(nextCue(l))); return render(); }
      case "learn": { const r = await window.LXAsk?.("Learn a macro", [{ key: "name", label: "Name", value: "" }], { ok: "Start" }); if (r) window.LXMacros.learn(r.name); return render(); }
      case "newmacro": macroOpen = "new"; return render();
      case "savemacro": {
        const text = $("tlMacroText").value;
        if (!text.trim()) return say("Write some commands first", "warn");
        const m = window.LXMacros.save($("tlMacroName").value, text, macroOpen === "new" ? Math.max(0, ...window.LXMacros.list().map(x => x.number)) + 1 : macroOpen);
        macroOpen = m.number; say(`Macro ${m.number} “${m.name}” saved`); return render();
      }
      case "snap": { const n = TC().snapshots().reduce((m, x) => Math.max(m, x.number), 0) + 1; TC().recordSnapshot(String(n), $("tlSnapName").value.trim(), $("tlSnapFaders").checked); return render(); }
      case "newsheet": { const r = await window.LXAsk?.("New sheet", [{ key: "name", label: "Name", value: `Sheet ${sheets().length + 1}` }], { ok: "Create" }); if (!r) return; sheets().push({ name: r.name.trim() || `Sheet ${sheets().length + 1}`, items: [] }); sheetAt = sheets().length - 1; editing = true; return render(); }
      case "editsheet": editing = !editing; picked = -1; return render();
      case "addselected": { const list = (S().fixtures || []).filter(f => S().selected?.has(f.id)); return list.length ? addLights(list) : say("Select some lights first", "warn"); }
      case "addrig": return addLights((S().fixtures || []).filter(Boolean));
      case "renamesheet": { const r = await window.LXAsk?.("Rename sheet", [{ key: "name", label: "Name", value: sheet.name }], { ok: "Rename" }); if (r?.name.trim()) sheet.name = r.name.trim(); return render(); }
      case "delsheet": { if (!(await window.LXAsk?.(`Delete “${sheet.name}”?`, [], { ok: "Delete", safe: true, message: "Only the layout goes. Your lights, groups and cues stay." }))) return; sheets().splice(sheetAt, 1); return render(); }
    }
  }

  function wire(page) {
    $("toolsMenu").addEventListener("click", e => { const t = e.target.closest("[data-tab]"); if (t) { tab = t.dataset.tab; editing = false; render(); } });
    $("toolsHead").addEventListener("click", e => { if (e.target.closest("[data-help]")) { helping = !helping; render(); } });
    const body = $("toolsBody");
    body.addEventListener("click", e => {
      const b = e.target.closest("button");
      if (b?.dataset.cmd) { run(b.dataset.cmd); b.blur(); return refresh(); }
      if (b?.dataset.a) return void action(b.dataset.a);
      if (b?.dataset.sheet) { sheetAt = Number(b.dataset.sheet); picked = -1; return render(); }
      if (b?.dataset.unpark) { window.LXLayers.unpark(p => String(p.id) === b.dataset.unpark); window.updateDMX?.(); return render(); }
      if (b || e.target.closest("input,label,select,textarea")) return;
      const card = e.target.closest("[data-open]"), macro = e.target.closest("[data-macro]");
      if (card) { openList = Number(card.dataset.open); render(); }
      if (macro) { macroOpen = Number(macro.dataset.macro); render(); }
    });
    body.addEventListener("input", e => { const n = e.target.dataset?.level; if (n) { const l = window.LXCueLists.byNumber(n); if (l) { l.level = Number(e.target.value); window.updateDMX?.(); window.sendToVisualizer?.(); } } });
    body.addEventListener("change", e => {
      const t = e.target, d = t.dataset;
      if (t.id === "tlAdd") { const type = t.value; t.value = ""; if (type) editItem({ type, x: 42, y: 42, w: type === "light" ? 6 : 14, h: type === "light" ? 12 : 9 }, true); return; }
      if (t.id === "tlPartition") window.LXPartition.set(t.value);
      else if (d.listname) TC().setList(d.listname, "name", t.value);
      else if (d.priority) TC().setList(d.priority, "priority", t.value);
      else if (d.only != null) TC().setList(d.only, t.value ? "only" : "everything", t.value);
      else if (d.wins) TC().setList(d.wins, t.value, "");
      else if (d.spot) TC().setSpot(d.cue, d.spot, t.value.trim() || "off");
      else if (d.f) TC().setListCue(openList, num(Number(d.cue)), d.f, t.value.trim() || ({ follow: "off", link: "off", command: "off", delay: "0", time: "0" }[d.f] ?? ""));
      else return;
      // Let a Tab reach the next box before redrawing.
      setTimeout(refresh, 0);
    });
    body.addEventListener("keydown", e => { if (e.key === "Enter" && e.target.matches("input.tl-in")) { e.target.blur(); refresh(); } });
    body.addEventListener("pointerdown", sheetDown);
    body.addEventListener("pointermove", sheetMove);
    for (const type of ["pointerup", "pointercancel"]) body.addEventListener(type, () => { drag = null; });
    body.addEventListener("dblclick", e => { const n = editing && e.target.closest(".tl-it"); if (n) editItem(sheets()[sheetAt].items[Number(n.dataset.i)]); });
    // What's playing and what the lights are doing.
    let was = "";
    setInterval(() => {
      if (!visible()) return;
      if (tab === "sheet") return paintSheet();
      const now = JSON.stringify([S().currentCue, S().nextCue, window.LXCueLists.running(), window.LXMacros.playing().length, window.LXMacros.learning()]);
      if (now !== was) { was = now; refresh(); }
    }, 150);
  }

  function styles() {
    const st = document.createElement("style");
    st.textContent = `
      .tl-page{height:100%;display:grid;grid-template-columns:218px minmax(0,1fr);overflow:hidden}
      #toolsMenu{min-height:0;overflow:auto;scrollbar-width:thin;padding:10px 8px;border-right:1px solid var(--border);background:rgba(0,0,0,.18);display:flex;flex-direction:column;gap:2px}
      #toolsMenu h5{margin:9px 10px 3px;color:var(--text-muted);font-size:11px;font-weight:700}#toolsMenu h5:first-child{margin-top:0}
      #toolsMenu button{flex:none;display:block;width:100%;padding:5px 10px;border-radius:6px;background:transparent;color:var(--text);text-align:left;cursor:pointer}
      #toolsMenu button b{display:block;font-size:13px;font-weight:650;line-height:1.3}#toolsMenu button span{display:block;color:#8c9a97;font-size:11px;line-height:1.35}
      #toolsMenu button:hover{background:rgba(255,255,255,.05)}#toolsMenu button.on{background:var(--accent-soft);box-shadow:inset 2px 0 0 var(--accent)}#toolsMenu button.on b{color:var(--accent-2)}
      .tl-main{min-width:0;min-height:0;display:flex;flex-direction:column;container-type:inline-size}
      #toolsHead{flex:none;padding:14px 18px 12px;border-bottom:1px solid var(--border)}
      #toolsHead>div{display:flex;align-items:center;gap:12px}#toolsHead h3{flex:1;margin:0;font-size:19px;font-weight:700;color:var(--text)}
      #toolsHead p{margin:3px 0 0;max-width:760px;color:var(--text-soft);font-size:13px;line-height:1.5}
      #toolsHead button{width:auto;min-height:30px;padding:0 12px;font-size:12px}
      #toolsHead .tl-help{margin-top:10px;padding:10px 13px;border-radius:8px;background:rgba(255,255,255,.04)}
      #toolsBody{flex:1;min-height:0;overflow:auto;padding:16px 18px 22px;display:flex;flex-direction:column;gap:14px;color:#c9d5d2;font-size:13px}
      #toolsBody>*{flex-shrink:0}
      #toolsBody h4{margin:0;font-size:14px;font-weight:650;color:var(--text)}
      #toolsBody input[type=range],#toolsBody input[type=checkbox]{accent-color:var(--accent)}#toolsBody input[type=checkbox]{width:16px;height:16px;min-height:0;flex:none}
      #toolsBody code,#toolsHead code{padding:1px 5px;border-radius:4px;background:rgba(255,255,255,.07);color:var(--text);font:12px/1.4 var(--mono)}
      .tl-boxes{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,400px),1fr));gap:12px}
      .tl-box{min-width:0;padding:14px 16px;border:1px solid var(--border);border-radius:10px;background:rgba(255,255,255,.022);display:flex;flex-direction:column;gap:11px}.tl-box h4+.tl-note{margin-top:-6px}
      .tl-note{margin:0;max-width:760px;color:#9aa8a5;font-size:12.5px;line-height:1.5}
      .tl-empty{margin:0;padding:22px 16px;border:1px dashed var(--border-strong);border-radius:10px;color:#9aa8a5;text-align:center;line-height:1.5}.tl-box .tl-empty,.tl-split .tl-empty{padding:12px}
      .tl-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.tl-row label{display:flex;gap:7px;align-items:center;color:#9aa8a5}
      #toolsBody button{width:auto;min-height:34px;padding:0 14px;font-size:12.5px;letter-spacing:0;white-space:nowrap}
      .tl-btns button,.tl-item button{min-height:30px;padding:0 11px}
      #toolsBody button.on{background:var(--accent-soft);border-color:var(--accent);color:var(--accent-2)}
      .tl-in{min-height:34px;padding:0 9px;background:var(--bg-0);border:1px solid var(--border-strong);border-radius:6px;color:var(--text);font:inherit}
      input[type=color].tl-in,.tl-form input[type=color]{width:64px;height:34px;padding:3px;background:var(--bg-0);border:1px solid var(--border-strong);border-radius:6px}
      textarea.tl-in{padding:10px;font:13px/1.65 var(--mono);resize:vertical}
      .tl-form{display:flex;flex-wrap:wrap;gap:12px 14px}.tl-form label{display:flex;flex-direction:column;gap:5px;color:#9aa8a5;font-size:12px}.tl-form label.tick{flex-direction:row;align-items:center;align-self:flex-end;min-height:34px;gap:8px}.tl-form input[type=range]{width:170px;height:34px}
      .tl-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,330px),1fr));gap:12px}
      .tl-card{padding:13px;border:1px solid var(--border);border-radius:10px;background:rgba(255,255,255,.022);display:flex;flex-direction:column;gap:11px;cursor:pointer}
      .tl-card.on{border-color:var(--accent)}.tl-card.live .tl-top b{background:#3f9d5a;color:#06120a}
      .tl-top{display:flex;gap:10px;align-items:center}.tl-top b{min-width:28px;padding:4px 7px;border-radius:5px;background:rgba(255,255,255,.08);text-align:center}.tl-top span{flex:1;font-size:14px;font-weight:650;color:var(--text)}.tl-top i{font-style:normal;color:#9aa8a5}
      .tl-card input[type=range]{width:90px}
      .tl-scroll{overflow-x:auto}
      .tl-table{width:100%;border-collapse:collapse}.tl-table th{text-align:left;color:#9aa8a5;font-size:12px;font-weight:600;padding:5px 7px}.tl-table td{padding:6px 7px;border-top:1px solid var(--border)}.tl-table tr.live td{background:rgba(63,157,90,.16)}
      .tl-btns{white-space:nowrap}.tl-btns button{margin-right:4px}
      .tl-split{display:grid;grid-template-columns:minmax(200px,280px) minmax(0,1fr);gap:14px;align-items:start}.tl-edit{display:flex;flex-direction:column;gap:14px;min-width:0}
      .tl-list{display:flex;flex-direction:column;gap:7px}.tl-item{display:flex;flex-wrap:wrap;gap:10px;align-items:center;min-height:46px;padding:7px 11px;border:1px solid var(--border);border-radius:8px;background:rgba(255,255,255,.022)}.tl-item[data-macro],.tl-item[data-pxopen]{cursor:pointer}.tl-item.on{border-color:var(--accent);background:var(--accent-soft)}.tl-item>span{flex:1;min-width:0;color:var(--text)}.tl-item i{font-style:normal;color:#9aa8a5}.tl-split .tl-item i{display:block;font-size:12px}
      .tl-days{display:flex;gap:4px}#toolsBody .tl-days button{min-height:30px;padding:0 8px;font-size:12px}
      .tl-ticks{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:8px 14px}.tl-ticks label{display:flex;gap:8px;align-items:center;min-width:0;line-height:1.35}
      .tl-rec{color:#ff8a8a}.tl-on{color:#7fd79a}
      .tl-calls{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:12px}.tl-calls div{padding:13px;border:1px solid var(--border);border-radius:10px;background:rgba(255,255,255,.022);display:flex;flex-direction:column;gap:5px;font-size:15px}.tl-calls span+span{color:#9aa8a5}
      @container (max-width:640px){.tl-split{grid-template-columns:1fr}}
      @media (max-width:1150px){.tl-page{grid-template-columns:148px minmax(0,1fr)}#toolsMenu button span{display:none}}
      .tl-sheet{position:relative;flex:1 0 420px;min-height:420px;border:1px solid var(--border);border-radius:9px;background:#090e11;overflow:hidden;user-select:none}.tl-sheet.edit{background-image:linear-gradient(#141d22 1px,transparent 1px),linear-gradient(90deg,#141d22 1px,transparent 1px);background-size:5% 5%}
      .tl-sheet .tl-empty{padding:16px}
      .tl-it{position:absolute;box-sizing:border-box;display:flex;flex-direction:column;align-items:center;justify-content:center;border:1px solid var(--border-strong);border-left:5px solid var(--c,var(--border-strong));border-radius:7px;background:#152026;color:#e3ebe9;cursor:pointer;overflow:hidden;text-align:center;touch-action:none}
      .tl-it.text{border:0;background:none;color:var(--c,#9fb0ac);cursor:default}.tl-it.light{border:1px solid var(--border);background:#0d1418}.tl-it.light.sel{border:2px solid #f3c969}.tl-it.light.gone{opacity:.4}
      .tl-it u{position:absolute;inset:0 0 45% 0}.tl-it.light b,.tl-it.light i{position:relative;font-style:normal;font-size:11px;text-shadow:0 1px 2px #000,0 0 3px #000}
      .tl-sheet.edit .tl-it{cursor:move}.tl-it.picked{outline:2px solid #5ca8ff}.tl-it s{position:absolute;right:0;bottom:0;width:12px;height:12px;background:#5ca8ff;cursor:nwse-resize}`;
    document.head.appendChild(st);
  }

  function install(tries = 0) {
    const settings = document.querySelector('.nav-link[data-page="settings"]'), main = document.querySelector("main.workspace");
    if (!settings || !main) { if (tries < 100) setTimeout(() => install(tries + 1), 200); return; }
    if ($("page-tools")) return;
    styles();
    const page = document.createElement("div");
    page.className = "page";
    page.id = "page-tools";
    page.innerHTML = `<section class="panel tl-page"><nav id="toolsMenu" aria-label="Tools"></nav><div class="tl-main"><header id="toolsHead"></header><div id="toolsBody"></div></div></section>`;
    main.appendChild(page);
    const nav = document.createElement("button");
    nav.className = "nav-link";
    nav.dataset.page = "tools";
    nav.title = "Tools";
    nav.innerHTML = `<span class="nav-icon">⚒</span><span class="nav-text">Tools</span><b></b>`;
    settings.before(nav);
    nav.addEventListener("click", e => {
      e.preventDefault();
      document.querySelectorAll(".nav-link, .page").forEach(x => x.classList.remove("active"));
      nav.classList.add("active");
      page.classList.add("active");
      const title = $("topPageTitle");
      if (title) title.textContent = "TOOLS";
      render();
    });
    document.querySelectorAll(".nav-link[data-page]").forEach((b, i) => { const tag = b.querySelector("b"); if (tag) tag.textContent = String(i + 1).padStart(2, "0"); });
    wire(page);
    render();
  }
  window.addEventListener("lx-show-file", () => { sheetAt = 0; editing = false; refresh(); });

  // Other files add their own tabs: add(key, title, () => html).
  function add(key, title, html) {
    if (HTML[key]) return;
    HTML[key] = html;
    if (!ENTRY.has(key)) { const item = [key, title]; MENU[MENU.length - 1][1].push(item); ENTRY.set(key, item); }
    if ($("toolsBody")) render();
  }
  window.LXTools = Object.freeze({ show, refresh, spotSheet, tab: () => tab, add, redraw: () => { if (visible()) render(); } });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => install(), { once: true });
  else install();
})();
