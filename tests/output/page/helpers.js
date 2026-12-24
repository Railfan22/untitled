// Shared by every file in this folder; they run inside the real console page
// (see electron-main.cjs). A test sets up lights, uses the same buttons,
// faders and commands you do, and checks the DMX levels that come out.
window.T = (() => {
  const suites = [];
  const lib = window.FixtureLibrary;
  const wait = ms => new Promise(done => setTimeout(done, ms));

  const PAR = "Showtec Compact Par 18 Q4 (6ch)";
  const FX = {
    PAR,
    PAR_NO_DIMMER: "Showtec Compact Par 18 Q4 (4ch RGBW)",
    FRESNEL: "Showtec Performer 1500 Fresnel Q6 (20ch TR16)",
    TUNGSTEN: "Showtec Performer 1500 Fresnel Tungsten (8ch STD.P)",
    UV_WASH: "Showtec Wipe 150 (10ch)",
    CMY: "Robe ColorWash 1200E AT (17ch Mode 1)",
    WHEEL: "Showtec Phantom 50 Spot (8ch)",
    PROFILE: "Showtec Performer Profile 700 Q6 (TOUR 13ch)"
  };

  function same(actual, expected, what = "levels") {
    const a = JSON.stringify(actual), e = JSON.stringify(expected);
    if (a !== e) throw new Error(`${what}: expected ${e}, got ${a}`);
  }
  function ok(value, what) { if (!value) throw new Error(what); }
  function near(actual, expected, by, what) {
    if (!(Math.abs(actual - expected) <= by)) throw new Error(`${what}: expected about ${expected}, got ${actual}`);
  }

  // An empty console with these lights, numbered from 1, all dark.
  function patch(...lights) {
    window.LXBlindEdit?.close(true);
    window.finishFade?.();
    window.stopEffect?.(true);
    window.stopChase?.(false);
    window.stopCueTimers?.();
    window.LXMoveInBlack?.stop();
    if (window.LXSelect?.flashing()) parseCommand("flash off");
    if (window.LXSelect?.staging()) parseCommand("staging off");
    if (window.LXPace?.timesOff()) parseCommand("times on");
    if (window.LXPace?.learning()) parseCommand("learn alerts off");
    if (window.LXPatchTools?.checking()) parseCommand("check off");
    window.LXPace?.freeze(false, true); window.LXPace?.setRate(100, true);
    State.cues = []; State.currentCue = -1; State.nextCue = null;
    State.chases = []; State.groups = []; State.palettes = []; State.targets = []; State.savedEffects = {};
    State.faders = null;
    window.LXMacros?.stopAll(true); window.LXCueLists?.lists().slice().forEach(l => window.LXCueLists.removeList(l));
    State.cueLists = []; State.macros = []; State.snapshots = []; State.sheets = []; State.parked = []; State.captured = new Set(); State.paletteRefs = null; State.emergency = false;
    State.blackout = false;
    State.current = { intensity: 100, hue: 0, sat: 0, light: 100, strobe: 0, master: 100, pan: 128, tilt: 128 };
    State.fixtures = lights.map((light, i) => {
      const { name, uni = 1, addr = 1 + i * 30 } = typeof light === "string" ? { name: light } : light;
      ok(lib[name]?.map, `“${name}” isn't in the fixture library`);
      return { id: `test-${i + 1}`, fixtureNumber: i + 1, name, uni, addr };
    });
    State.fixtureStates = new Map(State.fixtures.map(f => [f.id, { intensity: 0, hue: 0, sat: 0, light: 100, pan: 128, tilt: 128 }]));
    State.selected = new Set();
    window.LXFaders?.refresh();
    window.renderFixtures?.();
    window.renderCues?.();
    window.buildControls?.();
    updateDMX();
  }
  const pars = count => patch(...Array(count).fill(PAR));

  // Levels set by a command fade in, and the deck redraws just after a new
  // selection: wait until nothing has changed for a moment.
  async function settle() {
    let last = "", still = 0;
    for (let i = 0; i < 200 && still < 4; i++) {
      await wait(25);
      const now = State.dmx.join();
      still = now === last && State.fading == null ? still + 1 : 0;
      last = now;
    }
  }
  const command = async text => { window.parseCommand(text); await settle(); };
  // Wait for something to become true.
  async function until(check, what, ms = 4000) {
    const end = performance.now() + ms;
    while (!check()) { if (performance.now() > end) throw new Error(`waited ${ms / 1000} s: ${what}`); await wait(10); }
  }

  const light = number => State.fixtures[number - 1];
  const state = number => State.fixtureStates.get(light(number).id);
  // The levels a light gets, e.g. dmx(1, "r", "g", "b") -> [255, 0, 0].
  const dmx = (number, ...channels) => {
    const base = window.getFixtureBaseAddress(light(number));
    return channels.map(c => State.dmx[base + window.getFixtureDefinition(light(number)).map[c]]);
  };
  // Every light's level, in percent.
  const levels = () => State.fixtures.map((f, i) => Math.round(dmx(i + 1, "dimmer")[0] / 2.55));
  const rgb = number => dmx(number, "r", "g", "b");
  const look = (number, values) => { Object.assign(state(number), values); updateDMX(); };
  // The deck redraws a moment after a selection: wait for the control.
  const find = async selector => {
    await until(() => document.querySelector(selector), `no control ${selector}`);
    return document.querySelector(selector);
  };
  const set = async (selector, value) => {
    const input = await find(selector);
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  };
  const click = id => { const b = document.getElementById(id); ok(b, `no button ${id}`); b.click(); };

  // Clicks a colour wheel: angle in degrees clockwise from the right, and how
  // far out from the centre (0 to 100).
  function clickWheel(canvas, angle, out) {
    document.querySelector("button[data-tab=colour]").click();
    const box = canvas.getBoundingClientRect();
    ok(box.width > 0, "the colour wheel isn't showing");
    const a = angle * Math.PI / 180, r = box.width / 2 * out / 100;
    const at = { bubbles: true, button: 0, pointerId: 1, clientX: box.left + box.width / 2 + Math.cos(a) * r, clientY: box.top + box.height / 2 + Math.sin(a) * r };
    canvas.dispatchEvent(new PointerEvent("pointerdown", at));
    canvas.dispatchEvent(new PointerEvent("pointerup", at));
    return at;
  }
  const wheel = (angle, out) => clickWheel(document.getElementById("colourWheel"), angle, out);

  // A cue list from levels: cues([100, 0], [50, 20]) records cue 1 with light
  // 1 at 100% and light 2 off, and so on. No fade. Nothing is live after.
  function cues(...looks) {
    looks.forEach((values, i) => {
      values.forEach((v, n) => look(n + 1, typeof v === "object" ? v : { intensity: v }));
      recordCue(i + 1, `Cue ${i + 1}`, 0, 0, false);
    });
    State.currentCue = -1;
    State.fixtures.forEach((_, n) => look(n + 1, { intensity: 0 }));
  }

  // Runs fn with preferences changed, then puts them back.
  async function prefs(values, fn) {
    const before = Object.fromEntries(Object.keys(values).map(k => [k, window.LXPrefs.get(k)]));
    for (const [k, v] of Object.entries(values)) window.LXPrefs.set(k, v);
    try { return await fn(); } finally { for (const [k, v] of Object.entries(before)) window.LXPrefs.set(k, v); }
  }

  const suite = (name, define) => suites.push({ name, define });
  // only: just the areas with this in their name.
  async function run(only = "") {
    const results = [];
    // Parts of the console start a moment after the page has loaded.
    await wait(2000);
    const startErrors = window.testErrors.splice(0);
    results.push({ suite: "Start-up", name: "every script loads without an error", error: startErrors.length ? startErrors.join("; ") : undefined });
    // No move in black unless a test is about it: it would change dark lights.
    window.LXPrefs.set("mib", false);
    for (const { name, define } of suites) {
      if (!name.toLowerCase().includes(only.toLowerCase())) continue;
      const tests = [];
      define((title, fn) => tests.push({ title, fn }));
      for (const { title, fn } of tests) {
        const result = { suite: name, name: title };
        try {
          await Promise.race([Promise.resolve().then(fn), wait(20000).then(() => { throw new Error("took more than 20 s"); })]);
          const errors = window.testErrors.splice(0);
          if (errors.length) throw new Error(`script error: ${errors.join("; ")}`);
        } catch (error) { result.error = error?.message || String(error); }
        results.push(result);
      }
    }
    if (results.length === 1) results.push({ suite: "Areas", name: `“${only}”`, error: `there's no area called that; there's ${suites.map(x => x.name).join(", ")}` });
    return results;
  }

  return { ...FX, lib, wait, same, ok, near, patch, pars, settle, command, until, light, state, dmx, levels, rgb, look, find, set, click, clickWheel, wheel, cues, prefs, suite, run };
})();
