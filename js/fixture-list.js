"use strict";
/*
 * The Fixtures list on the Live page: number, name, and what each light is doing
 * now, as its colour, a bar and a percentage. renderFixtures() in fixtures.js
 * makes the rows; this fills them in and keeps them right through fades, which
 * don't redraw the list. The address and mode are in the tooltip and in Fixture
 * Info (right-click a light).
 */
(() => {
  let decode = null; // what a light's DMX looks like, shared with the visualiser
  import("./visualizer/decode.js").then(module => { decode = module; }).catch(error => console.warn("[FIXTURES] decode module", error));

  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  // "Showtec Performer 1500 Fresnel (6 channel)" → "Performer 1500 Fresnel", so the
  // part that tells lights apart fits. The whole name is in the tooltip.
  const MAKERS = /^(showtec|chauvet( dj| professional)?|generic|martin|robe|etc|adj|american dj|eurolite|stairville|cameo|clay paky|ayrton|elation|prolights|qtx|equinox|infinity|varytec|fun generation|betopper|zero 88|strand|selecon|philips|litecraft)\s+(?=\S)/i;
  const shortName = name => { const whole = String(name || ""); return whole.replace(/\s*(\([^()]*\)|\[[^\[\]]*\])/g, "").replace(MAKERS, "") || whole; };

  function html(f, number) {
    return `<b class="fl-n">${esc(number)}</b><span class="fl-name">${esc(shortName(f.name))}</span><span class="fl-now"><i class="fl-dot"></i><i class="fl-bar"><i></i></i><em>\u2013</em></span>`;
  }
  const title = f => `${f.name}\nUniverse ${f.uni}, address ${f.addr}${f.note ? `\nNote: ${f.note}` : ""}\nRight-click for more`;

  const COLOURED = ["r", "g", "b", "red", "green", "blue", "cyan", "magenta", "yellow", "hue", "colorWheel", "colourWheel", "color", "colour", "wheel"];
  function outputColour(f) {
    const dmx = window.State?.dmx;
    if (!decode || !dmx) return null;
    const def = window.getFixtureDefinition?.(f) || window.FixtureLibrary?.[f.name], base = def ? decode.baseAddress(f) : -1;
    if (base < 0) return null;
    const d = decode.decodeFixture(def, dmx, base, f.name, f.manualShutters, f.beamAngle);
    if (d.intensity <= 0.004) return null;
    // A white light's warmth is a hint here, or tungsten looks like an orange gel.
    const top = Math.max(...d.rgb) || 1;
    return COLOURED.some(k => typeof def.map?.[k] === "number") ? d.rgb : d.rgb.map(c => 0.65 + 0.35 * c / top);
  }

  function paint() {
    const list = document.getElementById("fixtureList"), S = window.State;
    if (!list?.offsetParent || !S?.fixtures) return;
    const states = window.LXStage?.inEditor() ? S.fixtureStates : window.LXLayers?.effective(S.fixtureStates || new Map()) || S.fixtureStates;
    const byId = new Map(S.fixtures.filter(Boolean).map(f => [String(f.id), f]));
    for (const row of list.children) {
      const f = byId.get(row.dataset.fixtureId), now = row.querySelector(".fl-now");
      if (!f || !now) continue;
      const exact = Math.max(0, Math.min(100, Number(states?.get(f.id)?.intensity) || 0)), level = Math.round(exact);
      const rgb = level > 0 ? outputColour(f) : null;
      const colour = rgb ? `rgb(${rgb.map(c => Math.round(Math.max(0, Math.min(1, c)) * 255)).join(",")})` : "";
      const key = `${exact.toFixed(1)}|${colour}`;
      if (now.__key === key) continue;
      now.__key = key;
      now.classList.toggle("on", level > 0);
      now.style.setProperty("--c", colour || "transparent");
      now.style.setProperty("--l", (exact / 100).toFixed(3));
      // The text node itself, so watchers of the list's rows aren't woken by a fade.
      const text = now.querySelector("em").firstChild, words = level > 0 ? `${level}%` : "Off";
      if (text.nodeValue !== words) text.nodeValue = words;
    }
  }

  window.LXFixtureList = Object.freeze({ html, title, paint });
  // Every frame, so the bars glide through a fade. A row that hasn't changed isn't touched.
  const frame = () => { requestAnimationFrame(frame); paint(); };
  requestAnimationFrame(frame);
})();
