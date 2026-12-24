// The playback master, choosing lights, the effect builder, show undo, record
// only, fader options, patch tools and Eos's OSC.
T.suite("Playback and selection tools", test => {
  const { PAR, CMY, PAR_NO_DIMMER, wait, same, ok, near, patch: patchLights, settle, command, until, light, state, dmx, look, cues } = T;
  const patch = (...l) => { patchLights(...l); LXPace.setRate(100, true); LXPace.freeze(false, true); State.parked = []; State.savedEffects = {}; State.palettes = []; };
  const pars = n => patch(...Array(n).fill(PAR));
  const picked = () => [...State.selected].map(id => State.fixtures.find(f => f.id === id).fixtureNumber);
  const level = n => dmx(n, "dimmer")[0];
  // Lights 1..n at the levels given, recorded as this cue.
  const cue = async (number, levels, fade = 0) => { levels.forEach((v, i) => look(i + 1, { intensity: v })); recordCue(number, "", fade); await settle(); };

  test("rate, freeze and times off", async () => {
    pars(1);
    await cue(1, [0]); await cue(2, [100], 1000);
    goToCue(0, 0); await settle();
    await command("rate 400"); let t = performance.now();
    goToCue(1); await until(() => level(1) === 255, "the fade never finished"); near(performance.now() - t, 250, 130, "a second at 400%");
    await command("rate normal"); same(LXPace.rate(), 100);
    goToCue(0, 0); await settle(); goToCue(1); await wait(400);
    await command("freeze"); await wait(40); const held = level(1); ok(held > 20 && held < 235, `held part way: ${held}`);
    await wait(500); same(level(1), held, "frozen"); ok(document.getElementById("lxStrip").textContent.includes("Frozen"), "it says so");
    { const s = document.getElementById("lxStrip").getBoundingClientRect(); for (const b of document.getElementById("topPageTitle").closest("header").querySelectorAll("button")) { const r = b.getBoundingClientRect(); ok(!r.width || s.top >= r.bottom, `the strip covers ${b.textContent}`); } }
    await command("unfreeze"); await until(() => level(1) === 255, "it should carry on"); ok(!document.getElementById("lxStrip"), "nothing left on screen");
    goToCue(0, 0); await settle(); await command("times off"); goToCue(1); await wait(60); same(level(1), 255, "snapped");
    await command("times on"); goToCue(0, 0); await settle(); goToCue(1); await wait(100); ok(level(1) < 200, "times are back"); finishFade();
  });

  test("freeze holds an effect and a follow, and GO carries on", async () => {
    pars(1); await cue(1, [100]); await cue(2, [50]);
    State.cues[0].followEnabled = true; State.cues[0].follow = 0.2;
    goToCue(0, 0); await command("freeze"); await wait(500); same(State.currentCue, 0, "the follow waits");
    await command("unfreeze"); await until(() => State.currentCue === 1, "then it goes");
    State.cues[0].followEnabled = false;
    startEffect("pulse", { fixtureMode: "custom", fixtureIds: [light(1).id], speed: 1 }); await wait(300);
    await command("freeze"); await wait(40); const v = level(1); await wait(300); same(level(1), v, "the effect waits");
    goToCue(0, 0); ok(!LXPace.frozen(), "GO unfreezes"); stopEffect(true);
  });

  test("alerts are learned from GO to GO, and allfade takes the other lists out", async () => {
    pars(2); await cue(1, [100, 0]); await cue(2, [50, 0]);
    goToCue(1, 0); await command("learn alerts"); goToCue(0, 0); await wait(620); goToCue(1, 0); await command("learn alerts off");
    near(State.cues[0].alert, 600, 200, "about 0.6 s"); ok(State.cues[1].alert == null);
    await command("cue 1 alert 30"); same(State.cues[0].alert, 30000);
    goToCue(0, 0); await wait(300); ok(/Next GO in 0:(30|29): cue 2/.test(document.getElementById("lxStrip")?.textContent), document.getElementById("lxStrip")?.textContent);
    await command("clear alerts"); ok(!document.getElementById("lxStrip"));
    look(2, { intensity: 80 }); await command("2"); await command("record cue 2/1"); look(2, { intensity: 0 });
    await command("go list 2"); await wait(60); listTransport(2, "go"); const list = LXCueLists.byNumber(2);
    await until(() => LXCueLists.active(list) >= 0, "list 2 isn't on");
    goToCue(1, 0); await wait(80); ok(LXCueLists.active(list) >= 0, "a cue leaves it alone");
    await command("cue 1 allfade"); goToCue(0, 0); await until(() => LXCueLists.active(list) < 0, "allfade should release it");
    await cue(1, [90, 0]); ok(State.cues[0].allfade, "recording it again keeps that");
    LXCueLists.releaseAll(0, true); State.cueLists = [];
  });

  test("odd, even, every, halves and orders", async () => {
    pars(10);
    const pick = async (text, want) => { await command(text); same(picked(), want, text); };
    await pick("1 thru 10 odd", [1, 3, 5, 7, 9]); await pick("1 thru 10 even", [2, 4, 6, 8, 10]);
    await pick("1 thru 10 every 3", [1, 4, 7, 10]); await pick("1 thru 10 every 3 from 2", [2, 5, 8]);
    await pick("1 thru 5 first half", [1, 2, 3]); await pick("1 thru 5 last half", [4, 5]);
    await pick("1 thru 4 reverse", [4, 3, 2, 1]); await pick("1 thru 5 mirror in", [1, 5, 2, 4, 3]); await pick("1 thru 5 mirror out", [3, 4, 2, 5, 1]);
    await command("1 thru 10 shuffle"); same([...picked()].sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    await command("1 thru 5 reverse"); await command("@ 0 thru 100"); same([1, 2, 3, 4, 5].map(n => state(n).intensity), [100, 75, 50, 25, 0], "a fan follows the order");
    await command("1 thru 5"); await command("@ 0 thru 100"); same([1, 5].map(n => state(n).intensity), [0, 100], "selected the usual way, the usual order");
    await command("1 thru 6 even @ 40"); same([1, 2, 3, 4, 5, 6].map(n => state(n).intensity).filter(v => v === 40).length, 3, "with a level after it");
  });

  test("query finds lights", async () => {
    patch(PAR, PAR, CMY, CMY, PAR);
    State.groups = [{ name: "Front", members: [1, 3] }];
    look(1, { intensity: 100, hue: 0, sat: 100, light: 50 }); look(2, { intensity: 30, hue: 240, sat: 100, light: 50 }); look(3, { intensity: 80, hue: 0, sat: 100, light: 50 }); look(4, { intensity: 0 }); look(5, { intensity: 0 });
    const find = async (text, want) => { State.selected = new Set(); await command(`query ${text}`); same(picked(), want, text); };
    await find("on", [1, 2, 3]); await find("off", [4, 5]); await find("below 50", [2, 4, 5]); await find("move", [3, 4]); await find("not move", [1, 2, 5]);
    await find("red", [1, 3]); await find("red not group Front", []); await find("on not group Front", [2]); await find("on and move or blue", [2, 3]);
    recordCue(1, "", 0); look(2, { intensity: 0 }); recordCue(2, "", 0); await settle();
    await find("in cue 2", [1, 3]); await find("moves in cue 2", [2]);
    await command("note 5 Lee 201, top hat"); await find("note top hat", [5]); await command("note 5 off"); ok(!light(5).note);
    await find("banana", []); await find("in cue 99", []);
    State.groups = [];
  });

  test("fans on pan and colour, and nudged colours", async () => {
    patch(CMY, CMY, CMY, PAR, PAR, PAR);
    await command("1 thru 3 pan 100 thru 200"); same([1, 2, 3].map(n => state(n).pan), [100, 150, 200]);
    await command("1 thru 3 tilt 40 thru 80 mirror"); same([1, 2, 3].map(n => state(n).tilt), [80, 40, 80]);
    await command("4 thru 6 red thru blue"); same([state(4).hue, state(5).hue, state(6).hue], [0, 300, 240], "the short way, through purple");
    await command("4 @ red"); await command("4 cooler 50"); const s = state(4); ok(s.hue !== 0, `red moved: ${s.hue}`);
    await command("5 @ red"); await command("5 paler 50"); same([state(5).hue, state(5).light], [0, 75]);
    await command("6 @ white"); await command("6 warmer 30"); ok(state(6).hue > 15 && state(6).hue < 50, `white goes warm: ${state(6).hue}`); ok(state(6).light < 100);
    await command("4 thru 6 pan 10 thru 20"); ok(!(state(4).pan === 10), "a par has no pan");
  });

  test("a delay each across the lights of a cue", async () => {
    pars(5); await cue(1, [0, 0, 0, 0, 0]); await cue(2, [100, 100, 100, 100, 100], 300);
    await command("cue 2 delay 0 thru 2 for 1 thru 5");
    const at = () => { const t = cueTiming(State.cues[1]); return [1, 2, 3, 4, 5].map(n => t.lights.get(light(n).id)?.delay ?? 0); };
    same(at(), [0, 500, 1000, 1500, 2000]);
    goToCue(0, 0); await settle(); goToCue(1); await wait(750); ok(level(1) === 255 && level(3) === 0, `one after another: ${level(1)} ${level(3)}`); finishFade();
    await command("5 + 1 thru 4 reverse"); await command("1 thru 5 reverse"); await command("cue 2 delay 0 thru 2"); same(at(), [2000, 1500, 1000, 500, 0], "in the order they were selected");
    await command("cue 2 spread off"); ok(!State.cues[1].partDelays);
  });

  test("staging: nothing moves until execute, and GO is safe", async () => {
    pars(2); await cue(1, [50, 50]); await cue(2, [20, 20]); goToCue(0, 0); await settle();
    await command("staging on"); await command("1 @ 100"); same([level(1), state(1).intensity], [128, 100], "ready, not showing");
    await command("staging off"); same([level(1), state(1).intensity], [128, 50], "thrown away");
    await command("staging on"); await command("1 @ 100"); parseCommand("execute 0.4"); await wait(200);
    const mid = level(1); ok(mid > 130 && mid < 250, `on its way: ${mid}`); await until(() => level(1) === 255, "it should arrive"); ok(!LXSelect.staging());
    await command("staging on"); await command("1 @ 0"); goToCue(1, 0); await wait(80); ok(!LXSelect.staging(), "GO ends it"); near(level(1), 51, 1, "the cue's level");
  });

  test("flash finds the selected lights and puts them back", async () => {
    pars(2); look(1, { intensity: 30 }); await command("1"); await command("flash"); await wait(60); same(level(1), 255);
    await until(() => level(1) === 0, "it should blink"); same(level(2), dmx(2, "dimmer")[0]);
    await command("flash off"); same([level(1), state(1).intensity], [77, 30]);
    recordCue(1, "", 0); await command("flash"); ok(LXSelect.flashing()); goToCue(0, 0); await wait(60); same([LXSelect.flashing(), level(1)], [false, 77], "GO stops it");
  });
});

T.suite("Effect builder", test => {
  const { PAR, CMY, wait, same, ok, near, patch: patchLights, settle, command, until, light, state, dmx, look } = T;
  const patch = (...l) => { patchLights(...l); State.savedEffects = {}; State.palettes = []; };
  const B = LXEffectBuilder;

  test("steps: turns, fades, groups, wings, directions and an end", () => {
    const b = { ...B.blank("steps"), step: 1, up: 0, stay: 1, down: 0 }, on = (x, t, n = 4) => [...Array(n).keys()].map(i => B.at(x, i, n, t).on);
    same(on(b, 0.5), [1, 0, 0, 0]); same(on(b, 2.5), [0, 0, 1, 0]); same(on(b, 4.5), [1, 0, 0, 0], "round again");
    same(on({ ...b, direction: "backward" }, 0.5), [0, 0, 0, 1]); same(on({ ...b, group: 2 }, 0.5), [1, 1, 0, 0]); same(on({ ...b, wings: true }, 0.5), [1, 0, 0, 1]);
    same([4.5, 5.5, 6.5].map(t => on({ ...b, direction: "bounce" }, t).indexOf(1)), [2, 1, 0], "back again");
    const fade = { ...b, up: 0.5, stay: 0, down: 2 }; near(B.at(fade, 0, 4, 0.25).on, 0.5, 0.01); near(B.at(fade, 0, 4, 1.5).on, 0.5, 0.01, "still fading in the next step");
    same(on({ ...b, runs: 1 }, 4.5), [0, 0, 0, 0]); ok(B.at({ ...b, runs: 1 }, 0, 4, 4.5).done);
    const mixed = [0.5, 1.5, 2.5, 3.5].map(t => on({ ...b, direction: "random" }, t).indexOf(1)); same([...mixed].sort(), [0, 1, 2, 3]);
    const tail = { ...b, up: 0, stay: 0, down: 3, runs: 1 }; near(B.at(tail, 3, 4, 5.5).on, 0.166, 0.02, "the last one still fades out"); ok(!B.at(tail, 3, 4, 5.5).done);
  });

  test("a list, with times to get there and to stay", () => {
    const b = { ...B.blank("actions"), spread: 0, actions: [{ level: 100, time: 1, stay: 1 }, { level: 0, time: 2, stay: 0 }] };
    same([B.length(b, 4), B.at(b, 0, 4, 1.5).to, B.at(b, 0, 4, 1.5).p], [4, 0, 1]); const r = B.at(b, 2, 4, 3); same([r.from, r.to, r.p], [0, 1, 0.5]);
    const s = B.at({ ...b, spread: 100 }, 2, 4, 3.5); same([s.from, s.to], [0, 0], "spread out, light 3 is half way behind");
  });

  test("it plays, and a cue brings it back exactly", async () => {
    patch(PAR, PAR, PAR, PAR); [1, 2, 3, 4].forEach(n => look(n, { intensity: 20, hue: 0, sat: 100, light: 50 }));
    await command("1 thru 4 reverse");
    LXTools.show("builder"); await wait(60);
    document.querySelector('[data-eba="new:steps"]').click(); await wait(30);
    same(B.draft().lights, [4, 3, 2, 1].map(n => String(light(n).id)), "in the order they were selected");
    Object.assign(B.draft().build, { step: 0.4, up: 0, stay: 0.4, down: 0, on: 90, off: 0 });
    B.run(); await wait(120); same([1, 2, 3, 4].map(n => Math.round(state(n).intensity)), [0, 0, 0, 90], "4 goes first");
    await until(() => Math.round(state(3).intensity) === 90, "then 3");
    B.store(); ok(State.savedEffects["My chase"]?.build.step === 0.4);
    recordCue(1, "", 0); stopEffect(true); [1, 2, 3, 4].forEach(n => look(n, { intensity: 0 })); recordCue(2, "", 0); await settle();
    goToCue(1, 0); await wait(80); same(State.effects.length, 0); goToCue(0, 0); await wait(120);
    same([State.effects[0]?.type, State.effects[0]?.options.build?.step], ["builder", 0.4], "the cue's own copy"); same(Math.round(state(4).intensity), 90, "in the same order");
    goToCue(1, 0); await wait(80); same([State.effects.length, state(4).intensity], [0, 0], "and it goes again");
  });

  test("a list of palettes, a wave round where the light is, and an end", async () => {
    patch(CMY, CMY); look(1, { intensity: 100, pan: 100, panf: 0, hue: 0, sat: 100, light: 50 }); look(2, { intensity: 100, pan: 200, panf: 0 });
    State.palettes = [{ name: "Red", category: "Colour", values: { hue: 0, sat: 100, light: 50 } }, { name: "Blue", category: "Colour", values: { hue: 240, sat: 100, light: 50 } }];
    const go = (build, ids = [1, 2]) => startEffect("builder", { name: "T", fixtureMode: "custom", ordered: true, fixtureIds: ids.map(n => String(light(n).id)), speed: 1, build });
    go({ ...B.blank("actions"), spread: 0, actions: [{ use: "Red", time: 0, stay: 0.3 }, { use: "Blue", time: 0, stay: 0.3 }] });
    await wait(100); same(Math.round(state(1).hue), 0); await until(() => Math.round(state(1).hue) === 240, "blue next"); same(state(1).intensity, 100, "a colour leaves the level"); stopEffect(true);
    go({ ...B.blank("wave"), param: "pan", size: 20, time: 0.5 }); let low = 255, high = 0; for (let i = 0; i < 40; i++) { await wait(16); low = Math.min(low, state(1).pan); high = Math.max(high, state(1).pan); }
    near(low, 75, 5, "20% either side of 100"); near(high, 125, 5); stopEffect(false); await wait(500); near(state(1).pan, 100, 1, "back where it was");
    go({ ...B.blank("wave"), runs: 1, time: 0.3 }); await until(() => !State.effects.length, "once round, then it stops");
    go({ ...B.blank("wave"), low: 0, high: 0, entry: 0.6 }); await wait(200); ok(state(1).intensity > 20, "it comes in gradually"); await until(() => state(1).intensity === 0, "then it's all there"); stopEffect(true);
  });
});

T.suite("Show undo, faders and patch", test => {
  const { PAR, CMY, PAR_NO_DIMMER, wait, same, ok, near, patch: patchLights, settle, command, until, light, state, dmx, look } = T;
  const patch = (...l) => { patchLights(...l); State.parked = []; State.savedEffects = {}; State.palettes = []; State.faders = null; LXFaders.data(); LXFaders.refresh(); };
  const pars = n => patch(...Array(n).fill(PAR));
  const level = n => dmx(n, "dimmer")[0];
  const cue = async (number, levels, fade = 0) => { levels.forEach((v, i) => look(i + 1, { intensity: v })); recordCue(number, "", fade); await settle(); };
  const answer = async press => { await until(() => document.querySelector(".lx-ask-back"), "no question was asked"); const back = document.querySelector(".lx-ask-back"), text = back.textContent; if (press) back.querySelector("form").requestSubmit(); else back.querySelector("[data-cancel]").click(); await wait(60); return text; };

  test("undo show brings back a deleted cue, with the live one still live", async () => {
    pars(1); await cue(1, [10]); await cue(2, [20]); await cue(3, [30]); goToCue(2, 0); await settle(); LXHistory.reset();
    State.cues.splice(1, 1); State.currentCue = 1; renderCues(); same(LXHistory.check(), true); same(LXHistory.list(), ["Cue 2 deleted"]);
    await command("undo show"); same(State.cues.map(c => c.number), [1, 2, 3]); same(State.currentCue, 2, "cue 3 is still live"); same(level(1), dmx(1, "dimmer")[0]);
    goToCue(1, 0); await settle(); same(state(1).intensity, 20, "it plays");
    await command("redo show"); same(State.cues.map(c => c.number), [1, 3]); await command("undo show");
    State.groups = [{ name: "Front", members: [1] }]; State.cues[0].name = "Dawn"; LXHistory.check(); same(LXHistory.list().at(-1), "Cue 1 changed; group “Front” added");
    await command("undo show"); same([State.groups.length, State.cues[0].name], [0, "Cue 1"]);
  });

  test("record only keeps just what changed", async () => {
    pars(3); [1, 2, 3].forEach(n => look(n, { hue: 0, sat: 100, light: 50 })); await cue(1, [50, 50, 50]); await cue(2, [70, 70, 70]); goToCue(0, 0); await settle();
    await command("1 @ 90"); await command("record only cue 3 Extra");
    const seen = i => { const m = LXTracking.look(i).fixtureMap; return [1, 2, 3].map(n => m.get(light(n).id).intensity); };
    same(State.cues.map(c => c.name), ["Cue 1", "Cue 2", "Extra"]); same(seen(2), [90, 70, 70], "the rest carries on from cue 2"); same(state(2).intensity, 50, "the stage didn't move");
    goToCue(0, 0); await settle(); await command("2 @ blue"); await command("2 @ 15"); await command("record only colour cue 2"); same(seen(1), [70, 70, 70], "not the level");
    same(LXTracking.look(1).fixtureMap.get(light(2).id).hue, 240); same(LXTracking.look(1).fixtureMap.get(light(1).id).hue, 0);
    goToCue(0, 0); await settle(); await command("record only cue 4"); same(State.cues.length, 3, "nothing changed, nothing recorded");
  });

  test("faders: by themselves, flash times, solo and cue speed", async () => {
    pars(3); State.groups = [{ name: "A", members: [1] }]; const f = LXFaders.data().pages[0];
    f[0] = { type: "group", name: "A", level: 0 }; f[1] = { type: "rate", level: 50 }; [1, 2, 3].forEach(n => look(n, { intensity: n === 3 ? 60 : 0 })); LXFaders.refresh();
    parseCommand("fader 1 at 100 time 0.4"); await wait(200); ok(level(1) > 60 && level(1) < 200, `half way: ${level(1)}`); await until(() => level(1) === 255, "it should arrive");
    await command("fader 1 at 100 time 5"); await command("fader 1 at 0"); await wait(100); same(level(1), 0, "taken over");
    await command("fader 1 flash 0.2 0.2 0.2"); LXFaders.flashFader(1, true); LXFaders.flashFader(1, false); await wait(90); ok(level(1) > 20 && level(1) < 255, `fading up: ${level(1)}`);
    await until(() => level(1) === 255, "all the way"); await until(() => level(1) === 0, "and out by itself");
    await command("fader 1 flash off"); await command("fader 1 solo on"); LXFaders.flashFader(1, true); same([level(1), level(3)], [255, 0], "only light 1"); LXFaders.flashFader(1, false); same([level(1), level(3)], [0, 153], "back");
    LXFaders.setFader(2, 100); same(LXPace.rate(), 400); LXFaders.setFader(2, 0); same(LXPace.rate(), 25); LXFaders.setFader(2, 51); same(LXPace.rate(), 100);
    State.groups = [];
  });

  test("rig: a maximum, your own curve and no grand master", async () => {
    patch(PAR, PAR_NO_DIMMER, PAR); const out = n => LXRig.wire(State.dmx)[getFixtureBaseAddress(light(n)) + (getFixtureDefinition(light(n)).map.dimmer ?? getFixtureDefinition(light(n)).map.r)];
    look(1, { intensity: 100 }); look(2, { intensity: 100, hue: 0, sat: 100, light: 50 }); look(3, { intensity: 100 });
    await command("rig 1 thru 2 max 80"); near(out(1), 204, 1); near(out(2), 204, 1); same(out(3), 255);
    await command("rig 1 max off"); await command("rig 1 curve 0 10 100"); look(1, { intensity: 50 }); near(out(1), 26, 2, "half way is 10%"); look(1, { intensity: 75 }); near(out(1), 140, 3);
    await command("rig 3 master off"); LXFaders.setGrand(50); near(level(3), 255, 0); near(dmx(1, "dimmer")[0], 96, 2); await command("blackout"); await wait(1200); same(level(3), 0, "blackout still works"); await command("blackout"); await wait(1200);
    LXFaders.setGrand(100); await command("rig 1 thru 3 normal"); ok(!light(1).rig && !light(3).rig);
  });

  test("address check, whatever's patched, and it all goes back", async () => {
    pars(1); look(1, { intensity: 40 }); const i = getFixtureBaseAddress(light(1)) + getFixtureDefinition(light(1)).map.dimmer;
    await command(`check address ${i + 1}`); same(State.dmx[i], 255); ok(document.getElementById("lxStrip").textContent.includes("light 1"));
    await command("check next"); same([State.dmx[i], State.dmx[i + 1]], [102, 255]); await command("check off"); same(State.parked.length, 0); ok(!document.getElementById("lxStrip"));
    await command("check address 999/1"); same(LXPatchTools.checking(), null, "no such universe");
    LXTools.show("patch"); await wait(200); same(document.querySelector(`[data-dv="${i + 1}"] span`).textContent, "102", "the grid shows it");
  });

  test("the patch goes out to a spreadsheet and comes back", async () => {
    patch(PAR, CMY); light(1).note = 'Lee 201, "warm"'; light(2).note = "=1+1"; const text = LXPatchTools.toCsv(); ok(text.includes(`"Lee 201, ""warm"""`) && text.includes("'=1+1"), text);
    let r = LXPatchTools.readCsv(text); same([r.add.length, r.change.length, r.wrong.length], [0, 0, 0], "the same file changes nothing");
    r = LXPatchTools.readCsv(`Channel;Type;Address\n1;${PAR};1/300\n7;${PAR};1/400\n8;Nonsense;1/1\n9;${PAR};1/512\n7;${PAR};1/1`);
    same([r.change.map(c => [c.number, c.addr]), r.add.map(a => [a.number, a.addr]), r.wrong.length], [[[1, 300]], [[7, 400]], 3]);
    const p = LXPatchTools.importCsv(`Number,Type,Universe,Address\n1,${PAR},1,300\n7,${PAR},1,400`); const said = await answer(true); await p; ok(said.includes("1 new light"), said);
    same(State.fixtures.map(f => [f.fixtureNumber, f.addr]).filter(([n]) => n !== 2), [[1, 300], [7, 400]]); same(light(1).note, 'Lee 201, "warm"', "no note column, so it's kept");
    await command("7 @ 50"); near(State.dmx[399 + FixtureLibrary[PAR].map.dimmer], 128, 1, "the new light works");
    ok(LXPatchTools.readCsv("a,b\n1,2").error);
  });

  test("a new show from this one has the lights and no cues", async () => {
    pars(2); State.groups = [{ name: "All", members: [1, 2] }]; await cue(1, [50, 50]);
    const t = LXPatchTools.templateOf(LXShowCommands.snapshot()); same([t.fixtures.length, t.groups.length, t.cues.length, t.currentCue, t.zos ?? null], [2, 1, 0, -1, null]);
    const p = LXPatchTools.newFromTemplate(); await answer(false); same(await p, false); same(State.cues.length, 1, "cancel changes nothing");
    State.groups = [];
  });

  test("messages made for an Eos work here, and MIDI is built right", async () => {
    same(LXOsc.midiBytes("note 60 100"), [0x90, 60, 100]); same(LXOsc.midiBytes("note 60 off channel 2"), [0x81, 60, 0]); same(LXOsc.midiBytes("program 5"), [0xc0, 5]); same(LXOsc.midiBytes("cc 7 200"), null);
    pars(3); await command("1 thru 3 @ 0"); await command("1 thru 2 @ 40"); same([1, 2, 3].map(n => state(n).intensity), [40, 40, 0]);
    await cue(5, [10, 10, 10]); goToCue(0, 0); await command("go 5"); same(State.currentCue, 0);
  });

  test("the new Tools pages all draw", async () => {
    pars(4);
    for (const tab of ["builder", "history", "patch"]) { LXTools.show(tab); await wait(60); ok(document.getElementById("toolsBody").textContent.length > 60, `${tab} is empty`); }
    LXTools.show("builder"); await command("1 thru 4"); for (const kind of ["actions", "steps", "wave"]) { document.querySelector(`[data-eba="new:${kind}"]`).click(); await wait(40); ok(document.querySelectorAll("#ebDots i").length === 4, `${kind} has no lights`); }
    document.querySelector('.nav-link[data-page="live"]')?.click();
  });
});
