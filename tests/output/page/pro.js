// The professional extras: the real rig, gels, cue parts, manual crossfade,
// show lock, timed events, pixel maps, OSC, photos and other shows.
T.suite("Rig, parts and pixels", test => {
  const { PAR, CMY, PAR_NO_DIMMER, wait, same, ok, near, patch: patchLights, settle, command, until, light, state, dmx, look, cues } = T;
  const patch = (...l) => { patchLights(...l); State.timedEvents = []; State.pixelMaps = []; State.lampControl = {}; };
  const pars = n => patch(...Array(n).fill(PAR));
  // What really leaves for the light.
  const out = (n, ...channels) => { const w = LXRig.wire(State.dmx), base = getFixtureBaseAddress(light(n)), map = getFixtureDefinition(light(n)).map; return channels.map(c => w[base + map[c]]); };
  const answer = async (values, press = "submit") => {
    await until(() => document.querySelector(".lx-ask-back"), "no question was asked");
    const back = document.querySelector(".lx-ask-back");
    values.forEach((v, i) => { if (v != null) back.querySelector(`[data-i="${i}"]`).value = v; });
    if (press === "submit") back.querySelector("form").requestSubmit(); else back.querySelector("[data-cancel]").click();
    await wait(60);
  };

  test("flip, swap and limits change what's sent, not the show", async () => {
    patch(CMY, CMY);
    look(1, { pan: 40, tilt: 200, panf: 0, tiltf: 0 }); look(2, { pan: 40, tilt: 200 });
    const show = dmx(1, "pan", "tilt"), before = State.dmx.slice();
    ok(LXRig.wire(State.dmx) === State.dmx, "with nothing set the levels should go out untouched");
    await command("rig 1 flip pan");
    near(out(1, "pan")[0], 255 - show[0], 1, "flipped pan"); same(out(1, "tilt"), [show[1]]);
    same(out(2, "pan", "tilt"), dmx(2, "pan", "tilt"), "light 2");
    same(dmx(1, "pan", "tilt"), show, "the show's own position");
    await command("rig 1 flip pan"); same(out(1, "pan"), [show[0]], "flipped twice");
    // The buttons on Tools, Rig: no light named, so the selected ones.
    await command("1"); await command("rig flip pan");
    near(out(1, "pan")[0], 255 - show[0], 1, "flipped by the button");
    await command("rig flip pan"); same(out(1, "pan"), [show[0]], "the button again");
    await command("rig flip tilt"); near(out(1, "tilt")[0], 255 - show[1], 1, "tilt flipped by the button");
    await command("rig flip tilt");
    await command("rig 1 swap"); near(out(1, "pan")[0], show[1], 1, "swapped pan"); near(out(1, "tilt")[0], show[0], 1, "swapped tilt");
    await command("rig 1 normal"); ok(!light(1).rig, "normal should clear it");
    await command("rig 1 tilt 20 thru 60");
    near(out(1, "tilt")[0], 153, 1, "tilt held at its limit");
    near(LXRig.limited(State.dmx)[getFixtureBaseAddress(light(1)) + getFixtureDefinition(light(1)).map.tilt], 153, 1, "the visualiser sees the limit");
    same([...State.dmx], [...before], "the show's DMX");
    await command("rig 1 tilt off"); same(out(1, "tilt"), [show[1]]);
  });

  test("colour temperature: buttons for the light's own whites", async () => {
    const def = { type: "rgb", channels: 5, map: { dimmer: 0, r: 1, g: 2, b: 3, cto: 4 }, temperatures: [{ kelvin: 2700, dmx: 20, min: 11, max: 30 }, { kelvin: 5600, dmx: 160, min: 151, max: 170 }] };
    FixtureLibrary["Test White"] = def;
    try {
      patch("Test White", "Test White", PAR); await command("1 thru 3"); await wait(150);
      const button = k => document.querySelector(`#dynamicControlsColour [data-kelvin="${k}"]`);
      await until(() => button(0), `no buttons: ${document.getElementById("dynamicControlsColour").textContent.slice(0, 80)}`); ok(button(0).classList.contains("on"), "Off should be lit to start with"); ok(!document.getElementById("dynamic-cto"), "no nameless slider as well");
      button(5600).click(); same([dmx(1, "cto"), dmx(2, "cto")], [[160], [160]]); ok(button(5600).classList.contains("on"), "5600K lit");
      state(1).cto = 25; await command("1"); await wait(150); ok(button(2700).classList.contains("on"), "anywhere in its range counts");
      button(0).click(); same([dmx(1, "cto"), dmx(2, "cto")], [[0], [160]], "only the selected light");
      await command("3"); await wait(150); ok(!button(0), "a light without it has no buttons");
    } finally { delete FixtureLibrary["Test White"]; }
  });

  test("dimmer curves, with and without a dimmer channel", async () => {
    patch(PAR, PAR_NO_DIMMER);
    await command("rig 1 thru 2 curve soft");
    look(1, { intensity: 50 }); look(2, { intensity: 50, hue: 0, sat: 100, light: 50 });
    near(out(1, "dimmer")[0], 64, 2, "half on a soft curve"); near(dmx(1, "dimmer")[0], 128, 1, "the show's level");
    ok(out(2, "r")[0] < dmx(2, "r")[0] * 0.7, "no dimmer: its colours should come down");
    look(1, { intensity: 100 }); same(out(1, "dimmer"), [255], "full stays full"); look(1, { intensity: 0 }); same(out(1, "dimmer"), [0], "off stays off");
  });

  test("preheat only warms lights the next cue brings up", async () => {
    pars(2); cues([0, 0], [100, 0]);
    await command("rig 1 thru 2 preheat 5"); await command("cue 1"); goToCue(0); await settle(); LXRig.findWarm();
    near(out(1, "dimmer")[0], 13, 1, "light 1 is next, so it's warm"); same(out(2, "dimmer"), [0], "light 2 stays off");
    State.blackout = true; same(out(1, "dimmer"), [0], "blackout is dark"); State.blackout = false;
  });

  test("lamp and reset send the channel you set, then let go", async () => {
    patch(CMY);
    const base = getFixtureBaseAddress(light(1));
    await command("lamp on 1"); same([...LXRig.wire(State.dmx)], [...State.dmx], "nothing's sent before it's set up");
    State.lampControl = { [light(1).name]: { on: { channel: 3, value: 140, seconds: 0.3 }, reset: { channel: 3, value: 200, seconds: 0.3 } } };
    window.parseCommand("lamp on 1"); await wait(30);
    same(LXRig.wire(State.dmx)[base + 2], 140); await wait(400); same(LXRig.wire(State.dmx)[base + 2], State.dmx[base + 2], "it lets go");
    window.parseCommand("lamp reset 1"); await answer([], "cancel"); same(LXRig.wire(State.dmx)[base + 2], State.dmx[base + 2], "cancelled");
  });

  test("gels by number, and every one in the list has a colour", async () => {
    pars(3);
    await command("1 thru 2 rosco 26");
    const [r, g, b] = T.rgb(1); look(1, { intensity: 100 }); ok(T.rgb(1)[0] > T.rgb(1)[1] * 2, `Rosco 26 is a red: ${T.rgb(1)}`);
    await command("3"); await command("L201"); ok(state(3).hue > 180 && state(3).hue < 260, `Lee 201 is a blue: ${state(3).hue}`);
    ok(LXGels.all().length > 400 && LXGels.all().every(x => /^[0-9A-F]{6}$/i.test(x.hex) && x.name), "a gel without a name or colour");
    ok(LXGels.search("l201").some(x => x.number === "201"), "search");
  });

  test("a cue part takes its own time and lands on the cue's look", async () => {
    pars(4); cues([0, 0, 0, 0], [100, 100, 100, 100]);
    State.cues[1].fade = 200;
    await command("cue 2 part 2 = 3 thru 4"); await command("cue 2 part 2 time 0.8 delay 0.2"); await command("cue 2 part 2 name Cyc");
    same([State.cues[1].parts.length, State.cues[1].parts[0].fade, State.cues[1].parts[0].delay, State.cues[1].parts[0].name], [1, 800, 200, "Cyc"], "part 2");
    goToCue(0); await settle(); goNextCue();
    await wait(420);
    same(dmx(1, "dimmer"), [255], "the rest is there"); ok(dmx(3, "dimmer")[0] < 150, `part 2 should still be on its way: ${dmx(3, "dimmer")}`);
    await settle(); await until(() => dmx(3, "dimmer")[0] === 255, "part 2 never got there"); await settle(); same(T.levels(), [100, 100, 100, 100]);
    await command("cue 2 part 3 = 4"); same(State.cues[1].parts.map(p => p.lights), [["test-3"], ["test-4"]], "a light is in one part");
    const saved = JSON.parse(JSON.stringify(LXShowCommands.snapshot())); ok(saved.cues[1].parts?.length === 2, "parts are saved with the show");
    await command("delete cue 2 part 2"); await command("delete cue 2 part 3"); ok(!State.cues[1].parts, "both parts gone");
  });

  test("record cue 5 part 2 keeps the rest of the cue", async () => {
    pars(3); cues([50, 50, 50]); goToCue(0); await settle();
    await command("3 at 90"); await command("1 at 10"); await command("3"); await command("record cue 1 part 2");
    const l = LXTracking.look(0).fixtureMap;
    same([1, 2, 3].map(n => Math.round(l.get(`test-${n}`).intensity)), [50, 50, 90], "only the selected light is recorded");
    same(State.cues[0].parts[0].lights, ["test-3"]); same(State.cues.length, 1);
  });

  test("a manual crossfade follows the fader both ways, and GO finishes it once", async () => {
    pars(1); cues([0], [100], [40]); goToCue(0); await settle();
    LXManual.move(0); LXManual.move(0.5); await wait(120);
    near(T.levels()[0], 50, 2, "half way"); LXManual.move(0.25); await wait(120); near(T.levels()[0], 25, 2, "back down");
    LXManual.move(1); await until(() => State.fading == null && T.levels()[0] === 100, "it didn't finish"); same(State.currentCue, 1);
    LXManual.move(0.6); await wait(80); same(State.currentCue, 1, "it must come back to the bottom first");
    LXManual.move(0); State.cues[2].fade = 400; State.cues[2].macro = "master 90"; let ran = 0; const parse = window.parseCommand; window.parseCommand = function (t) { if (t === "master 90") ran++; return parse.apply(this, arguments); };
    try {
      LXManual.move(0.5); await wait(100); near(T.levels()[0] / (LXFaders.grand() || 1), 70, 3, "half way to 40");
      goNextCue(); await until(() => State.fading == null, "GO didn't finish it"); await settle();
      same(State.currentCue, 2, "GO finishes this cue"); ok(ran <= 1, `its command ran ${ran} times`);
    } finally { window.parseCommand = parse; LXFaders.setGrand(100); LXManual.move(0); }
  });

  test("the lock stops changes but not GO, cues or blackout", async () => {
    pars(2); cues([20, 0], [80, 0]); goToCue(0); await settle();
    LXLock.set(true);
    try {
      const at = selector => { const e = new Event("click"); Object.defineProperty(e, "target", { value: document.querySelector(selector) }); return LXLock.blocks(e); };
      ok(!at("#btnCueGo") && !at("#btnCueBack") && !at("#lxLockBtn") && !at(".nav-link"), "GO, Back, the lock and pages should work"); ok(at("#btnRecordCue"), "Record should be stopped");
      ok(LXLock.allows("go") && LXLock.allows("blackout") && !LXLock.allows("master") && !LXLock.allows("fader"), "what MIDI may do");
      LXRemote.handler(JSON.stringify({ type: "master", value: 10 })); LXRemote.handler({ type: "master", value: 10 }); await wait(50); same(LXFaders.grand(), 1, "the phone moved the master");
      document.getElementById("btnCueGo").click(); await settle(); same(T.levels()[0], 80, "GO");
    } finally { LXLock.set(false); }
    window.parseCommand("lock"); await answer([null, "1234"]); ok(LXLock.on(), "it didn't lock");
    LXLock.unlock(); await answer(["9"]); ok(LXLock.on(), "the wrong PIN opened it");
    LXLock.unlock(); await answer(["1234"]); ok(!LXLock.on(), "the right PIN didn't");
  });

  test("while the screens are covered nothing here can be touched, but GO from outside works", async () => {
    pars(2); cues([20, 0], [80, 0]); goToCue(0); await settle();
    LXLock.cover(true);
    try {
      const at = selector => { const e = new Event("click"); Object.defineProperty(e, "target", { value: document.querySelector(selector) }); return LXLock.blocks(e); };
      ok(at("#btnCueGo") && at("#lxLockBtn") && at(".nav-link"), "even GO should be stopped here");
      ok(LXLock.on() && LXLock.allows("go") && !LXLock.allows("master"), "what MIDI and the phone may do");
      document.getElementById("btnCueGo").click(); await settle(); same(T.levels()[0], 80, "GO from a MIDI button");
    } finally { LXLock.cover(false); }
    ok(!LXLock.on() && LXLock.allows("master"), "it didn't let go");
    // The phone is told, and can open either lock; typing "unlock" on it can't.
    LXLock.set(true, { pin: "77" }); LXRemote.handler({ type: "hello" }); same(LXRemote.published.locked, true, "the phone should know");
    LXRemote.handler({ type: "cmd", text: "unlock" }); await wait(50); ok(LXLock.on() && !document.querySelector(".lx-ask-back"), "a typed unlock got through");
    LXRemote.handler({ type: "unlock" }); same([LXLock.on(), LXRemote.published.locked], [false, false], "unlocked from the phone");
  });

  test("timed events run once, on their day, and never late", async () => {
    pars(1); const E = LXEvents, day = (h, m, d = 21) => new Date(2026, 11, d, h, m, 5); // the 21st is a Monday
    same(["18:30", "6:30pm", "12am", "7pm", "25:00", "50"].map(E.clock), ["18:30", "18:30", "00:00", "19:00", null, null], "times");
    await command("at 18:30 mon fri 1 at 40"); same(State.timedEvents.map(e => [e.time, e.days, e.command]), [["18:30", [1, 5], "1 at 40"]], "the event");
    delete State.timedEvents[0].ran;
    same(E.check(day(18, 29)), 0); same(E.check(day(18, 40)), 0, "ten minutes late"); same(E.check(day(18, 30, 22)), 0, "a Tuesday");
    same(E.check(day(18, 30)), 1); same(E.check(day(18, 30)), 0, "twice"); await settle(); same(T.levels(), [40]);
    await command("1 at 60"); same(T.levels(), [60], "at still sets levels");
  });

  test("a pixel map plays over the lights and leaves them as they were", async () => {
    pars(4); look(1, { intensity: 30 });
    State.selected = new Set(State.fixtures.map(f => f.id));
    const map = LXPixels.add("lights"); same([map.w, map.h, map.lights], [4, 1, "1, 2, 3, 4"], "the new map");
    map.content = { type: "chase", colour: "#ff0000" }; map.speed = 0.1;
    window.parseCommand("pixels 1 go 0"); await wait(120);
    same(dmx(1, "dimmer", "r", "g"), [255, 255, 0], "the lit pixel"); same(dmx(2, "dimmer"), [0], "the others are dark");
    same(state(1).intensity, 30, "the show's own level");
    window.parseCommand("pixels 1 stop 0"); await until(() => !LXPixels.running().length, "still running"); await settle(); same(T.levels(), [30, 0, 0, 0]);
  });

  test("LED tape for the 3D view: each pixel's channel, in the picture's order", async () => {
    const kept = State.pixelMaps;
    try {
      State.pixelMaps = [{ number: 1, name: "Tape", kind: "strip", w: 3, h: 2, snake: true, universe: 2, address: 1, order: "GRB", content: { type: "rainbow" }, speed: 1, level: 100 }];
      const { key, list } = LXPixels.tapes();
      same(list().map(t => [t.number, t.w, t.h, t.order, t.cells]), [[1, 3, 2, "GRB", [512, 515, 518, 527, 524, 521]]]);
      State.pixelMaps[0].address = 4;
      ok(LXPixels.tapes().key !== key, "a new address is sent on");
    } finally { State.pixelMaps = kept; }
  });
  test("LED tape: its channels, blackout, and both outputs", async () => {
    pars(1); const map = LXPixels.add("strip");
    Object.assign(map, { w: 3, h: 2, snake: true, universe: 2, address: 505, order: "GRB", content: { type: "chase", colour: "#ff0000" }, speed: 0.1 });
    same(LXPixels.places(map).map(p => [Math.floor(p / 512) + 1, p % 512 + 1]), [[2, 505], [2, 508], [3, 1], [3, 4], [3, 7], [3, 10]], "a pixel never splits over two universes");
    same(LXPixels.channels(), [[2, 504, 6], [3, 0, 12]], "channels to send");
    window.parseCommand("pixels 1 go 0"); await wait(120);
    same([...State.dmx.slice(512 + 504, 512 + 508)], [0, 255, 0, 0], "green, red, blue");
    State.blackout = true; await wait(80); same(State.dmx[512 + 505], 0, "blackout"); State.blackout = false;
    window.parseCommand("pixels stop 0"); await until(() => !LXPixels.running().length, "still running"); await settle(); same(State.dmx[512 + 505], 0, "off");
  });

  test("every pattern draws, in range", () => {
    for (const type of ["rainbow", "wave", "fire", "sparkle", "chase", "text"]) {
      const map = { number: 99, w: 8, h: 5, content: { type, colour: "#40ff80", text: "HI" } };
      const seen = [0, 1.3, 2.6, 4].map(t => LXPixels.frame(map, t));
      ok(seen.every(d => d.length === 120 && d.every(v => v >= 0 && v <= 1)), `${type} is out of range`); ok(seen.some(d => d.some(v => v > 0.3)), `${type} is dark`); ok(seen[0].join() !== seen[2].join(), `${type} doesn't move`);
    }
  });

  test("OSC messages are read as typed", () => {
    same(LXOsc.parse('192.168.1.20:8000 /scene 3 0.5 "two words"'), { host: "192.168.1.20", port: 8000, address: "/scene", args: [{ i: 3 }, { f: 0.5 }, "two words"] }, "osc");
    same(LXOsc.parse("/go").address, "/go"); same(LXOsc.parse("rubbish"), null);
  });

  test("a photo is kept with its cue and saved", async () => {
    pars(1); cues([50]); const picture = document.createElement("canvas"); picture.width = 800; picture.height = 450; picture.getContext("2d").fillRect(0, 0, 9, 9);
    LXCuePhotos.fromFile(State.cues[0], await new Promise(done => picture.toBlob(done))); await until(() => State.cues[0].photo, "no photo");
    ok(/^data:image\/jpeg/.test(State.cues[0].photo) && State.cues[0].photo.length < 60000, "a small JPEG");
    goToCue(0); await settle(); await command("update cue 1"); ok(State.cues[0].photo, "updating the cue lost its photo");
    ok(JSON.stringify(LXShowCommands.snapshot()).includes("data:image/jpeg"), "it isn't saved"); ok(!JSON.stringify(LXRemote.published || {}).includes("data:image"), "it's being sent to the phone");
    await command("photo cue 1 off"); ok(!State.cues[0].photo, "not removed");
  });

  test("comparing two copies of a show finds just what changed", async () => {
    pars(3); cues([50, 0, 0], [100, 0, 0]); State.groups = [{ name: "Front", members: ["test-1"] }];
    const then = JSON.parse(JSON.stringify(LXShowCommands.snapshot())), now = () => JSON.parse(JSON.stringify(LXShowCommands.snapshot()));
    same(LXOtherShow.compare(then, now()), [], "nothing's changed");
    goToCue(0); await settle(); await command("2 at 70"); await command("update cue 1"); State.cues[1].fade = 3000; look(1, { intensity: 10 }); recordCue(3, "New", 0, 0, false); State.groups[0].members.push("test-2");
    const d = LXOtherShow.compare(then, now()), find = what => d.find(x => x.what.startsWith(what));
    ok(/intensity of light 2\b/.test(find("Cue 1")?.detail), `cue 1: ${JSON.stringify(d)}`); ok(/fade 0 → 3 s/.test(find("Cue 2")?.detail), `cue 2: ${JSON.stringify(find("Cue 2"))}`);
    same([find("Cue 3").kind, find("Front").kind], ["added", "changed"]);
  });

  test("importing cues matches lights by number, and undo puts it all back", async () => {
    pars(3); cues([0, 80, 0]); State.groups = [{ name: "Back", members: ["test-2"] }]; State.cues[0].parts = [{ number: 2, name: "", lights: ["test-2"], fade: 4000, delay: 0 }];
    // The same show with other ids, as a different file has.
    const other = JSON.parse(JSON.stringify(LXShowCommands.snapshot()).replaceAll("test-", "other-"));
    pars(2); cues([10, 20], [30, 40]); goToCue(1); await settle();
    const before = [0, 1].map(i => JSON.stringify([...LXTracking.look(i).fixtureMap].map(([id, s]) => [id, s.intensity])));
    same(LXOtherShow.bring(other, { cues: [1], groups: ["Back"] }, "after"), { groups: 1, cues: 1 }, "count");
    same(State.cues.map(c => Number(c.number)), [1, 2, 3]); same([1, 2].map(n => LXTracking.look(2).fixtureMap.get(`test-${n}`).intensity), [0, 80], "the imported look");
    same(State.cues[2].parts[0].lights, ["test-2"], "its parts"); same(State.groups[0].members, ["test-2"], "its group"); same(State.currentCue, 1, "the live cue");
    same([0, 1].map(i => JSON.stringify([...LXTracking.look(i).fixtureMap].map(([id, s]) => [id, s.intensity]))), before, "your own cues");
    LXOtherShow.undo(); same([State.cues.length, State.groups.length], [2, 0], "undone");
  });

  test("Tools: the menu opens each one, long ones scroll, and Rig picks lights", async () => {
    patch(PAR, PAR, PAR); State.groups = [{ id: "g1", name: "Pair", members: ["test-1", "test-3"] }];
    LXTools.show("rig"); await wait(60);
    const body = document.getElementById("toolsBody"), panel = body.closest(".panel"), numbers = () => State.fixtures.filter(f => State.selected.has(f.id)).map(f => Number(f.fixtureNumber));
    ok(body.getBoundingClientRect().bottom <= panel.getBoundingClientRect().bottom + 1, "the tool runs off the bottom of the page");
    const tall = document.createElement("div"); tall.style.height = "3000px"; body.append(tall); body.scrollTop = 99999; ok(body.scrollTop > 1000, "it doesn't scroll"); tall.remove();
    const put = async (id, v) => { const el = document.getElementById(id); el.value = v; el.dispatchEvent(new Event("change", { bubbles: true })); await wait(60); };
    await put("rigLights", "1, 2"); same(numbers(), [1, 2]); await put("rigLights", "2 thru 3"); same(numbers(), [2, 3]);
    await put("rigGroup", "Pair"); same(numbers(), [1, 3], "a group"); await put("rigLights", ""); same(numbers(), [], "emptied");
    for (const b of [...document.querySelectorAll("#toolsMenu [data-tab]")]) { document.querySelector(`#toolsMenu [data-tab="${b.dataset.tab}"]`).click(); same(LXTools.tab(), b.dataset.tab); ok(document.querySelector("#toolsHead h3").textContent.length > 2, `${b.dataset.tab} has no title`); }
    LXTools.show("macros"); document.querySelector("#toolsHead [data-help]").click(); ok(document.querySelector("#toolsHead .tl-help"), "the help didn't open");
    document.querySelector('.nav-link[data-page="live"]')?.click();
  });
  test("every new Tools tab and window opens", async () => {
    patch(CMY, PAR); State.selected = new Set(["test-1", "test-2"]); LXPixels.add("lights"); LXPixels.add("strip"); LXEvents.add("18:30", "macro 1", [1]);
    for (const tab of ["rig", "pixels", "events", "osc", "shows"]) { LXTools.show(tab); await wait(60); ok(document.getElementById("toolsBody").textContent.length > 80, `${tab} is empty`); }
    for (const id of ["gels", "photos", "manual"]) { LXWindows.open(id); await wait(60); ok(LXWindows.floating().includes(id), `${id} didn't open`); LXWindows.close(id); }
    document.querySelector('.nav-link[data-page="live"]')?.click();
  });
});
