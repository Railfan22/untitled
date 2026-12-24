"use strict";

/*
 * Colours by gel number, as designers write them down:
 *
 *   lee 201            the selected lights to Lee 201 (also L201)
 *   rosco 02           …to Rosco 02 (also R02)
 *   1 thru 4 lee 201   those lights; group Front lee 201 too
 *   gels               the gel picker: search by number, name or colour
 *
 * The colour is what the maker shows for the gel (js/gel-data.js), at full
 * strength: how bright the light is stays its own.
 */
(function () {
  if (window.LXGels) return;
  const S = () => window.State || {};
  const say = (m, t = "ok") => (window.log?.(m, t), true);
  const esc = v => String(v ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const BRAND = { lee: "Lee", rosco: "Rosco" };
  const all = Object.keys(BRAND).flatMap(brand => String(window.LXGelData?.[brand] || "").split("\n").filter(Boolean).map(line => {
    const [number, name, hex] = line.split("|");
    return { brand, number, name, hex };
  }));
  const plain = n => String(n).toUpperCase().replace(/^0+(?=.)/, "");
  const find = (brand, number) => all.find(g => g.brand === brand && plain(g.number) === plain(number)) || null;

  function colourOf(gel) {
    const rgb = [0, 2, 4].map(i => parseInt(gel.hex.slice(i, i + 2), 16)), top = Math.max(...rgb) || 1;
    const [r, g, b] = rgb.map(v => v / top), min = Math.min(r, g, b), d = 1 - min, light = (1 + min) / 2;
    if (d < 1e-6) return { hue: 0, sat: 0, light: 100 };
    const h = r === 1 ? ((g - b) / d + 6) % 6 : g === 1 ? (b - r) / d + 2 : (r - g) / d + 4;
    return { hue: h * 60, sat: d / (1 - Math.abs(2 * light - 1)) * 100, light: light * 100 };
  }
  // What a search finds: "201", "l201", "lee blue", "amber".
  function search(text) {
    const words = String(text || "").trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return all;
    return all.filter(g => words.every(w => {
      const m = w.match(/^([lr])0*(\d+)$/);
      if (m) return g.brand[0] === m[1] && plain(g.number).startsWith(m[2]);
      if (/^\d+$/.test(w)) return plain(g.number).startsWith(plain(w)) || g.number.startsWith(w);
      return g.name.toLowerCase().includes(w) || g.brand === w;
    }));
  }

  function apply(gel, ids = null) {
    if (ids) { S().selected = new Set(ids); window.renderFixtures?.(); window.updateControlsForSelection?.(); }
    if (!S().selected?.size) return say(`Select some lights first, or say which: 1 thru 4 ${gel.brand} ${gel.number}`, "warn");
    window.applyColour(colourOf(gel));
    return say(`${BRAND[gel.brand]} ${gel.number} ${gel.name}: ${S().selected.size} light${S().selected.size === 1 ? "" : "s"}`);
  }

  function command(raw) {
    const text = String(raw ?? "").trim();
    if (/^gels?$/i.test(text)) { window.LXWindows?.open("gels"); return true; }
    const m = text.match(/^(?:(.+?)\s+)?(?:(lee|rosco|roscolux)\s*#?\s*|([lr])(?=\d))((?:SC)?\d+)$/i);
    if (!m) return false;
    const brand = (m[2] || m[3]).toLowerCase()[0] === "l" ? "lee" : "rosco";
    let ids = null;
    if (m[1]) {
      ids = window.LXToolCommands.idsFrom(m[1]);
      if (!ids.length) return m[2] ? say(`No lights “${m[1]}”`, "warn") : false;
    }
    const gel = find(brand, m[4]);
    if (!gel) return say(`There's no colour for ${BRAND[brand]} ${m[4]} in the list. Type gels to look through them`, "warn");
    return apply(gel, ids);
  }
  window.LXCommands.use("gels", previous => function (raw) { return command(raw) ? true : previous.apply(this, arguments); });

  function build(body) {
    if (!document.getElementById("gelStyles")) {
      const st = document.createElement("style"); st.id = "gelStyles";
      st.textContent = `.gel{height:100%;display:flex;flex-direction:column;gap:8px;padding:10px;box-sizing:border-box}
        .gel input{height:32px;padding:0 10px;background:#0d1418;border:1px solid var(--border);border-radius:6px;color:#e3ebe9;font:inherit}
        .gel p{margin:0;color:#8c9a97;font-size:11px;line-height:1.45}
        .gel-list{flex:1;min-height:0;overflow:auto;display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));grid-auto-rows:44px;gap:6px;align-content:start}
        .gel-list button{display:flex;align-items:center;gap:8px;padding:0 8px 0 0;border:1px solid var(--border);border-radius:6px;background:#0d1418;color:#c9d5d2;font-size:11px;text-align:left;cursor:pointer;overflow:hidden}
        .gel-list button:hover{border-color:#5ca8ff}.gel-list i{align-self:stretch;width:34px;flex:none}.gel-list b{display:block;color:#e3ebe9;font-size:12px}
        .gel-list span{min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}`;
      document.head.appendChild(st);
    }
    body.innerHTML = `<div class="gel"><input type="search" placeholder="201, R02, amber, lee blue…" aria-label="Find a gel"><p>Click one to put it on the selected lights. It's a close match on an LED light, not an exact one.</p><div class="gel-list"></div></div>`;
    const input = body.querySelector("input"), list = body.querySelector(".gel-list");
    const draw = () => {
      const found = search(input.value);
      list.innerHTML = found.map(g => `<button type="button" data-gel="${g.brand}:${g.number}" title="${esc(`${BRAND[g.brand]} ${g.number} ${g.name}`)}"><i style="background:#${g.hex}"></i><span><b>${BRAND[g.brand]} ${g.number}</b>${esc(g.name)}</span></button>`).join("") || "<p>No gel like that.</p>";
    };
    input.addEventListener("input", draw);
    input.addEventListener("keydown", e => { e.stopPropagation(); if (e.key === "Enter") { const [first] = search(input.value); if (first) apply(first); } });
    list.addEventListener("click", e => { const b = e.target.closest("[data-gel]"); if (b) { const [brand, n] = b.dataset.gel.split(":"); apply(find(brand, n)); } });
    draw();
  }
  function install(tries = 0) {
    if (window.LXWindows?.register) window.LXWindows.register({ id: "gels", title: "Gels", build, w: 520, h: 460 });
    else if (tries < 40) setTimeout(() => install(tries + 1), 250);
  }
  install();

  window.LXGels = Object.freeze({ find, search, apply, colourOf, all: () => all });
})();
