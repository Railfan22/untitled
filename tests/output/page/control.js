T.suite("Live control and safety", test => {
  const { PAR, PAR_NO_DIMMER, FRESNEL, TUNGSTEN, UV_WASH, CMY, WHEEL, PROFILE, lib, wait, same, ok, near, patch, pars, settle, command, until, light, state, dmx, levels, rgb, look, set, click, clickWheel, wheel, cues, prefs } = T;

  test("lights at the same address on different universes don't clash", async () => {
    patch({ name: PAR, uni: 1, addr: 10 }, { name: PAR, uni: 2, addr: 10 });
    await command("1 @ full"); await command("2 @ 20");
    same([State.dmx[9], State.dmx[512 + 9]], [255, 51]);
  });

  test("blackout turns every light off, and clearing it brings the look back", () => {
    patch(PAR, PAR_NO_DIMMER, TUNGSTEN);
    for (const n of [1, 2, 3]) look(n, { intensity: 100, hue: 0, sat: 100, light: 50, warmWhite: 255 });
    const before = Array.from(State.dmx);
    const button = document.getElementById("btnEmergencyBlackout");
    button.click();
    same([...dmx(1, "dimmer", "r", "g", "b", "w"), ...dmx(2, "r", "g", "b", "w"), ...dmx(3, "dimmer", "warmWhite")], Array(11).fill(0), "in blackout");
    button.click();
    ok(before.every((v, i) => v === State.dmx[i]), "the look changed after blackout was cleared");
  });

  test("a USB dongle that drops out: a warning, then it clears by itself", async () => {
    const RealSocket = window.WebSocket, tier = window.__licenseTier; let page = null;
    const kept = localStorage.getItem("lighting-multi-outputs");
    window.WebSocket = class { static CONNECTING = 0; static OPEN = 1; constructor(url) { this.url = url; this.readyState = 0; if (url.includes("8084")) page = this; setTimeout(() => { this.readyState = 1; this.onopen?.({}); }); } send() {} close() {} addEventListener() {} removeEventListener() {} };
    try {
      window.__licenseTier = "live";
      await until(() => page?.onmessage && page.readyState === 1, "the page never connected to the output service", 6000);
      // Chosen on the Settings page, as you would.
      const choose = async (what, value) => { const el = document.querySelector(`.multi-output-card ${what}`); el.value = value; same(el.value, value, what); el.dispatchEvent(new Event("change")); await wait(20); };
      const saved = () => JSON.parse(localStorage.getItem("lighting-multi-outputs"))[0], output = saved();
      page.onmessage({ data: JSON.stringify({ type: "MULTI_USB_PORTS", ports: [{ path: "/dev/cu.test", manufacturer: "FTDI" }] }) });
      await choose(".multi-protocol", "usb"); await choose(".multi-usb", "/dev/cu.test");
      const tell = more => page.onmessage({ data: JSON.stringify({ type: "MULTI_OUTPUT_STATUS", outputs: [{ id: output.id, protocol: "usb", usbDevice: "/dev/cu.test", enabled: true, connected: true, lostAt: null, error: null, ...more }] }) });
      const strip = () => document.getElementById("lxStrip")?.textContent || "";
      tell({ usbId: { vendorId: "0403", productId: "6001", serialNumber: "S1" } }); same(strip(), ""); same(saved().usbId.serialNumber, "S1", "it remembers which dongle");
      tell({ connected: false, error: "No such file or directory" }); same(strip(), "", "never connected: no alarm");
      tell({ connected: false, lostAt: Date.now() - 5000, error: "unplugged" }); ok(/USB DMX LOST 5 s ago/.test(strip()), strip());
      tell({}); same(strip(), "", "back again");
      page.onmessage({ data: JSON.stringify({ type: "MULTI_USB_PORTS", ports: [] }) }); // unplugged, and another setting changed
      await choose(".multi-rate", "30"); same([saved().usbDevice, saved().usbId?.serialNumber], ["/dev/cu.test", "S1"], "the choice is kept");
      await choose(".multi-protocol", "artnet"); await choose(".multi-target", output.target);
    } finally { window.__licenseTier = tier; window.WebSocket = RealSocket; localStorage.setItem("lighting-multi-outputs", kept); page?.onclose?.({}); }
  });

  test("each universe's levels go to the output service, and only with a licence for live output", async () => {
    const sent = [];
    const RealSocket = window.WebSocket;
    window.WebSocket = class {
      static CONNECTING = 0; static OPEN = 1; static CLOSING = 2; static CLOSED = 3;
      constructor(url) { this.url = url; this.readyState = 0; setTimeout(() => { this.readyState = 1; this.onopen?.({}); }); }
      send(data) { if (this.url.includes("8084")) sent.push(JSON.parse(data)); }
      close() {} addEventListener() {} removeEventListener() {}
    };
    const tier = window.__licenseTier;
    try {
      patch({ name: PAR, uni: 1, addr: 10 }, { name: PAR, uni: 2, addr: 10 });
      await command("1 @ full"); await command("2 @ 20");
      for (let i = 0; i < 40 && !sent.length; i++) await wait(100); // the page reconnects every 1.5 s
      ok(sent.length, "the page never connected to the output service");
      window.__licenseTier = "free"; sent.length = 0;
      await wait(400);
      ok(!sent.some(m => m.type === "MULTI_DMX_UPDATE"), "levels were sent on the Free licence");
      window.__licenseTier = "live";
      await wait(400);
      const frame = sent.filter(m => m.type === "MULTI_DMX_UPDATE").pop();
      ok(frame, "no levels were sent");
      same([frame.universes[1][9], frame.universes[2][9], frame.universes[1].length], [255, 51, 512]);
    } finally { window.__licenseTier = tier; window.WebSocket = RealSocket; }
  });

  const remote = message => window.LXRemote.handler(message);

  test("blackout holds while cues, commands and effects run", async () => {
    pars(2); cues([100, 100], [50, 50]); click("btnEmergencyBlackout");
    goToCue(0, 0); same(levels(), [0, 0], "after a cue"); await command("1 @ full"); same(levels(), [0, 0], "after a command");
    startEffect("pulse", { fixtureMode: "custom", fixtureIds: State.fixtures.map(f => f.id) }); await wait(100); same(levels(), [0, 0], "during an effect");
    window.stopEffect(true); await settle(); click("btnEmergencyBlackout"); ok(levels()[0] > 0, "still dark after blackout was cleared");
  });

  test("emergency white lights everything, and clearing it puts the look back", async () => {
    patch(PAR, FRESNEL, CMY, PAR_NO_DIMMER); look(1, { intensity: 20, hue: 240, sat: 100, light: 50 }); look(3, { cyan: 255 });
    const before = [...State.dmx];
    click("btnEmergencyWhite");
    ok(levels().slice(0, 3).every(v => v === 70), `levels ${levels()}`);
    same([rgb(1), dmx(3, "cyan", "magenta", "yellow")], [[255, 255, 255], [0, 0, 0]], "colours");
    ok(rgb(4).every(v => v > 170), `the par without a dimmer is at ${rgb(4)}`);
    click("btnEmergencyWhite"); ok(before.every((v, i) => v === State.dmx[i]), "the look changed");
  });

  test("phone remote: GO, Back, cue, level, colour, blackout, master and select", async () => {
    pars(2); cues([10, 10], [20, 20], [30, 30]);
    remote({ type: "go" }); same(levels(), [10, 10]); remote({ type: "go" }); remote({ type: "back" }); same(levels(), [10, 10], "back");
    remote({ type: "cue", index: 2 }); same(levels(), [30, 30], "cue");
    remote({ type: "select", id: light(2).id }); remote({ type: "intensity", value: 80 }); await settle(); same(levels(), [30, 80], "intensity");
    remote({ type: "blackout", on: true }); same(levels(), [0, 0], "blackout"); remote({ type: "blackout", on: false }); same(levels(), [30, 80], "blackout off");
    remote({ type: "master", value: 50 }); same(levels(), [15, 40], "master"); remote({ type: "master", value: 100 });
  });

  test("phone remote: a colour on a white light shows the colour", async () => {
    pars(1); remote({ type: "select", mode: "all" }); await command("1 white");
    remote({ type: "colour", hue: 0, sat: 100 }); await settle(); same(rgb(1), [255, 0, 0], "red");
    remote({ type: "colour", hue: 0, sat: 0 }); await settle(); same(dmx(1, "r", "g", "b", "w"), [0, 0, 0, 255], "white");
  });

  test("phone remote: the Move pad and a nudge", async () => {
    patch(CMY, PAR); remote({ type: "select", mode: "all" });
    remote({ type: "position", pan: 1, tilt: 0 }); same(dmx(1, "pan", "panf", "tilt", "tiltf"), [255, 255, 0, 0]);
    remote({ type: "position", pan: 0.5, tilt: 0.5 }); remote({ type: "nudge", dpan: 0.1 }); near(dmx(1, "pan")[0], 153, 1, "pan"); near(dmx(1, "tilt")[0], 128, 1, "tilt");
  });

  test("MIDI: knob, fader, pad and endless encoder", async () => {
    window.LXFaders.setGrand(100); pars(2); const maps = window.LXMidiMap.mappings(), kept = maps.splice(0);
    const send = (...bytes) => window.LXMidiMap.receive(new Uint8Array(bytes));
    const frame = () => wait(120);
    // As when the window is minimised: the screen isn't being redrawn.
    const redraw = window.requestAnimationFrame; const held = []; window.requestAnimationFrame = fn => held.push(fn);
    try {
      maps.push({ id: "a", kind: "cc", channel: 0, number: 1, input: "any", mode: "absolute", action: { type: "lights", lights: "1", attr: "intensity" } },
        { id: "b", kind: "cc", channel: 0, number: 2, input: "any", mode: "absolute", action: { type: "grand" } },
        { id: "c", kind: "note", channel: 0, number: 60, input: "any", mode: "button", action: { type: "command", text: "2 @ full" } },
        { id: "d", kind: "cc", channel: 0, number: 3, input: "any", mode: "relative", action: { type: "lights", lights: "1", attr: "intensity" } },
        { id: "e", kind: "cc", channel: 0, number: 4, input: "any", mode: "absolute", action: { type: "lights", lights: "1", attr: "hue" } });
      send(0xb0, 1, 127); await frame(); same(levels(), [100, 0], "knob up"); send(0xb0, 1, 0); await frame(); same(levels(), [0, 0], "knob down");
      send(0x90, 60, 100); await settle(); same(levels(), [0, 100], "pad");
      send(0xb0, 2, 0); await frame(); same(levels(), [0, 0], "grand master down"); send(0xb0, 2, 127); await frame(); same(levels(), [0, 100]);
      send(0xb0, 3, 10); await frame(); near(levels()[0], 10, 1, "encoder up 10"); send(0xb0, 3, 125); await frame(); near(levels()[0], 7, 1, "encoder down 3");
      send(0xb0, 4, 0); await frame(); same(rgb(1), [255, 0, 0], "colour knob on a white light");
    } finally { window.requestAnimationFrame = redraw; held.forEach(fn => redraw(fn)); maps.splice(0, maps.length, ...kept); }
  });

  test("timecode fires each cue at its time, and locating puts up the right one", () => prefs({ tcSource: "mtc", tcTrigger: true, tcJump: "snap" }, async () => {
    pars(1); cues([10], [20], [30]); [1, 2, 3].forEach((s, i) => window.LXTimecode.setCue(i, s));
    const at = []; for (let t = 0; t <= 3.5; t += 0.1) { window.LXTimecode.feed(t, "mtc", 25); if (at.at(-1) !== State.currentCue) at.push(State.currentCue); }
    same(at, [-1, 0, 1, 2], "playing through"); same(levels(), [30]);
    window.LXTimecode.feed(1.2, "mtc", 25); same(levels(), [10], "located back");
    window.LXTimecode.halt("mtc");
  }));

  test("timecode reads and writes times", () => {
    const tc = window.LXTimecode;
    same([tc.parse("1:02:03:05", 25), tc.parse("2:03"), tc.parse("93.5"), tc.parse("rubbish"), tc.format(3723.2, 25)], [3723.2, 123, 93.5, null, "01:02:03:05"]);
  });

  test("a fog machine left on is cut after its limit, and works again after 0", async () => {
    const fogger = Object.entries(lib).find(([, d]) => typeof d?.map?.fog === "number")?.[0]; ok(fogger, "no fogger in the library");
    await prefs({ fogMaxSec: 1 }, async () => {
      patch(fogger); look(1, { fog: 200 }); same(dmx(1, "fog"), [200]);
      await until(() => dmx(1, "fog")[0] === 0, "the fog was never cut", 3000);
      updateDMX(); same(dmx(1, "fog"), [0], "stays off"); look(1, { fog: 0 }); look(1, { fog: 200 }); same(dmx(1, "fog"), [200], "after going to 0"); look(1, { fog: 0 });
    });
  });

  test("move in black: a dark light gets into place early, a lit one stays put", () => prefs({ mib: true, mibDelayMs: 50, mibTimeMs: 100, mibLog: false }, async () => {
    // It leaves the lights alone in Blind, where the tests otherwise run.
    document.documentElement.dataset.consoleMode = "live";
    patch(CMY, CMY);
    look(1, { intensity: 0, pan: 10 }); look(2, { intensity: 50, pan: 10 }); recordCue(1, "", 0, 0, false);
    look(1, { intensity: 100, pan: 200 }); look(2, { intensity: 50, pan: 200 }); recordCue(2, "", 0, 0, false);
    goToCue(0, 0); await until(() => dmx(1, "pan")[0] === 200, "the dark light never moved");
    same([levels(), dmx(2, "pan")], [[0, 50], [10]]);
    goToCue(1, 0); same([levels(), dmx(1, "pan"), dmx(2, "pan")], [[100, 50], [200], [200]]);
    document.documentElement.dataset.consoleMode = "blind";
  }));

  test("Blind is sent to the output service, and Live again", () => {
    const tier = window.__licenseTier, send = window.__setMultiOutputMode, sent = [];
    window.__licenseTier = "live"; window.__setMultiOutputMode = m => sent.push(m);
    try { click("consoleModeBlind"); click("consoleModeLive"); same(sent.slice(-2), ["BLIND", "LIVE"]); same(window.getConsoleMode(), "LIVE"); }
    finally { window.__setMultiOutputMode = send; window.__licenseTier = tier; window.setConsoleMode("BLIND"); }
  });

});
