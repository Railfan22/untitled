T.suite("Command line", test => {
  const { PAR, PAR_NO_DIMMER, FRESNEL, TUNGSTEN, UV_WASH, CMY, WHEEL, PROFILE, lib, wait, same, ok, near, patch, pars, settle, command, until, light, state, dmx, levels, rgb, look, set, click, clickWheel, wheel, cues, prefs } = T;

  // Levels after typing commands at five pars. `from` sets levels first.
  const levelTests = [
    ["1 thru 3 @ 50", [50, 50, 50, 0, 0]],
    ["1>3 @ 50", [50, 50, 50, 0, 0]],
    ["1-3 @ 50", [50, 50, 50, 0, 0]],
    ["3 thru 1 @ 50", [50, 50, 50, 0, 0]],
    ["1 + 3 + 5 @ full", [100, 0, 100, 0, 100]],
    ["1, 4 @ 20", [20, 0, 0, 20, 0]],
    ["1 thru 5 - 3 @ 40", [40, 40, 0, 40, 40]],
    ["2 @ out", [10, 0, 30, 40, 50], [10, 20, 30, 40, 50]],
    ["1 thru 5 @ +10", [20, 30, 40, 50, 100], [10, 20, 30, 40, 95]],
    ["1 thru 5 @ -20", [0, 0, 10, 20, 30], [10, 20, 30, 40, 50]],
    ["1 thru 5 @ 0 thru 100", [0, 25, 50, 75, 100]],
    ["1 @ 150", [100, 0, 0, 0, 0]],
    ["9 @ 50", [10, 20, 30, 40, 50], [10, 20, 30, 40, 50]],
    ["this is not a command", [10, 20, 30, 40, 50], [10, 20, 30, 40, 50]],
    ["red shoes at the party", [10, 20, 30, 40, 50], [10, 20, 30, 40, 50]]
  ];
  for (const [text, expected, from = [0, 0, 0, 0, 0]] of levelTests) {
    test(text, async () => {
      pars(5); from.forEach((v, i) => look(i + 1, { intensity: v }));
      await command(text);
      same(levels(), expected);
    });
  }

  test("2 then @ 75, @ +10: acts on what's selected", async () => {
    pars(3); await command("2"); await command("@ 75"); same(levels(), [0, 75, 0]);
    await command("@ +10"); same(levels(), [0, 85, 0]);
  });

  test("rem dim takes out everything not selected", async () => {
    pars(4); await command("1 thru 4 @ 80"); await command("2 + 3"); await command("rem dim");
    same(levels(), [0, 80, 80, 0]);
  });

  test("full with nothing selected brings everything up; with a selection, just those", async () => {
    pars(3); await command("full"); same(levels(), [100, 100, 100]);
    pars(3); await command("2"); await command("full"); same(levels(), [0, 100, 0]);
  });

  test("time 0.5 fades over half a second", async () => {
    pars(1); window.parseCommand("1 @ 100 time 0.5");
    await wait(250);
    ok(levels()[0] > 10 && levels()[0] < 90, `half-way it was at ${levels()[0]}%`);
    await settle(); same(levels(), [100]);
  });

  test("undo and redo", async () => {
    pars(2); await command("1 @ 50"); await command("1 @ 80"); await command("2 @ 30");
    await command("undo"); same(levels(), [80, 0], "undo");
    await command("undo"); same(levels(), [50, 0], "undo again");
    await command("redo"); same(levels(), [80, 0], "redo");
  });

  for (const [name, expected] of [["red", [255, 0, 0, 0]], ["green", [0, 255, 0, 0]], ["blue", [0, 0, 255, 0]], ["white", [0, 0, 0, 255]], ["yellow", [255, 255, 0, 0]], ["cyan", [0, 255, 255, 0]], ["magenta", [255, 0, 255, 0]], ["orange", [255, 128, 0, 0]]]) {
    test(`1 ${name}`, async () => {
      pars(2); await command(`1 ${name}`);
      same([dmx(1, "r", "g", "b", "w"), rgb(2)], [expected, [255, 255, 255]]);
    });
  }

  test("a typed colour on a light with white, amber and lime LEDs at full", async () => {
    patch(PAR, FRESNEL); look(1, { w: 255 }); look(2, { amber: 255, lime: 255, cyan: 255 });
    await command("1 thru 2 red");
    same([dmx(1, "r", "g", "b", "w"), dmx(2, "r", "g", "b", "amber", "lime", "cyan")], [[255, 0, 0, 0], [255, 0, 0, 0, 0, 0]]);
  });

  test("a typed colour on a CMY light", async () => {
    patch(CMY); await command("1 red"); same(dmx(1, "cyan", "magenta", "yellow"), [0, 255, 255]);
    await command("1 white"); same(dmx(1, "cyan", "magenta", "yellow"), [0, 0, 0]);
  });

  test("1 thru 2 @ 60 blue sets the level and the colour", async () => {
    pars(3); await command("1 thru 2 @ 60 blue");
    same([levels(), rgb(1), rgb(2)], [[60, 60, 0], [0, 0, 255], [0, 0, 255]]);
  });

  test("pan, tilt, zoom, strobe and home", async () => {
    patch(CMY, CMY);
    await command("1 pan 100 tilt 40"); same([dmx(1, "pan", "tilt"), dmx(2, "pan", "tilt")], [[100, 40], [128, 128]]);
    await command("1 zoom 200"); same(dmx(1, "zoom"), [200]);
    await command("1 home"); same(dmx(1, "pan", "tilt"), [128, 128]);
    pars(1); await command("1 strobe 120"); same(dmx(1, "strobe"), [120]);
    await command("strobe off"); same(dmx(1, "strobe"), [0]);
  });

  test("select all, none, invert, lit and unlit", async () => {
    pars(4); look(2, { intensity: 50 });
    const selected = () => State.fixtures.filter(f => State.selected.has(f.id)).map(f => f.fixtureNumber);
    await command("select all"); same(selected(), [1, 2, 3, 4]);
    await command("1 thru 3"); await command("invert"); same(selected(), [4], "invert");
    await command("select lit"); same(selected(), [2], "lit");
    await command("select unlit"); same(selected(), [1, 3, 4], "unlit");
    await command("select none"); same(selected(), [], "none");
    await command("1"); await command("clear"); same(selected(), [], "clear");
  });

  test("groups: make, use, change and delete", async () => {
    pars(5);
    await command("group = front whites 1,3,5"); same(State.groups.map(g => g.members), [[1, 3, 5]]);
    await command("front whites @ 60"); same(levels(), [60, 0, 60, 0, 60]);
    await command("front whites - 3 @ full"); same(levels(), [100, 0, 60, 0, 100], "except 3");
    await command("group 2 = 2 thru 3"); await command("group 2 @ 10"); same(levels(), [100, 10, 10, 0, 100]);
    await command("group 2 blue"); same([rgb(2), rgb(4)], [[0, 0, 255], [255, 255, 255]]);
    await command("4 + 5"); await command("group = back"); await command("back @ 5"); same(levels(), [100, 10, 10, 5, 5]);
    await command("delete group front whites"); ok(!State.groups.some(g => /front whites/i.test(g.name)), "the group is still there");
  });

  test("groups: names with commas and brackets, part of a name, and its number", async () => {
    const selected = () => State.fixtures.filter(f => State.selected.has(f.id)).map(f => f.fixtureNumber);
    pars(6); await command("group Back wall (4, 6) = 4 + 6"); await command("group Pars mid = 1 thru 2"); await command("group Pars back = 3 + 5");
    for (const typed of ["group Back wall (4, 6)", "Back wall (4, 6)", "group back wall 4 6", "group wall", "group 1"]) { await command("select none"); await command(typed); same(selected(), [4, 6], typed); }
    await command("group wall @ 40"); same(levels(), [0, 0, 0, 40, 0, 40]);
    await command("group mid + group wall - 6 @ 70"); same(levels(), [70, 70, 0, 70, 0, 40]);
    await command("select none"); await command("group pars @ 10"); same(levels(), [70, 70, 0, 70, 0, 40], "two groups fit, so neither"); same(selected(), []);
  });

  test("groups: record, add, remove, rename and delete", async () => {
    pars(6); cues([10], [20]); const lights = name => State.groups.find(g => g.name === name)?.members;
    await command("2 thru 4"); await command("record group Middle"); same(lights("Middle"), [2, 3, 4]);
    await command("add 6 to middle"); same(lights("Middle"), [2, 3, 4, 6]);
    await command("remove 3 + 4 from middle"); same(lights("Middle"), [2, 6]);
    await command("5"); await command("add to middle"); same(lights("Middle"), [2, 6, 5]);
    State.cues[0].partDelays = [{ group: "Middle", delay: 100 }];
    await command("rename group middle to Side wash"); same(lights("Side wash"), [2, 6, 5]); same(State.cues[0].partDelays[0].group, "Side wash", "the cue's delay");
    await command("delete group side"); ok(lights("Side wash"), "half a name deleted it");
    await command("delete group side wash"); same(State.groups.length, 0);
  });

  test("create group: selected lights, listed lights, or a box to fill in", async () => {
    pars(6); const lights = name => State.groups.find(g => g.name === name)?.members;
    await command("2 thru 4"); await command("create group Middle"); same(lights("Middle"), [2, 3, 4]);
    await command("create group Front 1 thru 2"); same(lights("Front"), [1, 2]);
    await command("3 + 4"); await command("create group Act 2"); same(lights("Act 2"), [3, 4], "a name ending in a number");
    await command("create group Back wall = 5 + 6"); same(lights("Back wall"), [5, 6]);
    await command("create group"); ok(document.querySelector(".lx-ask"), "no box"); document.querySelector(".lx-ask [data-cancel]").click(); await wait(20);
    ok(LXAutocomplete.suggest("create g").some(s => /create group/i.test(JSON.stringify(s))), "not suggested");
  });

  test("Create Group makes a group of the selected lights", async () => {
    pars(5); await command("2 thru 4"); click("btnNewGroup");
    const [name, lights] = document.querySelectorAll(".lx-ask input"); same(lights.value, "2 thru 4");
    name.value = "Middle"; document.querySelector(".lx-ask [type=submit]").click(); await wait(20);
    same(State.groups.map(g => [g.name, g.members]), [["Middle", [2, 3, 4]]]);
  });

  test("a group keeps its lights when another light is unpatched", async () => {
    pars(4); await command("group = pair 3,4");
    State.fixtures.splice(1, 1);
    await command("pair @ 50");
    same(State.fixtures.map(f => [f.fixtureNumber, State.fixtureStates.get(f.id).intensity]), [[1, 0], [3, 50], [4, 50]]);
  });

  test("copy 1 to 2 thru 3", async () => {
    pars(4); look(1, { intensity: 70, hue: 120, sat: 100, light: 50 });
    await command("copy 1 to 2 thru 3");
    same([levels(), rgb(2), rgb(3), rgb(4)], [[70, 70, 70, 0], [0, 255, 0], [0, 255, 0], [255, 255, 255]]);
    look(1, { intensity: 10 }); same(levels()[1], 70, "light 2 after light 1 moves");
  });

  test("highlight, next, and highlight off puts the look back", async () => {
    pars(3);
    for (const n of [1, 2, 3]) look(n, { intensity: 30, hue: 240, sat: 100, light: 50 });
    const before = [...State.dmx];
    await command("1 thru 2"); await command("highlight");
    same([levels(), dmx(1, "r", "g", "b", "w")], [[100, 100, 30], [0, 0, 0, 255]], "highlight");
    await command("next"); same(levels(), [100, 30, 30], "next");
    await command("next"); same(levels(), [30, 100, 30], "next again");
    await command("highlight off"); same([...State.dmx].slice(0, 100), before.slice(0, 100), "after");
  });

  test("patch 1 thru 3 at 2/1 puts lights one after another", async () => {
    pars(3); await command("patch 1 thru 3 at 2/1");
    same(State.fixtures.map(f => [f.uni, f.addr]), [[2, 1], [2, 7], [2, 13]]);
    await command("3 @ full"); same(State.dmx[512 + 12], 255);
  });

  test("haze and fog machines", async () => {
    const hazer = Object.entries(lib).find(([, d]) => typeof d?.map?.haze === "number")?.[0], fogger = Object.entries(lib).find(([, d]) => typeof d?.map?.fog === "number")?.[0];
    ok(hazer || fogger, "no hazer or fogger in the library");
    patch(...[hazer, fogger].filter(Boolean), PAR);
    if (hazer) { await command("haze 40"); near(dmx(1, "haze")[0], 102, 1, "haze"); await command("haze 0"); same(dmx(1, "haze"), [0]); }
    if (fogger) { const n = hazer ? 2 : 1; await command("fog 50"); near(dmx(n, "fog")[0], 128, 1, "fog"); await command("fog off"); same(dmx(n, "fog"), [0]); }
  });

  test("every example in the command help is understood", async () => {
    const unknown = [];
    const log = window.log;
    // Not the ones that open a file, the visualiser or the print window.
    const skip = /^(viz|save|update$|check|fixture check|auto create|script|find|open|my files|help|locate|cue sheet)/;
    patch(...Array(10).fill(PAR), ...Array(10).fill(CMY));
    let current = "";
    window.log = (m, type) => { if (/unknown command|not understood|don't understand/i.test(m)) unknown.push(current); return log(m, type); };
    try {
      State.groups = [{ name: "Group 1", members: [1, 2] }, { name: "Group 2", members: [3] }, { name: "Group 3", members: [11] }, { name: "All Lights", members: [1, 2, 3] }, { name: "Odd", members: [1, 3] }];
      for (let i = 1; i <= 9; i++) recordCue(i, "", 0, 0, false);
      for (const row of [...window.LXCommandLine.reference, ...window.LXMoreCommands.REFERENCE].flatMap(([, rows]) => rows)) {
        current = row[0];
        if (skip.test(current)) continue;
        window.parseCommand(current);
        await wait(5);
      }
          current = "";
      window.parseCommand("wibble the wobble"); ok(unknown.pop() === "", "this test can't tell when a command isn't understood");
    } finally {
      window.log = log;
      await wait(300);
      document.querySelectorAll(".lx-ask-back").forEach(e => e.remove());
      window.LXWindows.floating().forEach(id => window.LXWindows.close(id));
      window.LXZoom?.set(1);
      window.LXTempo.set(120, { quiet: true });
      window.LXFaders.setGrand(100);
      window.clearSafetyOverride();
      window.setConsoleMode("BLIND");
      document.querySelector('.nav-link[data-page="live"]')?.click();
    }
    await settle();
    ok(!unknown.length, `not understood: ${unknown.join(" | ")}`);
  });

});
