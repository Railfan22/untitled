T.suite("Pages and a big rig", test => {
  const { PAR, PAR_NO_DIMMER, FRESNEL, TUNGSTEN, UV_WASH, CMY, WHEEL, PROFILE, lib, wait, same, ok, near, patch, pars, settle, command, until, light, state, dmx, levels, rgb, look, set, click, clickWheel, wheel, cues, prefs } = T;

  test("every page opens and shows something", async () => {
    pars(3); cues([10, 20, 30]);
    const blank = [];
    for (const link of document.querySelectorAll(".nav-link[data-page]")) {
      if (link.dataset.page === "qlab") continue; // needs a licence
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
