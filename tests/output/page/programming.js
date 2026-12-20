T.suite("Palettes, targets and patching", test => {
  const { PAR, PAR_NO_DIMMER, FRESNEL, TUNGSTEN, UV_WASH, CMY, WHEEL, PROFILE, lib, wait, same, ok, near, patch, pars, settle, command, until, light, state, dmx, levels, rgb, look, set, click, clickWheel, wheel, cues, prefs } = T;

  // The Control Deck redraws just after a new selection.
  const select = async (...n) => { State.selected = new Set(n.map(i => light(i).id)); window.buildControls?.(); updateControlsForSelection(); await wait(150); };
  const record = (name, category) => { const r = window.Palettes.record(name, category); ok(r.ok, r.message); };
  const apply = async name => { const r = window.Palettes.apply(name); ok(r.ok, r.message); await settle(); };

  test("a colour palette brings back the colour and leaves the level", async () => {
    pars(3); await select(1); wheel(240, 100); record("Blue", "Colour");
    look(2, { intensity: 35 }); await select(2); await apply("Blue");
    same([rgb(2), levels(), rgb(3)], [[0, 0, 255], [0, 35, 0], [255, 255, 255]]);
  });

  test("a pale colour palette comes back as the same pale colour", async () => {
    pars(2); await select(1); wheel(0, 50); const pink = dmx(1, "r", "g", "b", "w"); same(pink, [127, 0, 0, 128]); record("Pink", "Colour");
    await select(2); await apply("Pink"); same(dmx(2, "r", "g", "b", "w"), pink);
    await select(1); wheel(0, 0); record("White", "Colour"); await select(2); await apply("White"); same(dmx(2, "r", "g", "b", "w"), [0, 0, 0, 255]);
  });

  test("a palette made on one light works after another light was used", async () => {
    pars(3); await select(1); wheel(0, 100); await select(2); wheel(120, 100);
    await select(1); record("Mine", "Colour"); await select(3); await apply("Mine"); same(rgb(3), [255, 0, 0]);
  });

  test("older palettes with no lightness still give their colour", async () => {
    pars(1); State.palettes = [{ id: "p", name: "Old red", category: "Colour", values: { hue: 0, sat: 100 }, fixtures: [] }];
    await select(1); await apply("Old red"); same(rgb(1), [255, 0, 0]);
  });

  test("a colour palette on a CMY light", async () => {
    patch(PAR, CMY); await select(1); wheel(0, 100); record("Red", "Colour"); await select(2); await apply("Red");
    same(dmx(2, "cyan", "magenta", "yellow"), [0, 255, 255]);
  });

  test("intensity and position palettes only change their own part", async () => {
    patch(CMY, CMY); await select(1); await command("1 @ 60"); await command("1 pan 200 tilt 30"); await select(1);
    record("Sixty", "Intensity"); record("Spot", "Position");
    await select(2); await apply("Sixty"); same([levels()[1], dmx(2, "pan", "tilt")], [60, [128, 128]]);
    await apply("Spot"); same([levels()[1], dmx(2, "pan", "tilt")], [60, [200, 30]]);
  });

  test("palette 1, delete palette 1", async () => {
    pars(1); await select(1); wheel(240, 100); record("Blue", "Colour"); wheel(0, 100);
    await command("palette 1"); same(rgb(1), [0, 0, 255]); await command("delete palette 1"); same(State.palettes.length, 0);
  });

  test("a captured target holds through commands and cues until it's released", async () => {
    patch(CMY, CMY); look(1, { pan: 20, tilt: 20 }); recordCue(1, "", 0, 0, false);
    State.current.pan = 180; State.current.tilt = 90; await command("target create Throne");
    await command("1"); await command("target capture Throne"); same(dmx(1, "pan", "tilt"), [180, 90]);
    await command("1 pan 10"); same(dmx(1, "pan", "tilt"), [180, 90], "after a command");
    goToCue(0, 0); same([dmx(1, "pan", "tilt"), dmx(2, "pan", "tilt")], [[180, 90], [128, 128]], "after a cue");
    await command("target release Throne"); await command("1 pan 10"); same(dmx(1, "pan"), [10], "released");
  });

  test("patching from the Patch page", async () => {
    patch();
    const fill = (id, v) => { const e = document.getElementById(id); ok(e, `no ${id}`); e.value = v; e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); };
    fill("patchName", PAR); fill("patchUni", 3); fill("patchAddr", 20); fill("patchFixtureNumber", 5); fill("patchQty", 2);
    click("btnPatch"); await wait(100);
    same(State.fixtures.map(f => [f.fixtureNumber, f.name, f.uni, f.addr]), [[5, PAR, 3, 20], [6, PAR, 3, 26]]);
    await command("6 @ full"); same(State.dmx[1024 + 25], 255);
  });

  test("a fixture that would run past address 512 isn't patched", async () => {
    patch();
    document.getElementById("patchName").value = PAR; document.getElementById("patchUni").value = 1; document.getElementById("patchAddr").value = 510;
    click("btnPatch"); await wait(50); same(State.fixtures.length, 0);
  });

  test("unpatching a light darkens its channels and leaves the rest", () => {
    pars(2); look(1, { intensity: 100 }); look(2, { intensity: 100 });
    window.LXPatch.unpatch([light(1).id], { quiet: true }); updateDMX();
    same([State.fixtures.length, State.dmx[0], State.dmx[30]], [1, 0, 255]);
  });

  test("auto create makes groups, palettes, effects and chases that work", async () => {
    patch(PAR, PAR, PAR, PAR, CMY, CMY); window.parseCommand("auto create"); await wait(800);
    document.querySelectorAll(".lx-ask-back [type=submit]").forEach(b => b.click()); await wait(800);
    ok(State.groups.length && State.palettes.length, `${State.groups.length} groups, ${State.palettes.length} palettes`);
    const red = State.palettes.find(p => /^red$/i.test(p.name.trim()) || /\bred\b/i.test(p.name));
    ok(red, "no red palette"); await select(1, 5); await apply(red.name);
    same([rgb(1), dmx(5, "cyan", "magenta", "yellow")], [[255, 0, 0], [0, 255, 255]]);
  });

});
