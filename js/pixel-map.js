"use strict";

/*
 * Pixel mapping: a moving picture spread over lights or LED tape, one
 * pixel each.
 *
 *   lights   a grid of patched colour lights, row by row (8 pars as 4 × 2)
 *   strip    LED tape straight on DMX, 3 or 4 channels a pixel, not patched
 *
 * What it shows: a built-in pattern, words that scroll, a picture or a video.
 *
 *   pixels               Tools → Pixels
 *   pixels 1 go          start map 1 (fades in over 1 s; pixels 1 go 5 for 5 s)
 *   pixels 1 stop        fade it out     pixels stop    all of them
 *   pixels 1 level 60    pixels 1 speed 2
 *
 * They go in a cue's Command too. A map plays over the show like a cue list
 * does (js/output-layers.js): nothing of it is recorded, and stopping it
 * leaves the lights where the show has them. The grand master and blackout
 * work on strips as well.
 *
 * State.pixelMaps = [{ number, name, w, h, snake, kind, lights: "1 thru 8",
 *   universe, address, order, content: { type, colour, text, image, video }, speed, level }]
 */
(function () {
  if (window.LXPixels) return;
  const S = () => window.State || {};
  const say = (m, t = "ok") => (window.log?.(m, t), true);
  const esc = v => String(v ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const maps = () => (Array.isArray(S().pixelMaps) ? S().pixelMaps : (S().pixelMaps = []));
  const byNumber = n => maps().find(m => m.number === Number(n)) || null;
  const MAX = 64, ORDERS = ["RGB", "GRB", "BGR", "RGBW", "GRBW"];
  const TYPES = { rainbow: "Rainbow", wave: "Wave of a colour", fire: "Fire", sparkle: "Sparkle", chase: "One pixel chasing", text: "Scrolling words", image: "A picture", video: "A video" };
  const running = new Map(); // number -> { from, to, at, ms, t, last } (its fade, and its own clock)

  // ------------------------------------------------------------- picture

  const hsv = (h, s, v) => { const f = n => { const k = (n + h * 6) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); }; return [f(5), f(3), f(1)]; };
  const hash = (x, y, z = 0) => { const n = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return n - Math.floor(n); };
  const rgbOf = hex => { const m = /^#?([0-9a-f]{6})$/i.exec(hex || ""); return m ? [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16) / 255) : [0.2, 0.5, 1]; };

  const media = new Map(); // number -> { key, el, canvas, ctx, ready, failed }
  function mediaOf(map) {
    const c = map.content || {}, key = c.type === "video" ? `v:${c.video}` : `i:${(c.image || "").length}:${(c.image || "").slice(-40)}`;
    let m = media.get(map.number);
    if (m?.key === key) return m;
    if (m?.url) URL.revokeObjectURL(m.url);
    m?.el?.pause?.();
    m = { key, el: null, ready: false };
    media.set(map.number, m);
    if (c.type === "image" && c.image) { m.el = new Image(); m.el.onload = () => { m.ready = true; }; m.el.src = c.image; }
    if (c.type === "video" && c.video) {
      const fail = () => { m.failed = true; say(`Pixels ${map.number}: can't open ${c.video.split(/[\\/]/).pop()}. Choose the video again on this computer`, "warn"); };
      (async () => {
        const data = await window.LXMedia?.read(c.video);
        if (!data) return fail();
        m.url = URL.createObjectURL(new Blob([data.data], { type: data.mime }));
        const v = m.el = document.createElement("video");
        v.muted = true; v.loop = true; v.playsInline = true; v.src = m.url;
        v.onloadeddata = () => { m.ready = true; if (running.has(map.number)) v.play().catch(() => {}); };
        v.onerror = fail;
      })().catch(fail);
    }
    return m;
  }
  function drawn(map, source, w, h) {
    const m = mediaOf(map);
    m.canvas ||= document.createElement("canvas");
    if (m.canvas.width !== w || m.canvas.height !== h) { m.canvas.width = w; m.canvas.height = h; }
    const ctx = m.ctx ||= m.canvas.getContext("2d", { willReadFrequently: true });
    ctx.fillStyle = "#000"; ctx.fillRect(0, 0, w, h);
    source(ctx);
    return ctx.getImageData(0, 0, w, h).data;
  }

  // The picture now: w × h × [r, g, b], 0-1. t is seconds of its own clock.
  function frame(map, t) {
    const w = Math.max(1, map.w | 0), h = Math.max(1, map.h | 0), c = map.content || {}, out = new Float32Array(w * h * 3);
    const put = (x, y, rgb, k = 1) => { const i = (y * w + x) * 3; out[i] = rgb[0] * k; out[i + 1] = rgb[1] * k; out[i + 2] = rgb[2] * k; };
    const colour = rgbOf(c.colour);
    if (["text", "image", "video"].includes(c.type)) {
      const m = c.type === "text" ? { ready: true } : mediaOf(map);
      if (!m.ready) return out;
      const data = drawn(map, ctx => {
        if (c.type !== "text") { ctx.imageSmoothingQuality = "high"; ctx.drawImage(m.el, 0, 0, w, h); return; }
        ctx.font = `bold ${Math.max(6, h)}px sans-serif`; ctx.textBaseline = "middle";
        ctx.fillStyle = `rgb(${colour.map(v => Math.round(v * 255)).join()})`;
        const text = c.text || "Light Spark", wide = ctx.measureText(text).width + w;
        ctx.fillText(text, w - (t * 4) % wide, h / 2);
      }, w, h);
      for (let i = 0; i < w * h; i++) for (let k = 0; k < 3; k++) out[i * 3 + k] = data[i * 4 + k] / 255;
      return out;
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (c.type === "wave") put(x, y, colour, (Math.sin((x / w + y / h * 0.3) * Math.PI * 2 - t * 2) + 1) / 2);
      else if (c.type === "fire") {
        const up = h > 1 ? y / (h - 1) : 0.7, a = Math.floor(t * 9), f = t * 9 - a;
        const flick = hash(x, y, a) * (1 - f) + hash(x, y, a + 1) * f, heat = Math.max(0, Math.min(1, 0.25 + up * 0.55 + (flick - 0.5) * 0.7));
        put(x, y, [Math.min(1, heat * 1.6), Math.max(0, heat * 1.1 - 0.35), Math.max(0, heat - 0.92)]);
      } else if (c.type === "sparkle") {
        const s = t * 1.5 + hash(x, y) * 7, k = Math.floor(s), p = s - k;
        put(x, y, colour, hash(x, y, k + 9) > 0.65 ? Math.sin(p * Math.PI) ** 2 : 0);
      } else if (c.type === "chase") put(x, y, colour, Math.floor(t * 8) % (w * h) === y * w + x ? 1 : 0);
      else put(x, y, hsv((((x / w + y / h * 0.25 - t * 0.15) % 1) + 1) % 1, 1, 1));
    }
    return out;
  }

  // ------------------------------------------------------------- playing

  const envelope = (run, now) => { const p = run.ms <= 0 ? 1 : Math.max(0, Math.min(1, (now - run.at) / run.ms)); return run.from + (run.to - run.from) * p; };
  let frames = new Map(), clock = null; // number -> { map, env, data }, worked out once a tick
  function step(now) {
    clock = null;
    const next = new Map();
    for (const [number, run] of running) {
      const map = byNumber(number), env = envelope(run, now);
      if (!map || (run.to === 0 && env <= 0)) { running.delete(number); media.get(number)?.el?.pause?.(); continue; }
      run.t += Math.min(0.2, Math.max(0, (now - run.last) / 1000)) * (Number(map.speed) || 1); run.last = now;
      next.set(number, { map, env: env * Math.max(0, Math.min(100, Number(map.level ?? 100))) / 100, data: frame(map, run.t) });
    }
    frames = next;
    window.updateDMX?.(); window.sendToVisualizer?.();
    if (running.size) clock = window.LXClock.frame(step); else window.LXTools?.refresh();
  }
  const wake = () => { if (clock == null) clock = window.LXClock.frame(step); };
  function go(number, seconds = 1) {
    const map = byNumber(number);
    if (!map) return say(`There's no pixel map ${number}`, "warn");
    const now = performance.now(), run = running.get(map.number);
    running.set(map.number, { from: run ? envelope(run, now) : 0, to: 1, at: now, ms: seconds * 1000, t: run?.t || 0, last: now });
    if (map.content?.type === "video") { const m = mediaOf(map); if (m.ready) { m.el.playbackRate = Math.max(0.25, Math.min(4, Number(map.speed) || 1)); m.el.play().catch(() => {}); } }
    wake(); window.LXTools?.refresh();
    return say(`Pixels ${map.number} “${map.name}”: on`);
  }
  function stop(number, seconds = 1, quiet = false) {
    const now = performance.now();
    for (const [n, run] of running) if (number == null || n === Number(number)) { run.from = envelope(run, now); run.to = 0; run.at = now; run.ms = seconds * 1000; }
    wake(); window.LXTools?.refresh();
    return quiet || say(number == null ? "Pixels off" : `Pixels ${number}: off`);
  }

  // Which pixel (x, y) each step along the cable is.
  const cell = (map, i) => { const y = Math.floor(i / map.w), x = i % map.w; return [map.snake && y % 2 ? map.w - 1 - x : x, y]; };
  const lightIds = map => { const order = window.LXFaders?.parseNumbers?.(map.lights) || []; return order.map(n => (S().fixtures || []).find(f => Number(f?.fixtureNumber) === n)?.id).filter(Boolean); };

  // Lights: over the show, just before the DMX is worked out.
  function layer(edit) {
    for (const { map, env, data } of frames.values()) {
      if (map.kind === "strip" || !(env > 0)) continue;
      lightIds(map).slice(0, map.w * map.h).forEach((id, i) => {
        const [x, y] = cell(map, i), at = (y * map.w + x) * 3, rgb = [data[at], data[at + 1], data[at + 2]], top = Math.max(...rgb), st = edit(id);
        if (!st) return;
        st.intensity = (Number(st.intensity) || 0) * (1 - env) + top * 100 * env;
        if (top <= 0.004) return;
        const [r, g, b] = rgb.map(v => v / top), min = Math.min(r, g, b), d = 1 - min, light = (1 + min) / 2;
        const colour = { hue: d < 1e-6 ? 0 : 60 * (r === 1 ? ((g - b) / d + 6) % 6 : g === 1 ? (b - r) / d + 2 : (r - g) / d + 4), sat: d < 1e-6 ? 0 : d / (1 - Math.abs(2 * light - 1)) * 100, light: light * 100 };
        Object.assign(st, window.withCMY ? window.withCMY(id, { ...st, ...colour, mixW: 1 }, colour) : { ...colour, mixW: 1 });
      });
    }
  }
  // Where each pixel of a strip is: a pixel never splits over two universes.
  function places(map) {
    const n = (map.order || "RGB").length, out = [];
    let u = Math.max(1, map.universe | 0), a = Math.max(1, map.address | 0);
    for (let i = 0; i < map.w * map.h; i++) { if (a + n - 1 > 512) { u++; a = 1; } out.push((u - 1) * 512 + a - 1); a += n; }
    return out;
  }
  function paint(dmx) {
    const s = S();
    for (const { map, env, data } of frames.values()) {
      if (map.kind !== "strip") continue;
      const k = s.blackout || s.emergency ? 0 : env * (window.LXFaders?.grand?.() ?? 1), order = map.order || "RGB";
      places(map).forEach((base, i) => {
        const [x, y] = cell(map, i), at = (y * map.w + x) * 3;
        let rgb = [data[at], data[at + 1], data[at + 2]], white = 0;
        if (order.includes("W")) { white = Math.min(...rgb); rgb = rgb.map(v => v - white); }
        [...order].forEach((ch, o) => { if (base + o < dmx.length) dmx[base + o] = Math.round(255 * k * (ch === "W" ? white : rgb["RGB".indexOf(ch)])); });
      });
    }
  }
  // Strips aren't patched, so the outputs ask which other channels to send:
  // [universe, first channel (0-511), how many].
  function channels() {
    const out = [];
    for (const map of maps()) if (map.kind === "strip") {
      const n = (map.order || "RGB").length;
      for (const p of places(map)) { const u = Math.floor(p / 512) + 1, a = p % 512, last = out[out.length - 1]; if (last && last[0] === u && last[1] + last[2] === a) last[2] += n; else out.push([u, a, n]); }
    }
    return out;
  }
  // For the visualiser: each tape, and the DMX channel each pixel starts at, row by row.
  function tapes() {
    const strips = maps().filter(m => m.kind === "strip");
    return {
      key: JSON.stringify(strips.map(m => [m.number, m.name, m.w, m.h, m.snake, m.universe, m.address, m.order])),
      list: () => strips.map(m => {
        const cells = new Array(m.w * m.h);
        places(m).forEach((base, i) => { const [x, y] = cell(m, i); cells[y * m.w + x] = base; });
        return { number: m.number, name: m.name, w: m.w, h: m.h, order: m.order || "RGB", cells };
      })
    };
  }
  function clash(map) {
    if (map.kind !== "strip") return "";
    const mine = new Set(places(map).flatMap(p => [...(map.order || "RGB")].map((_, o) => p + o)));
    const hit = (S().fixtures || []).find(f => { const base = window.getFixtureBaseAddress?.(f), n = Number(window.getFixtureDefinition?.(f)?.channels) || 1; if (!(base >= 0)) return false; for (let i = 0; i < n; i++) if (mine.has(base + i)) return true; return false; });
    return hit ? `It shares DMX channels with light ${hit.fixtureNumber}. Move one of them.` : "";
  }

  // ------------------------------------------------------------ commands

  window.LXCommands.use("pixels", previous => function (raw) {
    const text = String(raw ?? "").trim().toLowerCase();
    if (/^pixels?(?: maps?)?$/.test(text)) { window.LXTools?.show("pixels"); return true; }
    let m = text.match(/^pixels?\s+(?:stop|off)(?:\s+(\d*\.?\d+))?$/);
    if (m) return stop(null, m[1] != null ? Number(m[1]) : 1);
    m = text.match(/^pixels?\s+(\d+)\s+(go|on|start|stop|off|level|speed|@)\s*(full|\d*\.?\d+)?%?$/);
    if (!m) return previous.apply(this, arguments);
    const map = byNumber(m[1]), v = m[3] === "full" ? 100 : m[3] != null ? Number(m[3]) : null;
    if (!map) return say(`There's no pixel map ${m[1]}. Make one in Tools → Pixels`, "warn");
    if (/^(go|on|start)$/.test(m[2])) return go(map.number, v ?? 1);
    if (/^(stop|off)$/.test(m[2])) return stop(map.number, v ?? 1);
    if (v == null) return say(`Try: pixels ${map.number} level 60, or pixels ${map.number} speed 2`, "warn");
    if (m[2] === "speed") map.speed = Math.max(0.1, Math.min(10, v)); else map.level = Math.max(0, Math.min(100, v));
    window.LXTools?.refresh();
    return say(`Pixels ${map.number}: ${m[2] === "speed" ? `speed ${map.speed}` : `level ${map.level}%`}`);
  });

  // ---------------------------------------------------------------- page

  let open = null;
  function html() {
    const all = maps(), map = byNumber(open) || all[0] || null;
    open = map?.number ?? null;
    const c = map?.content || {}, opt = (list, v) => list.map(([k, t]) => `<option value="${k}"${String(v) === String(k) ? " selected" : ""}>${t}</option>`).join("");
    const f = (key, v, attrs = "", w = 70) => `<input class="tl-in" style="width:${w}px" data-px="${key}" value="${esc(v ?? "")}" ${attrs}>`;
    const on = m => Boolean(running.get(m.number)?.to), strip = map?.kind === "strip";
    const goStop = m => `<button type="button" class="${on(m) ? "btn-secondary" : "btn-primary"}" data-cmd="pixels ${m.number} ${on(m) ? "stop" : "go"}">${on(m) ? "Stop" : "Go"}</button>`;
    const where = map && (strip
      ? `<label>Pixels across${f("w", map.w, 'type="number" min="1" max="64"', 80)}</label><label>Rows${f("h", map.h, 'type="number" min="1" max="64"', 70)}</label><label>Universe${f("universe", map.universe, 'type="number" min="1" max="10"', 70)}</label><label>Address${f("address", map.address, 'type="number" min="1" max="512"', 80)}</label><label>Colour order<select class="tl-in" data-px="order">${opt(ORDERS.map(o => [o, o]), map.order)}</select></label>`
      : `<label>Lights, in order${f("lights", map.lights, 'placeholder="1 thru 8"', 220)}</label><label>Lights across${f("w", map.w, 'type="number" min="1" max="64"', 80)}</label><label>Rows${f("h", map.h, 'type="number" min="1" max="64"', 70)}</label>`);
    return `<div class="tl-row"><button type="button" class="btn-primary" data-pxa="lights">＋ On the selected lights</button><button type="button" class="btn-secondary" data-pxa="strip">＋ On LED tape</button>${all.length ? `<button type="button" class="btn-secondary" data-cmd="pixels stop">Stop all</button>` : ""}</div>
      ${map ? `<div class="tl-split"><div class="tl-list">${all.map(m => `<div class="tl-item${m === map ? " on" : ""}" data-pxopen="${m.number}"><b>${m.number}</b><span>${esc(m.name)} <i>${TYPES[m.content?.type] || ""}</i></span>${goStop(m)}</div>`).join("")}</div>
      <div class="tl-edit">
        <section class="tl-box"><canvas id="pxView" width="${map.w}" height="${map.h}" style="width:100%;aspect-ratio:${map.w}/${map.h};max-height:170px;object-fit:contain;image-rendering:pixelated;background:#000;border-radius:7px"></canvas>
          <div class="tl-form"><label>What it shows<select class="tl-in" data-px="type">${opt(Object.entries(TYPES), c.type)}</select></label>
          ${["wave", "sparkle", "chase", "text"].includes(c.type) ? `<label>Colour<input type="color" data-px="colour" value="${esc(c.colour || "#3380ff")}"></label>` : ""}${c.type === "text" ? `<label>Words${f("text", c.text, "", 180)}</label>` : ""}
          <label>Brightness<input type="range" min="0" max="100" data-px="level" value="${Number(map.level ?? 100)}"></label><label>Speed<input type="range" min="0.1" max="4" step="0.1" data-px="speed" value="${Number(map.speed ?? 1)}"></label></div>
          ${c.type === "image" ? `<div class="tl-row"><button type="button" class="btn-secondary" data-pxa="image">${c.image ? "Change the picture…" : "Choose a picture…"}</button></div>` : ""}${c.type === "video" ? `<div class="tl-row"><button type="button" class="btn-secondary" data-pxa="video">${c.video ? "Change the video…" : "Choose a video…"}</button><span>${esc((c.video || "").split(/[\\/]/).pop())}</span></div>` : ""}</section>
        <section class="tl-box"><h4>${strip ? "The tape" : "The lights"}</h4><div class="tl-form"><label>Name${f("name", map.name, "", 150)}</label>${where}<label class="tick"><input type="checkbox" data-px="snake"${map.snake ? " checked" : ""}>Every other row runs backwards</label></div>
          ${clash(map) ? `<p class="tl-rec">${esc(clash(map))}</p>` : ""}${!strip && lightIds(map).length !== map.w * map.h ? `<p class="tl-rec">You have ${lightIds(map).length} lights, but ${map.w} across × ${map.h} rows is ${map.w * map.h}.</p>` : ""}
          <div class="tl-row">${strip ? `<button type="button" class="btn-secondary" data-pxa="viz">Show it in the 3D view</button>` : ""}<button type="button" class="btn-secondary" data-pxa="delete">Delete</button></div>
          ${strip ? `<p class="tl-note">In the 3D view, press Build to move the tape, resize it or make it an arch.</p>` : ""}</section>
      </div></div>` : `<p class="tl-empty">Nothing here yet.<br>Select some colour lights on Live Control, then come back and press “On the selected lights”.</p>`}`;
  }
  function add(kind) {
    const number = Math.max(0, ...maps().map(m => m.number)) + 1, base = { number, name: `Pixels ${number}`, snake: false, content: { type: "rainbow", colour: "#3380ff" }, speed: 1, level: 100 };
    if (kind === "strip") maps().push({ ...base, kind, w: 30, h: 1, universe: 2, address: 1, order: "RGB" });
    else {
      const chosen = (S().fixtures || []).filter(f => f && S().selected?.has(f.id)).map(f => Number(f.fixtureNumber)).sort((a, b) => a - b);
      if (!chosen.length) return say("Select the colour lights for it first", "warn");
      maps().push({ ...base, kind: "lights", w: Math.min(MAX, chosen.length), h: 1, lights: chosen.join(", ") });
    }
    open = number; window.LXTools?.redraw();
    return byNumber(number);
  }
  function setValue(map, key, el) {
    const v = el.value, n = Math.round(Number(v)), c = map.content ||= { type: "rainbow" };
    if (key === "name") map.name = v.trim() || map.name;
    else if (key === "w" || key === "h") map[key] = Math.max(1, Math.min(MAX, n || 1));
    else if (key === "snake") map.snake = el.checked;
    else if (key === "universe") map.universe = Math.max(1, Math.min(10, n || 1));
    else if (key === "address") map.address = Math.max(1, Math.min(510, n || 1));
    else if (key === "order") map.order = v;
    else if (key === "lights") map.lights = v;
    else if (key === "level" || key === "speed") map[key] = Number(v);
    else c[key] = v;
  }
  function picture(map, file) {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      const c = document.createElement("canvas"), k = Math.min(1, 128 / Math.max(img.naturalWidth, img.naturalHeight));
      c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url); map.content.image = c.toDataURL("image/png"); window.LXTools?.redraw();
    };
    img.onerror = () => { URL.revokeObjectURL(url); say("That picture couldn't be opened", "warn"); };
    img.src = url;
  }
  document.addEventListener("click", async e => {
    const b = e.target.closest?.("#toolsBody [data-pxa]"), item = !e.target.closest?.("button") && e.target.closest?.("#toolsBody [data-pxopen]"), map = byNumber(open);
    if (item) { open = Number(item.dataset.pxopen); return window.LXTools.redraw(); }
    if (!b) return;
    const a = b.dataset.pxa;
    if (a === "lights" || a === "strip") return void add(a);
    if (a === "viz") { window.sendToVisualizer?.(); return void window.LXVisualizer?.command("tape", map.number); }
    if (a === "image") { const i = document.createElement("input"); i.type = "file"; i.accept = "image/*"; i.onchange = () => i.files[0] && picture(map, i.files[0]); i.click(); }
    if (a === "video") { if (!window.LXMedia) return void say("Videos need the Light Spark app", "warn"); const file = await window.LXMedia.choose(); if (file) { map.content.video = file; window.LXTools.redraw(); } }
    if (a === "delete" && await window.LXAsk?.(`Delete “${map.name}”?`, [], { ok: "Delete", safe: true })) { stop(map.number, 0, true); maps().splice(maps().indexOf(map), 1); window.LXTools.redraw(); }
  });
  for (const type of ["input", "change"]) document.addEventListener(type, e => {
    const key = e.target.dataset?.px, map = key && byNumber(open);
    if (!map) return;
    const live = ["level", "speed", "colour"].includes(key);
    if (type === "input" && !live) return;
    setValue(map, key, e.target);
    if (map.kind === "strip" && !live) window.sendToVisualizer?.();
    if (type === "change" && !live) setTimeout(() => window.LXTools?.redraw(), 0);
  });
  // The picture on the page moves even while the map is off.
  const since = performance.now();
  setInterval(() => {
    const view = document.getElementById("pxView"), map = byNumber(open);
    if (!view || !map || !view.offsetParent) return;
    const data = frames.get(map.number)?.data || frame(map, (performance.now() - since) / 1000 * (Number(map.speed) || 1));
    if (view.width !== map.w || view.height !== map.h || data.length !== map.w * map.h * 3) return;
    const ctx = view.getContext("2d"), img = ctx.createImageData(map.w, map.h);
    for (let i = 0; i < map.w * map.h; i++) { for (let k = 0; k < 3; k++) img.data[i * 4 + k] = data[i * 3 + k] * 255; img.data[i * 4 + 3] = 255; }
    ctx.putImageData(img, 0, 0);
  }, 50);
  window.addEventListener("lx-show-file", () => { running.clear(); frames = new Map(); open = null; });
  window.LXTools?.add("pixels", "Pixels", html);

  window.LXPixels = Object.freeze({ layer, paint, channels, tapes, go, stop, frame, add, places, running: () => [...running.keys()] });
})();
