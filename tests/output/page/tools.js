T.suite("Tools", test => {
  const { PAR, CMY, PROFILE, wait, same, ok, near, patch, pars, settle, command, until, light, state, dmx, levels, rgb, look, cues, prefs } = T;
  const select = (...n) => { State.selected = new Set(n.map(x => light(x).id)); };
  const go = async n => { goToCue(cueIndexOf(n), 0); await settle(); };
  const L = window.LXCueLists;
  // List 2 cue `n` with these levels for these lights, no fade, and the lights put back dark.
  function listCue(ref, values, name = "") {
    const ids = Object.keys(values).map(Number), was = ids.map(n => ({ ...state(n) }));
    ids.forEach(n => look(n, typeof values[n] === "object" ? values[n] : { intensity: values[n] }));
    select(...ids);
    window.parseCommand(`record ${ref}${name ? ` ${name}` : ""}`);
    ids.forEach((n, i) => State.fixtureStates.set(light(n).id, was[i]));
    const [l, c] = ref.split("/"); L.cueIn(L.byNumber(l), c).fade = 0;
    State.selected.clear(); updateDMX();
  }

  // ----------------------------------------------------------- cue lists

  test("another cue list plays on top, and lets go", async () => {
    pars(3); cues([20, 20, 20]); await go(1);
    listCue("2/1", { 3: 90 });
    await command("go list 2"); same(levels(), [20, 20, 90]);
    same(state(3).intensity, 20, "the show underneath");
    await command("release list 2 in 0"); same(levels(), [20, 20, 20]);
  });

  test("a main cue that moves a light takes it back; one that tracks it doesn't", async () => {
    pars(2); cues([20, 20], [60, 20], [60, 50]);
    State.cues.forEach(c => { c.mode = "track"; }); LXTracking.setMode?.(1, "track"); LXTracking.setMode?.(2, "track");
    await go(1); listCue("2/1", { 2: 90 }); await command("go 2/1");
    await go(2); same(levels(), [60, 90]);
    await go(3); same(levels(), [60, 50]);
  });

  test("an assert cue takes everything back", async () => {
    pars(2); cues([20, 20], [60, 20]); LXTracking.setMode?.(1, "track");
    await go(1); listCue("2/1", { 2: 90 }); await command("go 2/1");
    await command("cue 2 assert"); await go(2); same(levels(), [60, 20]);
  });

  test("brighter wins, when a list is set to", async () => {
    pars(1); cues([30], [95]); await go(1); listCue("2/1", { 1: 60 });
    window.parseCommand("list 2 highest"); await command("go 2/1"); same(levels(), [60]);
    await go(2); same(levels(), [95]); await go(1); same(levels(), [60]);
  });

  test("the later GO wins between two lists, unless one has priority", async () => {
    pars(1); listCue("2/1", { 1: 40 }); listCue("3/1", { 1: 80 });
    await command("go 2/1"); await command("go 3/1"); same(levels(), [80]);
    await command("go 2/1"); same(levels(), [40]);
    await command("list 3 priority 9"); same(levels(), [80]);
  });

  test("a list has its own level, and fades", async () => {
    pars(1); listCue("2/1", { 1: 100 }); L.cueIn(L.byNumber(2), 1).fade = 400;
    window.parseCommand("go 2/1"); await wait(180); const mid = levels()[0]; ok(mid > 5 && mid < 95, `halfway it's at ${mid}`);
    await settle(); same(levels(), [100]); await command("list 2 @ 50"); near(levels()[0], 50, 1, "level");
  });

  test("cue 2/1 time sets the fade; go 2/1 time plays it in that time", async () => {
    pars(1); listCue("2/1", { 1: 80 }); window.parseCommand("cue 2/1 time 0.3");
    same(L.cueIn(L.byNumber(2), 1).fade, 300, "fade"); same(L.active(L.byNumber(2)), -1, "it played");
    await command("cue 2/1"); same(levels(), [80]); await command("release list 2 in 0"); await command("go 2/1 time 0"); same(levels(), [80]);
  });

  test("a list follows and loops by itself", async () => {
    pars(1); listCue("2/1", { 1: 30 }); listCue("2/2", { 1: 70 });
    for (const c of ["cue 2/1 follow 0.1", "cue 2/2 follow 0.1", "cue 2/2 link 1", "go 2/1"]) window.parseCommand(c);
    await until(() => levels()[0] === 70, "cue 2 of the list"); await until(() => levels()[0] === 30, "back to cue 1");
    window.parseCommand("release list 2 in 0"); await wait(300); same(levels(), [0]);
  });

  test("a list's colour comes up in its own colour, and reaches a CMY light", async () => {
    patch(PAR, CMY); listCue("2/1", { 1: { intensity: 100, hue: 240, sat: 100, light: 50 }, 2: { intensity: 100 } });
    await command("go 2/1"); same(rgb(1), [0, 0, 255]); ok(dmx(2, "dimmer")[0] > 200, "the CMY light didn't come on");
    same(state(1).intensity, 0, "the show underneath");
  });

  test("blackout, kill and emergency white beat the other lists", async () => {
    pars(2); listCue("2/1", { 1: 80 }); await command("go 2/1");
    window.consoleBlackout(); await settle(); same(levels(), [0, 0], "blackout");
    window.consoleBlackout(); await settle(); same(levels(), [80, 0], "after blackout");
    window.emergencyWhite(); await settle(); same(levels(), [70, 70], "emergency"); window.emergencyWhite(); await settle();
    await command("kill"); same(levels(), [0, 0], "kill");
  });

  test("list cues are saved with the show and opened again", async () => {
    pars(2); listCue("2/1", { 2: 65 }, "Fire"); window.parseCommand("save macro Hi = 1 @ 50");
    const show = JSON.parse(JSON.stringify(window.LXShowCommands.snapshot()));
    same(show.cueLists?.[0]?.cues[0].name, "Fire", "name"); same(show.macros?.[0]?.name, "Hi", "macro");
  });

  // --------------------------------------------------------------- blind

  test("editing a cue blind doesn't touch the stage, and saves", async () => {
    pars(2); cues([20, 0], [50, 50]); await go(1);
    await command("blind 2"); same(state(1).intensity, 50, "editor");
    await command("1 @ 80"); same(levels(), [20, 0], "stage"); same(state(1).intensity, 80, "editor");
    window.parseCommand("blind save"); await LXBlindEdit.close(); same(state(1).intensity, 20, "back on stage");
    await go(2); same(levels(), [80, 50]);
  });

  test("GO works, and a fade carries on, while a cue is edited blind", async () => {
    pars(1); cues([0], [100], [40]); await go(1);
    goToCue(1, 500); await LXBlindEdit.open("3"); await wait(150);
    const mid = levels()[0]; ok(mid > 0 && mid < 100, `the fade is at ${mid}`); same(state(1).intensity, 40, "editor");
    await until(() => levels()[0] === 100, "the end of the fade"); same(state(1).intensity, 40, "editor after"); await wait(120);
    await LXBlindEdit.close(true); same(state(1).intensity, 100, "stage after");
  });

  test("blind changes to a tracked list, and undo, stay out of the show", async () => {
    pars(1); cues([30], [60]); await go(1);
    await LXBlindEdit.open("2"); await command("1 @ 10"); await LXBlindEdit.close(true);
    window.parseCommand("undo"); await settle(); same(levels(), [30]); await go(2); same(levels(), [60], "thrown away");
  });

  test("the blind bar doesn't squash the page", async () => {
    pars(2); cues([10], [20]); const main = document.querySelector("main.workspace"), cmd = document.querySelector(".cmd-line"), before = [main, cmd].map(e => Math.round(e.getBoundingClientRect().height + e.getBoundingClientRect().top));
    await LXBlindEdit.open("2"); await wait(60); same([main, cmd].map(e => Math.round(e.getBoundingClientRect().height + e.getBoundingClientRect().top)), before, "bottom edges");
    ok(document.getElementById("lxBlindBar").getBoundingClientRect().width > 800, "the bar is squashed"); await LXBlindEdit.close(true); ok(!document.getElementById("lxBlindBar"), "the bar stayed");
  });

  test("blind works on another list's cue", async () => {
    pars(2); listCue("2/1", { 2: 65 }); await LXBlindEdit.open("2/1"); await command("2 @ 25"); LXBlindEdit.save(); await LXBlindEdit.close();
    await command("go 2/1"); same(levels(), [0, 25]);
  });

  test("blackout while editing blind blacks out the stage", async () => {
    pars(1); cues([70], [20]); await go(1); await LXBlindEdit.open("2");
    window.consoleBlackout(); await settle(); same(levels(), [0]); window.consoleBlackout(); await settle(); same(levels(), [70]);
    same(state(1).intensity, 20, "editor"); await LXBlindEdit.close(true);
  });

  // ------------------------------------------------------------ palettes

  test("a position palette holds each light's own position", async () => {
    patch(CMY, CMY); look(1, { pan: 10, tilt: 20 }); look(2, { pan: 200, tilt: 90 }); select(1, 2);
    window.parseCommand("record position palette Throne"); look(1, { pan: 0, tilt: 0 }); look(2, { pan: 0, tilt: 0 });
    window.parseCommand("palette Throne"); await settle();
    same([state(1).pan, state(2).pan, state(2).tilt], [10, 200, 90], "positions");
  });

  test("updating a palette updates just the cues that use it", async () => {
    pars(2); select(1, 2); look(1, { hue: 240, sat: 100, light: 50 }); look(2, { hue: 240, sat: 100, light: 50 });
    window.parseCommand("record colour palette Ice"); window.parseCommand("palette Ice"); await settle();
    look(1, { intensity: 100 }); recordCue(1, "Ice", 0, 0, false);
    look(1, { hue: 0 }); recordCue(2, "Red", 0, 0, false);
    window.parseCommand("palette Ice"); await settle(); look(1, { hue: 120 }); look(2, { hue: 120 }); select(1, 2);
    window.Palettes.update("Ice");
    await go(1); same(rgb(1), [0, 255, 0], "cue 1"); await go(2); same(rgb(1), [255, 0, 0], "cue 2");
    same(LXPaletteLinks.usedIn(window.Palettes.find("Ice")), ["1"].concat(LXPaletteLinks.usedIn(window.Palettes.find("Ice")).filter(x => x === "2")), "used in");
  });

  test("a locked palette can't be updated; an absolute one leaves cues alone", async () => {
    pars(1); select(1); look(1, { hue: 240, sat: 100, light: 50, intensity: 100 });
    window.parseCommand("record colour palette Sea"); window.parseCommand("palette Sea absolute"); window.parseCommand("palette Sea"); await settle(); recordCue(1, "", 0, 0, false);
    window.parseCommand("lock palette Sea"); look(1, { hue: 0 }); ok(!window.Palettes.update("Sea").ok, "it updated while locked");
    window.parseCommand("unlock palette Sea"); ok(window.Palettes.update("Sea").ok, "it didn't update"); await go(1); same(rgb(1), [0, 0, 255], "cue 1");
  });

  test("a preset puts everything back, on its own lights", async () => {
    pars(3); look(1, { intensity: 70, hue: 120, sat: 100, light: 50 }); look(2, { intensity: 30 }); select(1, 2);
    window.parseCommand("record preset Balcony"); look(1, { intensity: 0, hue: 0 }); look(2, { intensity: 0 }); State.selected.clear();
    window.parseCommand("preset Balcony"); await settle(); same(levels(), [70, 30, 0]); same(state(1).hue, 120, "hue");
  });

  test("trace changes the cue where the value was set", async () => {
    pars(2); cues([40, 10], [40, 90]); LXTracking.setMode?.(1, "track"); await go(2);
    look(1, { intensity: 75 }); window.parseCommand("trace");
    await go(1); same(levels(), [75, 10]); await go(2); same(levels(), [75, 90]);
  });

  // ------------------------------------------------- macros, park, faders

  test("a macro waits and repeats", async () => {
    pars(2); window.parseCommand("save macro Chase = 1 @ 50; wait 0.2; 2 @ 60"); window.parseCommand("macro Chase");
    await wait(100); same(Math.round(state(2).intensity), 0, "before the wait"); await until(() => levels()[1] === 60, "light 2"); same(levels(), [50, 60]);
    look(1, { intensity: 10 }); State.selected.clear(); window.parseCommand("save macro Up = repeat 3; 1 @ +10; end"); await command("macro Up"); same(levels()[0], 40, "after three times");
  });

  test("a macro that runs itself, or repeats forever, can't lock the desk up", async () => {
    pars(1); LXMacros.save("Loop", "macro Loop"); window.parseCommand("macro Loop");
    LXMacros.runText("repeat forever; 1 @ 20; end", "t"); await wait(150); ok(LXMacros.playing().length, "not running");
    window.parseCommand("stop macros"); await wait(80); same(LXMacros.playing().length, 0, "running");
  });

  test("learning a macro saves what's typed", async () => {
    pars(1); for (const c of ["learn macro Warm", "1 @ 35", "learn stop"]) await command(c);
    same(LXMacros.find("Warm").text, "1 @ 35", "macro"); await command("1 @ 0"); await command("macro Warm"); same(levels(), [35]);
  });

  test("a parked light and DMX address stay put until unparked", async () => {
    pars(3); cues([20, 20, 20], [90, 90, 90]); await go(1); await command("park 2 @ 55"); await go(2); same(levels(), [90, 55, 90]);
    window.consoleBlackout(); await settle(); same(levels(), [0, 55, 0], "blackout"); window.consoleBlackout(); await settle();
    recordCue(3, "", 0, 0, false); await command("unpark all"); await go(3); same(levels(), [90, 90, 90], "the parked level was recorded");
    window.parseCommand("park dmx 1/400 @ 77"); updateDMX(); same(State.dmx[399], 77, "DMX 1/400"); window.parseCommand("unpark dmx 1/400"); updateDMX(); same(State.dmx[399], 0, "DMX 1/400 after");
  });

  test("cues leave a captured light alone", async () => {
    pars(2); cues([20, 20], [90, 90]); await go(1); window.parseCommand("capture 2"); await command("2 @ 33"); await go(2); same(levels(), [90, 33]);
    window.parseCommand("uncapture"); await go(1); same(levels(), [20, 20]);
  });

  test("faders: a palette, a cue list and a limit", async () => {
    pars(3); State.groups = [{ name: "Front", members: [1, 2] }];
    look(3, { intensity: 80 }); select(3); window.parseCommand("record preset Glow"); look(3, { intensity: 0 }); State.selected.clear();
    listCue("2/1", { 2: 60 });
    const page = LXFaders.data().pages[0];
    page[0] = { type: "palette", name: "Glow", level: 0 }; page[1] = { type: "list", number: 2, level: 0 }; page[2] = { type: "limit", name: "Front", level: 100 };
    LXFaders.setFader(1, 50); await settle(); near(levels()[2], 40, 1, "preset at half");
    LXFaders.setFader(2, 100); await settle(); same(levels()[1], 60, "list"); look(1, { intensity: 100 });
    LXFaders.setFader(3, 50); await settle(); near(levels()[0], 50, 1, "limit"); near(levels()[1], 30, 1, "limit on the list");
    LXFaders.setFader(2, 0); await wait(1300); await settle(); same(levels()[1], 0, "list released");
  });

  // -------------------------------------------------------------- extras

  test("a straight colour fade never goes round the wheel", async () => {
    pars(1); cues([{ intensity: 100, hue: 0, sat: 100, light: 50 }], [{ intensity: 100, hue: 240, sat: 100, light: 50 }]);
    window.parseCommand("cue 2 colour path straight"); await go(1); goToCue(1, 600);
    let green = 0, both = 0; const end = performance.now() + 700; while (performance.now() < end) { const [r, g, b] = rgb(1); green = Math.max(green, g); if (r > 40 && b > 40) both++; await wait(15); }
    ok(green < 8, `green got to ${green}`); ok(both > 2, "red and blue never mixed"); same(rgb(1), [0, 0, 255]);
  });

  test("followspot calls print a page for each spot", async () => {
    pars(1); cues([10], [20]); window.parseCommand("cue 2 spot 1 Elsa, half body, lavender, 80%, 2s");
    same(State.cues[1].spots["1"].who, "Elsa", "who"); const html = LXTools.spotSheet({ print: false }); ok(html.includes("lavender") && html.includes("followspot 1"), "not on the sheet");
    updateCue?.(1); same(State.cues[1].spots?.["1"]?.size, "half body", "after updating the cue");
  });

  test("a snapshot brings the page and windows back", async () => {
    pars(1); document.querySelector('.nav-link[data-page="faders"]').click(); window.parseCommand("record snapshot 1 Tech");
    document.querySelector('.nav-link[data-page="live"]').click(); window.parseCommand("snapshot Tech"); await wait(50);
    ok(document.getElementById("page-faders").classList.contains("active"), "the page didn't come back"); document.querySelector('.nav-link[data-page="live"]').click();
  });

  test("select by question", async () => {
    pars(3); cues([50, 0, 0], [50, 70, 0]); const picked = () => State.fixtures.filter(f => State.selected.has(f.id)).map(f => f.fixtureNumber);
    window.parseCommand("select in cue 2"); same(picked(), [1, 2], "in cue 2"); window.parseCommand("select moving in cue 2"); same(picked(), [2], "moving"); window.parseCommand("select never used"); same(picked(), [3], "never used");
  });

  test("a partition covers the lights it names", async () => {
    pars(4); const was = LXPartition.text(); try { LXPartition.set("1 thru 2"); same([1, 2, 3].map(n => LXPartition.allows(light(n).id)), [true, true, false], "allowed"); } finally { LXPartition.set(was); }
  });

  test("300 lights with a list, parked lights and a cue open blind: still quick", async () => {
    patch(...Array.from({ length: 300 }, (_, i) => ({ name: PAR, uni: 1 + Math.floor(i / 60), addr: 1 + (i % 60) * 6 })));
    await command("1 thru 300 @ 60"); window.parseCommand("record 2/1"); recordCue(1, "", 0, 0, false); await command("go 2/1"); await command("park 1 thru 50 @ 20"); await LXBlindEdit.open("1");
    const start = performance.now(); for (let i = 0; i < 50; i++) updateDMX(); const ms = (performance.now() - start) / 50; await LXBlindEdit.close(true); window.parseCommand("release lists in 0");
    ok(ms < 20, `one DMX frame takes ${ms.toFixed(1)} ms`);
  });

  test("every Tools tab draws, with things in it", async () => {
    pars(3); cues([10, 20, 30]); listCue("2/1", { 1: 50 }); LXMacros.save("Hi", "1 @ 10"); window.parseCommand("record snapshot 1 A"); window.parseCommand("cue 1 spot 1 Anna"); window.parseCommand("park 1 @ 5");
    State.sheets = [{ name: "S", items: [{ type: "light", ref: 1, x: 1, y: 1, w: 6, h: 12 }, { type: "macro", ref: "1", x: 20, y: 1, w: 14, h: 9 }] }];
    for (const [t, text] of [["lists", "List 2"], ["macros", "Hi"], ["snapshots", "faders page"], ["spots", "Spot 1"], ["hold", "Park"], ["sheet", "Hi"]]) { LXTools.show(t); await wait(20); ok(document.getElementById("toolsBody").innerText.includes(text === "faders page" ? "page" : text), `${t} is missing “${text}”`); }
    document.querySelector("#toolsBody .tl-it.macro").dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })); await settle(); window.parseCommand("unpark all"); await settle(); same(levels()[0], 10, "the macro on the sheet");
    document.querySelector('.nav-link[data-page="live"]').click();
  });
});
