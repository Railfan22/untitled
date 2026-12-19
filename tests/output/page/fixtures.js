T.suite("Every fixture in the library", test => {
  const { PAR, PAR_NO_DIMMER, FRESNEL, TUNGSTEN, UV_WASH, CMY, WHEEL, PROFILE, lib, wait, same, ok, near, patch, pars, settle, command, until, light, state, dmx, levels, rgb, look, set, click, clickWheel, wheel, cues, prefs } = T;

  const all = fn => {
    const wrong = [];
    for (const [name, def] of Object.entries(lib)) {
      if (!def?.map || def.transport === "tapo") continue;
      try { const r = fn(name, def, def.map); if (r) wrong.push(`${name}: ${r}`); } catch (e) { wrong.push(`${name}: ${e.message}`); }
    }
    ok(!wrong.length, `${wrong.length} wrong — ${wrong.slice(0, 8).join(" | ")}`);
  };
  const numbers = map => Object.entries(map).filter(([, v]) => typeof v === "number");
  const has = (map, ...keys) => keys.every(k => typeof map[k] === "number");

  test("channels are whole numbers inside the light's channel count", () => all((name, def, map) => {
    const count = Number(def.channels);
    if (!(count > 0)) return `no channel count (${def.channels})`;
    const bad = numbers(map).filter(([, v]) => !Number.isInteger(v) || v < 0 || v >= count);
    return bad.length && `${bad.map(([k, v]) => `${k} on ${v + 1}`).join(", ")} of ${count}`;
  }));

  // Two names for one channel are fine when they mean the same thing.
  const SAME = [["dimmer", "intensity"], ["shutter", "strobe"]];
  test("no two controls share a channel", () => all((name, def, map) => {
    const at = {};
    for (const [k, v] of numbers(map)) (at[v] ||= []).push(k);
    const bad = Object.values(at).filter(keys => keys.length > 1 && !SAME.some(pair => keys.every(k => pair.includes(k))));
    return bad.length && bad.map(keys => keys.join(" = ")).join(", ");
  }));

  test("writes only to its own addresses", () => all((name, def, map) => {
    patch({ name, uni: 2, addr: 101 });
    look(1, Object.fromEntries([...numbers(map).map(([k]) => [k, 255]), ["intensity", 100], ["light", 100]]));
    const first = 512 + 100, last = first + Number(def.channels) - 1;
    const outside = [...State.dmx].findIndex((v, i) => v && (i < first || i > last));
    return outside >= 0 && `wrote to address ${outside + 1 - 512}`;
  }));

  test("at full and white, it lights up", () => all((name, def, map) => {
    patch(name);
    look(1, { intensity: 100, hue: 0, sat: 0, light: 100 });
    if (has(map, "dimmer") && dmx(1, "dimmer")[0] !== 255) return `dimmer at ${dmx(1, "dimmer")[0]}`;
    if (has(map, "r", "g", "b") && rgb(1).join() !== "255,255,255") return `RGB ${rgb(1)}`;
  }));

  test("at 0% it's dark", () => all((name, def, map) => {
    patch(name);
    look(1, { intensity: 0, hue: 0, sat: 100, light: 50 });
    if (has(map, "dimmer")) return dmx(1, "dimmer")[0] && `dimmer at ${dmx(1, "dimmer")[0]}`;
    if (has(map, "r", "g", "b")) return rgb(1).some(Boolean) && `RGB ${rgb(1)}`;
  }));

  test("blackout puts out every lamp and LED", () => all((name, def, map) => {
    patch(name);
    look(1, { intensity: 100, hue: 0, sat: 0, light: 100, w: 255, amber: 255, lime: 255, uv: 255, warmWhite: 255, naturalWhite: 255, coolWhite: 255 });
    window.setBlackout(true);
    const lit = ["dimmer", "r", "g", "b", "w", "amber", "lime", "uv", "warmWhite", "naturalWhite", "coolWhite"].filter(k => has(map, k) && dmx(1, k)[0]);
    window.setBlackout(false);
    return lit.length && `${lit.join(", ")} still on`;
  }));

  test("blackout keeps moving lights where they're pointing", () => all((name, def, map) => {
    if (!has(map, "pan", "tilt")) return;
    patch(name); look(1, { pan: 200, tilt: 60 });
    window.setBlackout(true); const at = dmx(1, "pan", "tilt"); window.setBlackout(false);
    return at.join() !== "200,60" && `went to ${at}`;
  }));

  test("pan, tilt, zoom, gobo, effects… each reach their own channel", () => {
    const KEYS = ["pan", "panf", "tilt", "tiltf", "zoom", "focus", "iris", "frost", "gobo", "gobo2", "gobor", "gobo2r", "prism", "prismr", "amber", "lime", "uv", "cyan", "magenta", "yellow", "cto", "colmacro", "macro", "effect", "preset", "speed", "rot", "mode", "shake", "fog", "haze", "fana", "fluid"];
    all((name, def, map) => {
      for (const key of KEYS.filter(k => has(map, k))) {
        patch(name); look(1, { [key]: 77 });
        // The Cyberlight's CMY flags run the other way round.
        const expected = /Cyberlight/.test(name) && ["cyan", "magenta", "yellow"].includes(key) ? 255 - 77 : 77;
        if (dmx(1, key)[0] !== expected) return `${key} sent ${dmx(1, key)[0]}, not 77`;
      }
    });
  });

  test("picking red on the colour wheel makes it red", () => all((name, def, map) => {
    const isRGB = has(map, "r", "g", "b"), isCMY = !isRGB && has(map, "cyan", "magenta", "yellow"), isWheel = !isRGB && !isCMY && has(map, "colour") && def.colourWheel?.some(s => s.rgb?.join() === "1,0,0");
    if (!isRGB && !isWheel) return;
    patch(name); look(1, { intensity: 100, w: 255, amber: 255, lime: 255 });
    State.selected = new Set([light(1).id]);
    window.buildControls?.();
    const canvas = document.getElementById("colourWheel");
    document.querySelector("button[data-tab=colour]").click();
    document.getElementById("colourGroup").style.setProperty("display", "block", "important");
    try { clickWheel(canvas, 0, 100); } finally { document.getElementById("colourGroup").style.removeProperty("display"); }
    if (isRGB) return rgb(1).join() !== "255,0,0" ? `RGB ${rgb(1)}` : ["w", "amber", "lime"].some(k => has(map, k) && dmx(1, k)[0]) && "white, amber or lime still on";
    const value = dmx(1, "colour")[0], slot = def.colourWheel.find(s => s.dmx === value) || def.colourWheel.find(s => value >= s.min && value <= s.max);
    return slot?.rgb?.join() !== "1,0,0" && `went to ${slot?.rgb}`;
  }));

  test("strobe 0 leaves the shutter open, where 0 would close it", () => all((name, def, map) => {
    if (!(has(map, "shutter", "strobe") && map.shutter === map.strobe) && !Number.isFinite(Number(def.strobeOpen))) return;
    patch(name); look(1, { intensity: 100, strobe: 0 });
    return dmx(1, "strobe")[0] === 0 && Number(def.strobeOpen) !== 0 && "shutter closed";
  }));

});
