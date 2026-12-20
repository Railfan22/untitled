T.suite("Demo show and first steps", test => {
  const { PAR, wait, same, ok, patch, until, levels, light } = T;
  const shows = window.LXShowCommands, card = () => document.querySelector(".lx-coach"), title = () => (card() && !card().hidden ? card().querySelector("h3").textContent : null);
  const press = label => { const b = [...card().querySelectorAll(".row button")].find(x => x.textContent.includes(label)); ok(b, `no “${label}” button on “${title()}”`); b.click(); };
  // Popups would be real windows: the 3D view is only asked for here.
  async function practice(run) {
    const open = window.open, mode = window.getConsoleMode(); let asked = 0;
    window.open = () => { asked++; return null; };
    try { patch(); shows.restore({ format: "lx-console-show", version: 8, fixtures: [], cues: [] }); await run(() => asked); }
    finally {
      window.LXFirstSteps.stop(); window.LXCoach.hide();
      shows.restore({ format: "lx-console-show", version: 8, fixtures: [], cues: [] });
      window.open = open; window.setConsoleMode(mode);
      document.querySelector('.nav-link[data-page="live"]').click();
    }
  }

  test("the demo's lights are all in the library, each with its own addresses", () => {
    const show = window.LXDemo.build(), used = new Set();
    same([show.fixtures.length, show.cues.length], [20, 8]);
    for (const f of show.fixtures) {
      const def = window.FixtureLibrary[f.name]; ok(def, `${f.name} isn't in the library`);
      for (let c = 0; c < def.channels; c++) { const at = f.addr + c; ok(at <= 512 && !used.has(at), `light ${f.fixtureNumber} shares address ${at}`); used.add(at); }
      ok(show.visualizer.positions[f.id], `light ${f.fixtureNumber} isn't hung anywhere`);
    }
    ok(!show.cues.some(c => c.effects.some(e => /strobe|flash/i.test(e.type))), "no flashing lights in the demo");
  });

  test("the demo opens in BLIND, untouched and ready for GO", () => practice(async asked => {
    const mode = localStorage.getItem("consoleMode"); window.setConsoleMode("LIVE");
    const live = window.getConsoleMode() === "LIVE", chosen = localStorage.getItem("consoleMode");
    ok(await window.LXDemo.open(), "didn't open");
    same([window.getConsoleMode(), localStorage.getItem("consoleMode") === chosen], ["BLIND", true], live ? "from LIVE" : "from BLIND");
    same([State.fixtures.length, State.cues.length, State.currentCue, shows.current(), shows.isDirty()], [20, 8, 0, null, false]);
    ok(State.palettes.length && State.groups.length && Object.keys(State.savedEffects).length, "palettes, groups and effects are ready");
    ok(asked() > 0, "the 3D view is opened"); same(title(), "The demo show");
    if (mode == null) localStorage.removeItem("consoleMode"); else localStorage.setItem("consoleMode", mode);
  }));

  test("every demo cue plays, with its effects, and the last is dark", () => practice(async () => {
    await window.LXDemo.open();
    for (let i = 0; i < 8; i++) {
      goToCue(i, 0); await wait(60);
      same([State.currentCue, State.effects.length], [i, State.cues[i].effects.length], `cue ${i + 1}`);
      ok(i === 7 ? !levels().some(Boolean) : levels().some(Boolean), `cue ${i + 1} ${i === 7 ? "is dark" : "is lit"}`);
    }
    ok(window.LXDemo.throwaway(), "playing it is not a change worth autosaving");
  }));

  test("“Play it for me” runs the cues, and GO takes over", () => practice(async () => {
    await window.LXDemo.open(); press("Play it for me"); same(title(), "The demo show"); ok(/Playing/.test(card().textContent), "says it's playing");
    goToCue(3, 0); await until(() => /Press/.test(card().textContent) && !/Playing/.test(card().textContent));
    same(State.currentCue, 3, "stays where you put it");
  }));

  test("the demo asks before replacing unsaved work, and Cancel keeps it", () => practice(async () => {
    patch({ name: PAR, uni: 1, addr: 1 }); recordCue(1, "Mine", 0, 0, false); ok(shows.isDirty(), "has changes");
    const ask = window.LXAsk, asked = [];
    window.LXAsk = (...a) => { asked.push(a[0]); return Promise.resolve(null); };
    try { same([await window.LXDemo.open(), await window.LXFirstSteps.start()], [false, false]); } finally { window.LXAsk = ask; }
    same([asked.length, State.fixtures.length, State.cues[0].name], [2, 1, "Mine"]);
  }));

  test("the demo's stage doesn't replace the one you built", () => practice(async () => {
    const key = "lighting-visualizer-layout", before = localStorage.getItem(key);
    await window.LXDemo.open(); await wait(300); window.LXVisualizer.curtain?.(1, 0); await wait(300);
    same(localStorage.getItem(key), before);
    ok(window.LXDemo.practising(), "a practice show");
    shows.restore({ format: "lx-console-show", version: 8, fixtures: [], cues: [] }); same(window.LXDemo.practising(), false, "over when another show opens");
  }));

  test("the guide follows what you do, from patching to GO", () => practice(async () => {
    await window.LXFirstSteps.start(); same(title(), "Patch some lights");
    press("Do it for me"); await until(() => title() === "See them in 3D"); same([State.fixtures.length, levels()], [4, [0, 0, 0, 0]]);
    press("Skip"); same(title(), "Bring them up");
    await T.command("1 @ full"); await until(() => title() === "Pick a colour"); same(levels()[0], 100);
    window.applyColour({ hue: 120, sat: 100 }); await until(() => title() === "Save it as a cue");
    recordCue(1, "One", 0, 0, false); await until(() => title() === "Make a second cue");
    press("Do it for me"); await until(() => title() === "Run your show"); same(State.cues.length, 2);
    press("Do it for me"); await until(() => title() === "That's a show");
    same([State.currentCue, window.LXFirstSteps.running()], [1, false]);
  }));

  test("the first step's card doesn't cover the Patch button", () => practice(async () => {
    await window.LXFirstSteps.start(); await wait(400);
    const a = card().getBoundingClientRect(), b = document.getElementById("btnPatch").getBoundingClientRect();
    ok(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom, "covered");
  }));

  test("closing the guide or opening a show ends it", () => practice(async () => {
    await window.LXFirstSteps.start(); card().querySelector(".close").click(); same([title(), window.LXFirstSteps.running()], [null, false]);
    await window.LXFirstSteps.start(); shows.restore({ format: "lx-console-show", version: 8, fixtures: [], cues: [] }); same([title(), window.LXFirstSteps.running()], [null, false]);
  }));
});
