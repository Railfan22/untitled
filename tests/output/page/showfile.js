T.suite("Show files", test => {
  const { PAR, PAR_NO_DIMMER, FRESNEL, TUNGSTEN, UV_WASH, CMY, WHEEL, PROFILE, lib, wait, same, ok, near, patch, pars, settle, command, until, light, state, dmx, levels, rgb, look, set, click, clickWheel, wheel, cues, prefs } = T;

  const shows = window.LXShowCommands;
  const clean = s => { const { savedAt, externalSettings, visualizer, ...rest } = s; return rest; };
  // A show with some of everything.
  async function fullShow() {
    patch({ name: PAR, uni: 1, addr: 1 }, { name: FRESNEL, uni: 2, addr: 1 }, { name: CMY, uni: 1, addr: 40 }, { name: WHEEL, uni: 1, addr: 100 });
    cues([100, { intensity: 50, hue: 240, sat: 100, light: 50, amber: 90 }, 0, 10], [20, 50, { intensity: 70, cyan: 200, pan: 30 }, 10], [0, 0, 70, 90]);
    await command("cue 2 up 3 down 6"); await command("cue 1 follow 2"); await command("cue 3 note Watch the door");
    State.groups = [{ name: "Front", members: [1, 2] }];
    State.selected = new Set([light(1).id]); window.Palettes.record("P", "Colour");
    saveEffect("Glow", "pulse", { fixtureIds: [light(1).id], speed: 2 }); saveChase("Run", [0, 2], true, 90, 100);
    window.LXFaders.data().pages[0][2] = { type: "group", name: "Front", level: 0 };
    State.current.pan = 99; await command("target create Door");
  }
  const everyCue = () => State.cues.map((_, i) => { goToCue(i, 0); window.stopCueTimers(); return [...State.dmx].slice(0, 600).join(); });

  test("save and open brings back everything, and every cue looks the same", async () => {
    await fullShow(); const looks = everyCue(); goToCue(1, 0); window.stopCueTimers();
    const file = JSON.stringify(shows.snapshot());
    patch(); shows.restore(JSON.parse(file)); await wait(100);
    // Opening may fill in defaults, but nothing saved may be lost or changed.
    const before = clean(JSON.parse(file)), after = clean(JSON.parse(JSON.stringify(shows.snapshot())));
    const lost = (a, b, at) => a && typeof a === "object" ? Object.keys(a).flatMap(k => lost(a[k], b?.[k], `${at}.${k}`)) : a === b ? [] : [`${at}: ${JSON.stringify(a)} -> ${JSON.stringify(b)}`];
    const changed = lost(before, after, "show");
    ok(!changed.length, `changed by saving and opening: ${changed.slice(0, 8).join(" | ")}`);
    same(everyCue().map((l, i) => l === looks[i]), [true, true, true], "cue looks the same");
  });

  test("opening a show leaves nothing behind from the one before", async () => {
    await fullShow(); const empty = { format: "lx-console-show", version: 8, fixtures: [], cues: [] };
    shows.restore(empty); await wait(50);
    same([State.fixtures, State.cues, State.groups, State.palettes, State.chases, State.targets].map(x => x.length), [0, 0, 0, 0, 0, 0]);
    same([Object.keys(State.savedEffects).length, State.fixtureStates.size, State.currentCue, [...State.dmx].some(Boolean)], [0, 0, -1, false]);
  });

  test("opening a show stops a running effect and chase", async () => {
    await fullShow(); const file = shows.snapshot(); startEffect("pulse", { fixtureMode: "custom", fixtureIds: [light(1).id] });
    shows.restore(JSON.parse(JSON.stringify(file))); await wait(100);
    const at = [...State.dmx].join(); await wait(300); same([State.effects.length, [...State.dmx].join() === at], [0, true]);
  });

  test("a file that isn't a show is refused, and the open show is kept", async () => {
    await fullShow(); const before = State.cues.length;
    for (const bad of [null, "hello", { format: "something-else" }]) { let threw = false; try { shows.restore(bad); } catch (_) { threw = true; } ok(threw, `accepted ${JSON.stringify(bad)}`); }
    same(State.cues.length, before);
  });

  test("a show from before tracking and point cues still opens and plays", async () => {
    shows.restore({ fixtures: [{ id: "a", name: PAR, uni: 1, addr: 1 }, { id: "b", name: PAR, uni: 1, addr: 7 }], cues: [
      { name: "One", fade: 0, fixtureStates: [["a", { intensity: 100, hue: 0, sat: 100, light: 50 }], ["b", { intensity: 0 }]] },
      { name: "Two", fade: 0, fixtureStates: [["a", { intensity: 10 }], ["b", { intensity: 80 }]] }] });
    await wait(50); goToCue(0, 0); same([levels(), rgb(1)], [[100, 0], [255, 0, 0]]); goToCue(1, 0); same(levels(), [10, 80]);
    same([State.cues.map(c => c.number), State.fixtures.map(f => f.fixtureNumber)], [[1, 2], [1, 2]]);
  });

  test("a FLX show's part cues open as one cue with delays by group", async () => {
    const cue = (number, name, trigger, wait, up, lights, delay = 0) => ({ number, name, trigger, wait, levels: lights.map(n => ({ number: n, index: n - 1, params: {}, effects: {} })),
      ...Object.fromEntries(["up", "down", "colour", "beam", "focus", "shape"].flatMap(k => [[k, up], [k + "Delay", delay]])) });
    const joined = LXZos.joinParts([cue(1, "Sweep", 1, 0, 2000, [1]), cue(1.01, "Part 2/3 Sweep", 6, 500, 2000, [2, 3]), cue(1.02, "Part 3/3 Sweep", 6, 700, 4000, [4]), cue(2, "Next", 6, 1000, 0, [1]), cue(2.01, "Not a part", 6, 300, 0, [1])]);
    same(joined.map(c => c.number), [1, 2, 2.01]);
    same(LXZos.partTimes(joined[0]).partDelays, [{ lights: "2 + 3", delay: 500 }, { lights: "4", delay: 1200, time: 4000 }]);
    same(joined[0].levels.map(l => l.number), [1, 2, 3, 4], "every light in the one cue");
    same(joined[1].wait, 2200, "the next cue's wait counts from the whole cue");
    // A part that doesn't wait for the cue's own delay is a cue part.
    const own = LXZos.joinParts([cue(1, "Dawn", 1, 0, 2000, [1], 500), cue(1.01, "Part 2/2 Dawn", 6, 1000, 20000, [2])]);
    same(LXZos.partTimes(own[0]).parts, [{ number: 2, name: "", lights: ["zos-i1"], fade: 20000, delay: 1000 }]);
  });

  test("unsaved changes are noticed", async () => {
    await fullShow(); shows.markSaved(); same(shows.isDirty(), false); recordCue(9, "New", 0, 0, false); same(shows.isDirty(), true);
  });

  test("Tapo passwords never go into a show file", async () => {
    pars(1); light(1).tapo = { ip: "192.0.2.1", email: "someone@example.com", password: "test-secret" }; light(1).transport = "tapo";
    ok(!JSON.stringify(shows.snapshot()).includes("test-secret"), "the password is in the show file");
  });

});
