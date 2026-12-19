T.suite("Cues", test => {
  const { PAR, PAR_NO_DIMMER, FRESNEL, TUNGSTEN, UV_WASH, CMY, WHEEL, PROFILE, lib, wait, same, ok, near, patch, pars, settle, command, until, light, state, dmx, levels, rgb, look, set, click, clickWheel, wheel, cues, prefs } = T;

  // Two cues with no fade: 1 red at full, 2 blue at 40%.
  function twoCues(fade = 0) {
    patch(PAR, PAR);
    look(1, { intensity: 100, hue: 0, sat: 100, light: 50 });
    look(2, { intensity: 60 });
    recordCue(1, "Red", 0);
    look(1, { intensity: 40, hue: 240 });
    recordCue(2, "Blue", fade);
  }
  const go = () => document.getElementById("btnCueGo").click();
  const back = () => document.getElementById("btnCueBack").click();
  const list = () => State.cues.map(c => c.number);
  const live = () => State.cues[State.currentCue]?.number ?? null;
  // Each cue's look, as the lights' levels.
  const looks = () => State.cues.map((c, i) => { const m = window.LXTracking.look(i).fixtureMap; return State.fixtures.map(f => Math.round(m.get(f.id)?.intensity ?? 0)); });

  test("GO and Back play each cue's recorded look", () => {
    twoCues();
    look(1, { intensity: 0 }); look(2, { intensity: 0 });
    State.currentCue = -1;
    go(); same([...dmx(1, "dimmer", "r", "b"), ...dmx(2, "dimmer")], [255, 255, 0, 153], "cue 1");
    go(); same([...dmx(1, "dimmer", "r", "b"), ...dmx(2, "dimmer")], [102, 0, 255, 153], "cue 2 (light 2 tracks on)");
    back(); same([...dmx(1, "dimmer", "r", "b"), ...dmx(2, "dimmer")], [255, 255, 0, 153], "back to cue 1");
  });

  test("GO at the end of the list stays on the last cue", () => {
    twoCues(); State.currentCue = -1;
    go(); go(); go();
    same([State.currentCue, ...dmx(1, "dimmer")], [1, 102]);
  });

  test("a fade runs smoothly to the next look, with no flash or drop on the way", async () => {
    twoCues(500); State.currentCue = -1;
    go();
    const seen = [];
    const watch = setInterval(() => seen.push([...dmx(1, "dimmer"), ...dmx(2, "dimmer")]), 10);
    go();
    await wait(1200);
    clearInterval(watch);
    same([...dmx(1, "dimmer", "r", "b"), ...dmx(2, "dimmer")], [102, 0, 255, 153], "after the fade");
    const levels = seen.map(s => s[0]);
    ok(levels.some(v => v > 110 && v < 245), "it jumped instead of fading");
    ok(levels.every((v, i) => v <= 255 && v >= 102 && (!i || v <= levels[i - 1])), `the fading light jumped about: ${[...new Set(levels)].join(" ")}`);
    ok(seen.every(s => s[1] === 153), "a light that isn't in the fade moved");
  });

  test("deleting a cue doesn't change how the next one looks", () => {
    patch(PAR, PAR);
    look(1, { intensity: 100 }); recordCue(1, "One", 0);
    look(1, { intensity: 50 }); recordCue(2, "Two", 0);
    look(2, { intensity: 20 }); recordCue(3, "Three", 0);
    deleteCue(2);
    goToCue(window.cueIndexOf(3), 0);
    same([...dmx(1, "dimmer"), ...dmx(2, "dimmer")], [128, 51]);
  });

  test("go 2, snap 1, go first, go last", async () => {
    pars(1); cues([10], [20], [30]);
    await command("go 2"); same(levels(), [20]);
    await command("snap 1"); same(levels(), [10]);
    await command("go last"); same(levels(), [30]);
    await command("go first"); same(levels(), [10]);
    await command("go 99"); same(levels(), [10], "a cue that isn't there");
  });

  test("set next, skip and top", async () => {
    pars(1); cues([10], [20], [30], [40]);
    await command("go"); await command("set next 4"); await command("go"); same(live(), 4);
    await command("top"); await command("go"); same(live(), 1, "after top");
    await command("skip"); await command("go"); same(live(), 3, "after skip");
  });

  test("point cues go in between, and everything keeps its place", async () => {
    pars(1); cues([10], [20], [30]);
    look(1, { intensity: 15 }); await command("record cue 1.5 Between");
    same([list(), looks()], [[1, 1.5, 2, 3], [[10], [15], [20], [30]]]);
    same(State.cues[1].name, "Between");
  });

  test("copy, move, rename and delete cues", async () => {
    pars(2); cues([10, 50], [20, 50], [30, 0]);
    await command("copy cue 1 to 9"); same(looks().at(-1), [10, 50], "the copy");
    await command("move cue 3 to 0.5"); same([list(), looks()], [[0.5, 1, 2, 9], [[30, 0], [10, 50], [20, 50], [10, 50]]], "after the move");
    await command("rename cue 2 Big Finish"); same(State.cues[2].name, "Big Finish");
    await command("delete cue 1"); same([list(), looks()], [[0.5, 2, 9], [[30, 0], [20, 50], [10, 50]]], "after the delete");
  });

  test("tracking: a change in cue 2 carries on into cue 3, unless it's cue only", async () => {
    pars(2); cues([10, 10], [20, 10], [20, 30]);
    await command("go 2"); await command("1 @ 77"); await command("update cue 2");
    same(looks(), [[10, 10], [77, 10], [77, 30]]);
    await command("go 2"); await command("1 @ 55"); await command("update cue 2 cue only");
    same(looks(), [[10, 10], [55, 10], [77, 30]], "cue only");
  });

  test("block cue and track cue don't change any look", async () => {
    pars(2); cues([10, 10], [20, 10], [20, 30]); const before = looks();
    await command("block cue 2"); same(looks(), before, "block");
    await command("go 1"); await command("2 @ 90"); await command("update cue 1"); same(looks().slice(1), before.slice(1), "a change in cue 1 stops at the block");
    await command("track cue 2"); same(looks().slice(1), before.slice(1), "track");
  });

  test("re-recording a cue changes that cue and keeps its fade", async () => {
    pars(1); cues([10], [20]); await command("fade 1 2.5");
    look(1, { intensity: 66 }); await command("record cue 1");
    same([looks()[0], State.cues[0].fade], [[66], 2500]);
  });

  test("moving a light after recording doesn't change the cue", () => {
    pars(1); cues([50]); look(1, { intensity: 5 });
    same(looks(), [[50]]); goToCue(0, 0); look(1, { intensity: 5 }); same(looks(), [[50]]);
  });

  test("split fade: down is slower than up", async () => {
    pars(2); cues([0, 100], [100, 0]); goToCue(0, 0);
    await command("cue 2 up 0.2 down 1");
    window.parseCommand("go"); await wait(500);
    ok(levels()[0] === 100, `the light coming up was at ${levels()[0]}%`);
    ok(levels()[1] > 5 && levels()[1] < 95, `the light going down was at ${levels()[1]}%`);
    await settle(); same(levels(), [100, 0]);
  });

  test("delay waits before fading; snap curve jumps", async () => {
    pars(1); cues([0], [100]); goToCue(0, 0);
    await command("cue 2 delay 0.4"); await command("fade 2 0.1");
    window.parseCommand("go"); await wait(200); same(levels(), [0], "during the delay"); await settle(); await wait(300); same(levels(), [100]);
  });

  test("rate 200 plays twice as fast", async () => {
    pars(1); cues([0], [100]); goToCue(0, 0);
    await command("fade 2 1"); await command("cue 2 rate 200");
    window.parseCommand("go"); await wait(700); same(levels(), [100]);
  });

  test("follow and hang go on by themselves", async () => {
    pars(1); cues([10], [20], [30]);
    await command("cue 1 follow 0.2"); await command("cue 2 hang 0.2");
    window.parseCommand("go 1"); await wait(100); same(live(), 1);
    await until(() => live() === 3, "cue 3 never came"); same(levels(), [30]);
  });

  test("Back cancels a follow", async () => {
    pars(1); cues([10], [20], [30]); await command("cue 2 follow 0.3");
    window.parseCommand("go 2"); back(); await wait(600); same(live(), 1);
  });

  test("link jumps back, loop counts, disabled cues are skipped", async () => {
    pars(1); cues([10], [20], [30], [40]);
    await command("cue 3 disable"); await command("cue 2 link 1"); await command("cue 2 loop 2");
    const seen = []; for (let i = 0; i < 7; i++) { go(); seen.push(live()); }
    same(seen, [1, 2, 1, 2, 1, 2, 4]);
  });

  test("a cue's command runs when it goes", async () => {
    pars(2); cues([10, 0]); await command("cue 1 command 2 @ 35"); await command("go"); await settle();
    same(levels(), [10, 35]);
  });

  test("GO during a fade goes on smoothly from where it was", async () => {
    pars(1); cues([0], [100], [20]); goToCue(0, 0);
    await command("fade 2 1"); await command("fade 3 0.5");
    go(); await wait(400); const at = levels()[0]; go(); await wait(30);
    near(levels()[0], at, 12, "just after the second GO");
    await settle(); same(levels(), [20]);
  });

  test("clear programmer and sneak go back to the live cue", async () => {
    pars(2); cues([40, 20]); goToCue(0, 0);
    await prefs({ clearFadeMs: 0 }, async () => {
      await command("1 thru 2 @ full"); await command("clear programmer"); same(levels(), [40, 20], "clear programmer");
      await command("1 @ full"); await command("sneak 0.1"); same(levels(), [40, 20], "sneak");
    });
  });

  test("recall from cue 2, and just its colour", async () => {
    pars(2); cues([{ intensity: 80, hue: 120, sat: 100, light: 50 }, 10], [{ intensity: 30, hue: 240 }, 60]);
    await command("1"); await command("recall from cue 2"); same([levels(), rgb(1)], [[30, 0], [0, 0, 255]]);
    await command("recall from cue 1 colour"); same([levels(), rgb(1)], [[30, 0], [0, 255, 0]], "colour only");
  });

  test("apply to cue 2 thru 3 changes those cues and no others", async () => {
    pars(2); cues([10, 10], [20, 10], [30, 10], [40, 10]); goToCue(0, 0);
    await command("2 @ 75"); await command("apply to cue 2 thru 3");
    same(looks(), [[10, 10], [20, 75], [30, 75], [40, 10]]);
  });

  test("kill takes the lights out and GO starts from the top", async () => {
    pars(1); cues([10], [20]); await command("go"); await command("go"); await command("kill");
    same([levels(), live()], [[0], null]); await command("go"); same(live(), 1);
  });

  test("pause holds a fade where it is, resume finishes it", async () => {
    pars(1); cues([0], [100]); goToCue(0, 0); await command("fade 2 1");
    go(); await wait(450); window.parseCommand("pause"); await wait(60);
    const at = levels()[0]; ok(at > 5 && at < 95, `paused at ${at}%`);
    await wait(300); same(levels()[0], at, "while paused");
    window.parseCommand("resume"); await wait(60); ok(levels()[0] >= at - 2, `resume jumped to ${levels()[0]}%`);
    await settle(); same(levels(), [100]);
  });

  test("a light patched after the cues were recorded isn't disturbed by them", async () => {
    pars(1); cues([10], [20]);
    State.fixtures.push({ id: "new", fixtureNumber: 2, name: PAR, uni: 1, addr: 100 });
    State.fixtureStates.set("new", { intensity: 45 }); updateDMX();
    await command("go"); await command("go"); same(levels(), [20, 45]);
  });

  test("500 random cue edits never change a look that wasn't edited", async () => {
    pars(3); cues([10, 20, 30], [40, 20, 30], [40, 50, 30], [0, 50, 60], [0, 0, 60]);
    let seed = 7; const random = n => (seed = (seed * 48271) % 2147483647) % n;
    const expected = new Map(State.cues.map((c, i) => [c.number, looks()[i]]));
    for (let k = 0; k < 500; k++) {
      const numbers = [...expected.keys()].sort((a, b) => a - b), pick = numbers[random(numbers.length)], free = (random(3000) + 1) / 100;
      const what = random(4);
      if (what === 0 && numbers.length > 2) { deleteCue(pick); expected.delete(pick); }
      else if (what === 1 && !expected.has(free)) { window.parseCommand(`move cue ${pick} to ${free}`); expected.set(free, expected.get(pick)); expected.delete(pick); }
      else if (what === 2 && !expected.has(free) && numbers.length < 30) { window.parseCommand(`copy cue ${pick} to ${free}`); expected.set(free, expected.get(pick)); }
      else if (what === 3 && !expected.has(free) && numbers.length < 30) { const v = [random(101), random(101), random(101)]; v.forEach((x, i) => look(i + 1, { intensity: x })); recordCue(free, "", 0, 0, false); expected.set(free, v); }
      window.renderCues();
      const want = [...expected].sort((a, b) => a[0] - b[0]);
      same([list(), looks()], [want.map(e => e[0]), want.map(e => e[1])], `after edit ${k + 1} (${["delete", "move", "copy", "record"][what]} ${pick} ${free})`);
    }
  });

});
