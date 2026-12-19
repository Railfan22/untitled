T.suite("Effects, chases and faders", test => {
  const { PAR, PAR_NO_DIMMER, FRESNEL, TUNGSTEN, UV_WASH, CMY, WHEEL, PROFILE, lib, wait, same, ok, near, patch, pars, settle, command, until, light, state, dmx, levels, rgb, look, set, click, clickWheel, wheel, cues, prefs } = T;

  const EFFECTS = ["rainbow", "strobe", "pulse", "chase", "wave", "sparkle", "flicker", "bounce", "build", "ramp", "sine", "random", "heartbeat", "alternate", "lightning", "colourfade", "colourstep", "fire", "water", "police", "disco", "snowfall", "iceshimmer", "aurora", "fireplace", "blizzard", "freeze"];
  const MOVES = ["circle", "pansweep", "tiltsweep", "ballyhoo", "fan", "search"];
  async function runs(type, light) {
    patch(light, light, light, light);
    for (const n of [1, 2, 3, 4]) look(n, { intensity: 80, hue: 30, sat: 100, light: 50 });
    State.current.intensity = 80;
    const before = [...State.dmx], spare = levels()[3];
    const ids = [1, 2, 3].map(n => T.light(n).id);
    ok(startEffect(type, { fixtureMode: "custom", fixtureIds: ids, speed: 3 }) !== false, "didn't start");
    const seen = new Set();
    for (let i = 0; i < 40; i++) { await wait(25); seen.add(State.dmx.slice(0, 90).join()); same(levels()[3], spare, "a light that isn't in the effect"); ok(levels().every(v => v <= 81), `went brighter than the lights' own level: ${levels()}`); }
    ok(seen.size > 1, `the lights only had ${seen.size} look(s) in a second`);
    window.stopEffect(); await settle();
    same([...State.dmx].slice(0, 120), before.slice(0, 120), "after stopping");
  }
  for (const type of EFFECTS) test(`effect: ${type} runs, stays on its lights, and stopping puts the look back`, () => runs(type, PAR));
  for (const type of MOVES) test(`effect: ${type} moves the lights, and stopping puts them back`, () => runs(type, CMY));

  for (const [how, stop] of [["stopping it", () => window.stopEffect()], ["GO", () => goToCue(0, 0)]]) {
    test(`strobe: ${how} in the middle of a flash doesn't leave the light strobing`, async () => {
      pars(1); look(1, { intensity: 80 }); recordCue(1, "", 0, 0, false);
      startEffect("strobe", { fixtureMode: "custom", fixtureIds: [light(1).id], speed: 2 });
      await until(() => dmx(1, "strobe")[0] > 0, "the light never strobed");
      stop(); await settle(); same(dmx(1, "strobe"), [0]);
    });
  }

  test("effects on CMY lights change their colour", async () => {
    patch(CMY, CMY); for (const n of [1, 2]) look(n, { intensity: 100 });
    const ids = State.fixtures.map(f => f.id), seen = new Set();
    startEffect("colourstep", { fixtureMode: "custom", fixtureIds: ids, speed: 5 });
    for (let i = 0; i < 30; i++) { await wait(25); seen.add(dmx(1, "cyan", "magenta", "yellow").join()); }
    window.stopEffect(true); ok(seen.size >= 3, `only ${seen.size} colour(s)`);
  });

  test("two effects at once on different lights; a saved effect by name", async () => {
    pars(4); for (const n of [1, 2, 3, 4]) look(n, { intensity: 100 });
    saveEffect("Left", "pulse", { fixtureIds: [light(1).id, light(2).id], speed: 2 }); saveEffect("Right", "sine", { fixtureIds: [light(3).id], speed: 2 });
    window.parseCommand("run effect left"); window.parseCommand("effect Right"); await wait(100);
    same(State.effects.map(e => e.name), ["Left", "Right"]);
    window.stopEffectById("Left"); same(State.effects.map(e => e.name), ["Right"]);
    window.stopEffect(); await settle(); same(levels(), [100, 100, 100, 100]);
  });

  test("an effect recorded in a cue starts with it and stops with the next", async () => {
    pars(2); look(1, { intensity: 100 }); look(2, { intensity: 100 });
    startEffect("pulse", { fixtureMode: "custom", fixtureIds: State.fixtures.map(f => f.id), speed: 2 });
    recordCue(1, "Pulse", 0, 0, false); window.stopEffect(true);
    look(1, { intensity: 30 }); look(2, { intensity: 30 }); recordCue(2, "Still", 0, 0, false);
    goToCue(0, 0); await wait(100); same(State.effects.map(e => e.type), ["pulse"]);
    goToCue(1, 0); await wait(200); same([State.effects.length, levels()], [0, [30, 30]]);
  });

  // ---------------------------------------------------------------- chases

  async function watch(ms, read = levels) {
    const steps = []; const end = performance.now() + ms;
    while (performance.now() < end) { const now = read().join(); if (steps.at(-1) !== now) steps.push(now); await wait(5); }
    return steps;
  }

  test("a chase steps through its cues in order, in time, and loops", async () => {
    pars(1); cues([10], [20], [30]);
    await command("chase 1 = 1,2,3 speed 200"); window.parseCommand("run chase 1");
    const steps = await watch(1500); window.parseCommand("stop chase");
    same(steps.slice(0, 6), ["10", "20", "30", "10", "20", "30"]);
    near(steps.length, 8, 1, "steps in 1.5 s at 200 ms");
    const at = levels(); await wait(400); same(levels(), at, "after stopping");
  });

  test("a chase that doesn't loop ends on its last cue", async () => {
    pars(1); cues([10], [20]); saveChase("Once", [0, 1], false, 600); startChase(0); await wait(500);
    same([levels(), State.currentChase], [[20], -1]);
  });

  test("a chase only touches its own lights", async () => {
    pars(2); cues([10, 10], [20, 20]); look(2, { intensity: 77 });
    saveChase("One", [0, 1], true, 600, 0, "sequence", [light(1).id]); startChase(0);
    const steps = await watch(400, () => [levels()[1]]); window.stopChase(false); same(steps, ["77"]);
  });

  test("a per-fixture chase puts a different cue on each light", async () => {
    pars(2); cues([10, 10], [20, 20]); saveChase("Spread", [0, 1], true, 300, 0, "spread", State.fixtures.map(f => f.id));
    startChase(0); const steps = await watch(700); window.stopChase(false);
    same([...new Set(steps)].filter(s => s !== "0,0").sort(), ["10,20", "20,10"]);
  });

  test("a recorded chase plays its looks", async () => {
    pars(1); look(1, { intensity: 15 }); recordSnapshotChase("Looks", true, 600); look(1, { intensity: 65 }); addSnapshotToSelectedChase();
    startChase(0); const steps = await watch(500); window.stopChase(false);
    same([...new Set(steps)].sort(), ["15", "65"]);
  });

  test("a chase still plays the same cues after one is put in before them", async () => {
    pars(1); cues([10], [20], [30]); await command("chase 1 = 2,3 speed 100");
    look(1, { intensity: 99 }); recordCue(1.5, "New", 0, 0, false);
    startChase(0); const steps = await watch(500); window.stopChase(false);
    same([...new Set(steps)].filter(s => s !== "99").sort(), ["20", "30"]);
  });

  test("GO stops a running chase", async () => {
    pars(1); cues([10], [20], [30]); saveChase("C", [0, 1], true, 600); startChase(0); await wait(150);
    goToCue(2, 0); await wait(500); same([levels(), State.currentChase], [[30], -1]);
  });

  // ---------------------------------------------------------------- faders

  const assign = (i, fader) => { window.LXFaders.data().pages[0][i] = { level: 0, ...fader }; };

  test("group fader: brighter wins, and down again leaves the look alone", () => {
    pars(3); look(1, { intensity: 80 }); State.groups = [{ name: "Pair", members: [1, 2] }];
    assign(0, { type: "group", name: "Pair" });
    window.LXFaders.setFader(1, 50); same(levels(), [80, 50, 0]);
    window.LXFaders.setFader(1, 100); same(levels(), [100, 100, 0]);
    window.LXFaders.setFader(1, 0); same(levels(), [80, 0, 0]);
  });

  test("grand master scales everything, and blackout beats the faders", () => {
    pars(2); look(1, { intensity: 80 }); assign(0, { type: "fixture", number: 2 }); window.LXFaders.setFader(1, 100);
    window.LXFaders.setGrand(50); same(levels(), [40, 50]);
    window.setBlackout(true); same(levels(), [0, 0]); window.setBlackout(false);
    window.LXFaders.setGrand(100); same(levels(), [80, 100]);
  });

  test("flash is full while held", () => {
    pars(1); look(1, { intensity: 20 }); assign(0, { type: "fixture", number: 1 });
    window.LXFaders.flashFader(1, true); same(levels(), [100]); window.LXFaders.flashFader(1, false); same(levels(), [20]);
  });

  test("DMX channel fader", () => {
    patch({ name: PAR, uni: 2, addr: 1 }); assign(0, { type: "dmx", universe: 2, address: 300 });
    window.LXFaders.setFader(1, 100); same(State.dmx[512 + 299], 255); window.LXFaders.setFader(1, 0); same(State.dmx[512 + 299], 0);
  });

  test("a colour fader turns a white light to the colour", () => {
    pars(1); look(1, { intensity: 100 }); assign(0, { type: "param", attr: "hue", fixtures: [1] });
    window.LXFaders.setFader(1, 100 / 3); near(dmx(1, "g")[0], 255, 0, "green"); ok(dmx(1, "r")[0] < 10 && dmx(1, "b")[0] < 10, `RGB ${rgb(1)}`);
  });

  test("a chase fader runs its chase while it's up", async () => {
    pars(1); cues([10], [20]); saveChase("Fade me", [0, 1], true, 600); assign(0, { type: "chase", name: "Fade me" });
    window.LXFaders.setFader(1, 50); await wait(50); same(State.currentChase, 0); window.LXFaders.setFader(1, 0); same(State.currentChase, -1);
  });

  test("master 50 and fader 1 @ 60 from the command line", async () => {
    pars(1); assign(0, { type: "fixture", number: 1 }); await command("fader 1 @ 60"); same(levels(), [60]);
    await command("master 50"); same(levels(), [30]); await command("master full"); await command("faders out"); same(levels(), [0]);
  });

});
