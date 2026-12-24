T.suite("Pages and a big rig", test => {
  const { PAR, PAR_NO_DIMMER, FRESNEL, TUNGSTEN, UV_WASH, CMY, WHEEL, PROFILE, lib, wait, same, ok, near, patch, pars, settle, command, until, light, state, dmx, levels, rgb, look, set, click, clickWheel, wheel, cues, prefs } = T;

  test("the colour faders follow the wheel straight away", async () => {
    pars(1); await command("1 @ full"); T.wheel(0, 100); await wait(500);
    const faders = () => ["r", "g", "b"].map(k => Number(document.querySelector(`[data-rgbw-input="${k}"]`).value));
    // The quickest of three: another busy app can hold up one go, a slow desk holds up them all.
    // A computer that draws slowly (GitHub's have no graphics card) gets three frames instead.
    let took = Infinity, frames = Infinity;
    for (let go = 0; go < 3; go++) {
      T.wheel(0, 100); await until(() => faders()[1] < 5, "the faders didn't go back to red"); await wait(200);
      T.wheel(120, 100);
      const start = performance.now(); let drawn = 0;
      while (faders()[1] < 250 && performance.now() - start < 1000) { await new Promise(r => requestAnimationFrame(r)); drawn++; }
      took = Math.min(took, performance.now() - start); if (faders()[1] >= 250) frames = Math.min(frames, drawn);
    }
    same(faders(), [0, 255, 0]); ok(took < 120 || frames <= 3, `took ${Math.round(took)} ms, ${frames} frames`);
  });

  test("the fixture list shows each light's number, colour and level, live", async () => {
    pars(2); document.querySelector('.nav-link[data-page="live"]').click(); renderFixtures();
    const row = n => document.querySelectorAll("#fixtureList .fixture-item")[n - 1];
    const read = n => [row(n).querySelector(".fl-n").textContent, row(n).querySelector("em").textContent];
    same(read(2), ["2", "Off"]);
    look(2, { intensity: 40, hue: 0, sat: 100, light: 50 }); LXFixtureList.paint(); // no redraw, as in a fade
    same(read(2), ["2", "40%"]); same(read(1), ["1", "Off"], "the other light");
    await until(() => { LXFixtureList.paint(); return /^rgb\(255,0,0\)$/.test(row(2).querySelector(".fl-now").style.getPropertyValue("--c")); });
  });

  test("every page opens and shows something", async () => {
    pars(3); cues([10, 20, 30]);
    const blank = [];
    for (const link of document.querySelectorAll(".nav-link[data-page]")) {
      link.click(); await wait(60);
      const page = document.getElementById(`page-${link.dataset.page}`);
      if (!page || !page.classList.contains("active") || page.getBoundingClientRect().height < 50 || !page.innerText.trim()) blank.push(link.dataset.page);
    }
    document.querySelector('.nav-link[data-page="live"]')?.click(); await wait(60);
    ok(!blank.length, `didn't open: ${blank.join(", ")}`);
  });

  test("every window opens and closes", async () => {
    const before = window.LXWindows.floating?.().length || 0;
    for (const id of window.LXWindows.list()) { window.LXWindows.open(id); await wait(30); ok(window.LXWindows.floating().includes(id), `${id} didn't open`); window.LXWindows.close(id); }
    await wait(50); same(window.LXWindows.floating().length, before);
  });

  test("300 lights over 5 universes: every one answers, and quickly", async () => {
    patch(...Array.from({ length: 300 }, (_, i) => ({ name: PAR, uni: 1 + Math.floor(i / 60), addr: 1 + (i % 60) * 6 })));
    await command("1 thru 300 @ 0 thru 100");
    const got = levels(); ok(got.every((v, i) => Math.abs(v - i / 299 * 100) <= 1), "levels aren't a straight line from 0 to 100");
    const start = performance.now(); for (let i = 0; i < 50; i++) updateDMX(); const ms = (performance.now() - start) / 50;
    ok(ms < 20, `one DMX frame takes ${ms.toFixed(1)} ms (40 a second need under 25)`);
  });

});
