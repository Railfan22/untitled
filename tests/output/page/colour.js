T.suite("Colour and intensity", test => {
  const { PAR, PAR_NO_DIMMER, FRESNEL, TUNGSTEN, UV_WASH, CMY, WHEEL, PROFILE, lib, wait, same, ok, near, patch, pars, settle, command, until, light, state, dmx, levels, rgb, look, find, set, click, clickWheel, wheel, cues, prefs } = T;

  test("command line sets intensity on the lights asked for, and no others", async () => {
    patch(PAR, PAR, PAR);
    await command("1 thru 2 @ 50");
    same([dmx(1, "dimmer"), dmx(2, "dimmer"), dmx(3, "dimmer")], [[128], [128], [0]]);
    await command("3 @ full");
    same(dmx(3, "dimmer"), [255]);
  });

  test("a light without a dimmer dims through its colour", () => {
    patch(PAR_NO_DIMMER);
    look(1, { intensity: 50, hue: 0, sat: 100, light: 50 });
    same(dmx(1, "r", "g", "b", "w"), [128, 0, 0, 0]);
  });

  test("a light with a dimmer keeps full colour as it dims", () => {
    patch(PAR);
    look(1, { intensity: 10, hue: 0, sat: 100, light: 50 });
    same(dmx(1, "dimmer", "r", "g", "b"), [26, 255, 0, 0]);
  });

  test("colour wheel: red, green, blue and white come out pure", async () => {
    patch(PAR); await command("1");
    for (const [angle, out, rgbw] of [[0, 100, [255, 0, 0, 0]], [120, 100, [0, 255, 0, 0]], [240, 100, [0, 0, 255, 0]], [0, 0, [0, 0, 0, 255]]]) {
      wheel(angle, out);
      same(dmx(1, "r", "g", "b", "w"), rgbw, `wheel at ${angle}°, ${out}% out`);
    }
  });

  test("colour wheel: white, amber, lime, cyan and UV LEDs don't wash out the pick", async () => {
    patch(PAR, FRESNEL, UV_WASH);
    for (const n of [1, 2, 3]) look(n, { w: 255, amber: 255, lime: 255, cyan: 255, uv: 255 });
    await command("1 thru 3"); wheel(0, 100);
    same(dmx(1, "r", "g", "b", "w"), [255, 0, 0, 0], "par");
    same(dmx(2, "r", "g", "b", "amber", "lime", "cyan"), [255, 0, 0, 0, 0, 0], "fresnel");
    same(dmx(3, "r", "g", "b", "w", "amber", "uv"), [255, 0, 0, 0, 0, 0], "UV wash");
  });

  test("colour wheel: only the selected lights change", async () => {
    patch(PAR, PAR);
    look(2, { hue: 120, sat: 100, light: 50 });
    await command("1"); wheel(240, 100);
    same([dmx(1, "r", "g", "b"), dmx(2, "r", "g", "b")], [[0, 0, 255], [0, 255, 0]]);
  });

  test("colour wheel: the dot lands where you click", async () => {
    patch(PAR); await command("1");
    const at = wheel(50, 60);
    await wait(50);
    const dot = document.getElementById("colourIndicator").getBoundingClientRect();
    const miss = Math.hypot(dot.left + dot.width / 2 - at.clientX, dot.top + dot.height / 2 - at.clientY);
    ok(miss < 2, `the dot is ${miss.toFixed(1)}px away`);
  });

  test("red, green, blue, white and amber faders each reach their own channel", async () => {
    patch(PAR, FRESNEL); await command("1");
    await set('[data-rgbw-input="r"]', 255); await set('[data-rgbw-input="g"]', 0); await set('[data-rgbw-input="b"]', 0); await set('[data-rgbw-input="w"]', 180);
    same(dmx(1, "r", "g", "b", "w"), [255, 0, 0, 180]);
    await command("2");
    await set('input[data-dynamic-control="amber"]', 200);
    same(dmx(2, "amber", "lime"), [200, 0]);
  });

  test("a light with a real colour wheel goes to the right slot, and to open for white", async () => {
    patch(WHEEL);
    const slotAt = value => lib[WHEEL].colourWheel.find(s => value >= s.min && value <= s.max)?.rgb;
    await command("1");
    wheel(0, 100); same(slotAt(dmx(1, "colour")[0]), [1, 0, 0], "red");
    wheel(240, 100); same(slotAt(dmx(1, "colour")[0]), [0, 0, 1], "blue");
    wheel(0, 2); same(slotAt(dmx(1, "colour")[0]), [1, 1, 1], "a click by the centre");
  });

  test("CMY lights: red, cyan and white from the CMY wheel", async () => {
    patch(CMY); await command("1");
    const canvas = await find("#cmyColourGroup canvas");
    // This wheel is turned round: cyan is on the right, red on the left.
    clickWheel(canvas, 180, 100); same(dmx(1, "cyan", "magenta", "yellow"), [0, 255, 255], "red");
    clickWheel(canvas, 0, 100); same(dmx(1, "cyan", "magenta", "yellow"), [255, 0, 0], "cyan");
    clickWheel(canvas, 0, 0); same(dmx(1, "cyan", "magenta", "yellow"), [0, 0, 0], "white");
  });

  test("a mix of RGB and CMY lights all go to the colour picked", async () => {
    patch(PAR, CMY); await command("1 thru 2");
    wheel(0, 100);
    same([dmx(1, "r", "g", "b"), dmx(2, "cyan", "magenta", "yellow")], [[255, 0, 0], [0, 255, 255]], "red");
    wheel(0, 0);
    same([dmx(1, "r", "g", "b", "w"), dmx(2, "cyan", "magenta", "yellow")], [[0, 0, 0, 255], [0, 0, 0]], "white");
  });

  test("the same mix from the CMY wheel", async () => {
    patch(FRESNEL, CMY); look(1, { amber: 255, lime: 255 }); await command("1 thru 2");
    const button = await find('button[data-mode="cmy"]');
    button.click(); await settle();
    try {
      const canvas = document.querySelector("#cmyColourGroup canvas");
      clickWheel(canvas, 180, 100);
      same([dmx(1, "r", "g", "b", "amber", "lime"), dmx(2, "cyan", "magenta", "yellow")], [[255, 0, 0, 0, 0], [0, 255, 255]], "red");
      clickWheel(canvas, 0, 0);
      same([dmx(1, "r", "g", "b"), dmx(2, "cyan", "magenta", "yellow")], [[255, 255, 255], [0, 0, 0]], "white");
    } finally { document.querySelector('button[data-mode="rgb"]')?.click(); await settle(); }
  });

  test("built-in programmes: All off", async () => {
    patch(UV_WASH, "Showtec Performer Profile 700 Q6 (TOUR 13ch)"); await command("2");
    document.querySelector("button[data-tab=custom]").click();
    await set('input[data-dynamic-control="effect"]', 90); await set('input[data-dynamic-control="preset"]', 120);
    same(dmx(2, "effect", "preset"), [90, 120]);
    (await find(".dynamic-group-off")).click();
    same(dmx(2, "effect", "preset"), [0, 0]);
  });

  test("white comes from the white LED: the wheel's centre, half way out, and the edge", async () => {
    patch(PAR); await command("1");
    wheel(0, 0); same(dmx(1, "r", "g", "b", "w"), [0, 0, 0, 255], "centre");
    wheel(0, 50); const [r, g, b, w] = dmx(1, "r", "g", "b", "w");
    same([g, b], [0, 0], "half way"); ok(r > 110 && w > 110, `half way: red ${r}, white ${w}`); near(r + w, 255, 1, "red and white add up");
    wheel(0, 100); same(dmx(1, "r", "g", "b", "w"), [255, 0, 0, 0], "edge");
  });

  test("white LED: typed, phone and palette whites all use it", async () => {
    const white = what => same(dmx(1, "r", "g", "b", "w"), [0, 0, 0, 255], what);
    const start = () => { patch(PAR); look(1, { intensity: 100, hue: 0, sat: 100, light: 50 }); };
    start(); await command("1 white"); white("typed");
    State.selected = new Set([light(1).id]); window.Palettes.record("W", "Colour");
    look(1, { hue: 120, sat: 100, light: 50 }); window.Palettes.apply("W"); await settle(); white("palette");
    start(); State.selected = new Set([light(1).id]); window.applyColour({ hue: 0, sat: 0 }); await settle(); white("phone");
  });

  test("white LED: a light without one still mixes white from red, green and blue", async () => {
    patch(FRESNEL); await command("1"); wheel(0, 0);
    same(dmx(1, "r", "g", "b"), [255, 255, 255]);
  });

  test("white LED: a light with no dimmer dims it too, and blackout cuts it", async () => {
    patch(PAR_NO_DIMMER); await command("1 @ 50 white"); same(dmx(1, "r", "g", "b", "w"), [0, 0, 0, 128]);
    State.blackout = true; updateDMX(); same(dmx(1, "w"), [0]); State.blackout = false;
  });

  test("white LED: the faders show it, and moving one leaves the others alone", async () => {
    patch(PAR, PAR); await command("1 thru 2"); wheel(0, 50);
    const was = dmx(1, "r", "g", "b", "w");
    const shown = await find('[data-rgbw-input="w"]'); await until(() => Number(shown.value) === was[3], "the White fader doesn't show the level");
    await set('[data-rgbw-input="w"]', 40);
    for (const n of [1, 2]) same(dmx(n, "r", "g", "b", "w"), [was[0], 0, 0, 40], `light ${n}, white moved`);
    wheel(0, 50); await wait(100); await set('[data-rgbw-input="g"]', 90);
    for (const n of [1, 2]) { const now = dmx(n, "r", "g", "b", "w"); near(now[0], was[0], 1, "red"); near(now[1], 90, 1, "green"); same(now.slice(2), [0, was[3]], `light ${n}, green moved`); }
  });

  test("white LED: cues and looks from before keep their levels, and fade smoothly to new ones", async () => {
    patch(PAR); look(1, { intensity: 100, hue: 0, sat: 0, light: 100, w: 0 }); recordCue(1, "", 0, 0, false);
    await command("1 white"); recordCue(2, "", 400, 0, false);
    goToCue(0, 0); same(dmx(1, "r", "g", "b", "w"), [255, 255, 255, 0], "old cue");
    goToCue(1, 400); let middle = 0;
    for (let i = 0; i < 100 && State.fading != null; i++) { const [r, , , w] = dmx(1, "r", "g", "b", "w"); near(r + w, 255, 1, "brightness in the fade"); if (r > 20 && w > 20) middle++; await wait(10); }
    ok(middle > 0, "it jumped"); await settle(); same(dmx(1, "r", "g", "b", "w"), [0, 0, 0, 255], "new cue");
    goToCue(0, 0); same(dmx(1, "r", "g", "b", "w"), [255, 255, 255, 0], "back to the old cue");
  });

  test("white LED: highlight and effects put an older look back exactly", async () => {
    patch(PAR); look(1, { intensity: 100, hue: 30, sat: 60, light: 80, w: 20 }); const was = dmx(1, "r", "g", "b", "w");
    await command("1"); await command("highlight"); same(dmx(1, "r", "g", "b", "w"), [0, 0, 0, 255], "highlighted");
    await command("highlight off"); await wait(300); await settle(); same(dmx(1, "r", "g", "b", "w"), was, "after highlight");
    startEffect("lightning", { fixtureMode: "custom", fixtureIds: [light(1).id], speed: 5 }); await wait(200);
    window.stopEffect(); await settle(); same(dmx(1, "r", "g", "b", "w"), was, "after an effect");
  });

  /*MORE*/
});
