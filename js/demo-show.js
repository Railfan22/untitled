"use strict";

/*
 * The demo show: a band on a stage, 20 lights and eight cues, for seeing what
 * Light Spark does without owning a light. Start screen, app menu, Help, or
 * "demo" on the command line.
 *
 * It's an ordinary show (change it, save it under a name of your own), built
 * here rather than kept as a file so it can never go out of date with the
 * fixture library or the visualiser.
 *
 * Practice shows (this and the First steps guide, js/first-steps.js) are kept
 * away from your own work: the console goes to BLIND so nothing reaches real
 * lights, and autosave and the visualiser's remembered stage are left alone
 * until the show is saved under a name.
 */
(function () {
  if (window.LXDemo) return;
  const S = () => window.State;
  const say = (message, level = "ok") => window.log?.(message, level);

  // ------------------------------------------------------ practice shows

  let practising = false;
  const layoutSeparate = () => window.LXPrefs?.get?.("vizInShow") === "separate";

  // Opens a practice show. False if you decided to keep the show that's open.
  async function openPractice(show, name) {
    const shows = window.LXShowCommands;
    if (shows.isDirty() && !(await window.LXAsk(`Open ${name}?`, [], { ok: "Open without saving", safe: true, message: `${shows.name() ? `“${shows.name()}”` : "The show you have open"} has changes that haven't been saved — they'll be lost. Cancel and press Save first to keep them.` }))) return false;
    if (window.getConsoleMode?.() === "LIVE") {
      // Only for now: the next start is in the mode you chose yourself.
      let mode = null;
      try { mode = localStorage.getItem("consoleMode"); } catch (_) {}
      window.setConsoleMode("BLIND");
      try { if (mode == null) localStorage.removeItem("consoleMode"); else localStorage.setItem("consoleMode", mode); } catch (_) {}
      say(`Switched to BLIND: ${name} isn't sent to real lights. Press LIVE when you're back on your own show.`, "info");
    }
    practising = true;
    shows.openBuiltIn({ ...show, practice: true });
    // Visualiser files kept apart from shows: the practice stage still has to be seen.
    if (layoutSeparate()) window.LXVisualizer?.fromShow(show.visualizer);
    return true;
  }
  function leave() {
    if (!practising) return;
    practising = false;
    let own = null;
    if (layoutSeparate() && !window.LXShowCommands.current()) try { own = JSON.parse(localStorage.getItem("lighting-visualizer-layout") || "null"); } catch (_) {}
    window.LXVisualizer?.fromShow(own || window.LXVisualizer.toShow());
  }
  document.addEventListener("lx-show-loaded", e => { if (!e.detail?.practice) leave(); });
  window.addEventListener("lx-show-file", e => { if (e.detail?.path) leave(); });

  // ------------------------------------------------------------- the rig

  const PAR = "Showtec Compact Par 18 Q4 (6ch)", SPOT = "Generic RGBW Moving Head (14ch - Home Fixture)";
  const across = (n, width) => [...Array(n)].map((_, i) => (n > 1 ? (i / (n - 1) - 0.5) * width : 0));
  const row = (part, name, xs, y, z, aim) => xs.map(x => ({ part, name, at: { x, y, z }, ...(aim ? { aim: aim(x) } : {}) }));
  const RIG = [
    ...row("front", PAR, across(4, 8), 7.52, 6, x => ({ x: x * 0.7, y: 2, z: -2.4 })),
    ...row("back", PAR, across(6, 9), 7.12, -3.8, x => ({ x: x * 0.85, y: 1, z: -2.6 })),
    ...row("spots", SPOT, across(6, 9.6), 7.12, -6.4),
    ...row("wash", SPOT, across(4, 7.5), 7.12, -1.2)
  ].map((light, i) => ({ ...light, id: `demo-${i + 1}`, number: i + 1 }));

  const STAGE = [
    ["bar", "FOH", { w: 12, y: 7.6, z: 6 }], ["bar", "LX 1", { w: 11, y: 7.2, z: -1.2 }],
    ["bar", "LX 2", { w: 11, y: 7.2, z: -3.8 }], ["bar", "LX 3", { w: 11, y: 7.2, z: -6.4 }],
    ["drape", "Back blacks", { w: 11, h: 7, y: 1, z: -8.4, color: "#0b0b0c" }],
    ...[-2.5, -5.1, -7.6].flatMap((z, i) => [
      ["drape", `Leg ${i + 1} SR`, { w: 1.4, h: 7.5, y: 1, x: -5.45, z, color: "#070708" }],
      ["drape", `Leg ${i + 1} SL`, { w: 1.4, h: 7.5, y: 1, x: 5.45, z, color: "#070708" }],
      ["drape", `Border ${i + 1}`, { w: 12, h: 1.2, y: 7.7, z, color: "#070708" }]
    ]),
    ["platform", "Drum riser", { w: 2.8, d: 2.2, h: 0.6, y: 1, x: -1.7, z: -5.4 }],
    ["person", "Singer", { y: 1, z: -1.6, pose: "arms", color: "#8a6f5c" }],
    ["person", "Guitar", { y: 1, x: -3, z: -2.4, ry: 12, color: "#7c6a5e" }],
    ["person", "Bass", { y: 1, x: 2.6, z: -2.8, ry: -12, color: "#7c6a5e" }],
    ["person", "Drummer", { y: 1.6, x: -1.7, z: -5.7, pose: "sit", color: "#7c6a5e" }],
    ["pillar", "Bass drum", { y: 1.6, x: -1.7, z: -4.8, w: 0.6, h: 0.55, color: "#8c1f2c", material: "gloss" }],
    ["pillar", "Floor tom", { y: 1.6, x: -1, z: -5.2, w: 0.42, h: 0.6, color: "#8c1f2c", material: "gloss" }],
    ["pillar", "Snare", { y: 1.6, x: -2.4, z: -5.2, w: 0.38, h: 0.65, color: "#8c1f2c", material: "gloss" }],
    ["person", "Backing singer 1", { y: 1, x: 0.9, z: -5, color: "#7c6a5e" }],
    ["person", "Backing singer 2", { y: 1, x: 2, z: -5, color: "#7c6a5e" }],
    ["speaker", "Wedge SR", { y: 1, x: -1.1, z: -0.5, model: "wedge", mount: "floor", ry: 180 }],
    ["speaker", "Wedge SL", { y: 1, x: 1.1, z: -0.5, model: "wedge", mount: "floor", ry: 180 }],
    ["seating", "Stalls", { z: 3 }]
  ].map(([kind, name, rest], i) => ({ id: `demo-set-${i + 1}`, kind, name, ...rest }));

  // ------------------------------------------------------------ the cues

  const OFF = { intensity: 0, master: 100, hue: 0, sat: 0, light: 100, mixW: 1, w: 0, strobe: 0, pan: 128, panf: 0, tilt: 128, tiltf: 0 };
  const colour = (hue, light = 50) => ({ hue, sat: 100, light });
  const WARM = colour(32, 70), WHITE = { hue: 0, sat: 0, light: 100 };
  const audience = spread => x => ({ x: x * spread, y: 5.2, z: 9 });
  const floor = (spread, z = -3) => x => ({ x: x * spread, y: 1, z });

  // Each part of the rig: [level, colour (or one per light, from the left), where the moving heads point].
  const CUES = [
    { name: "Before the show", fade: 2000, hold: 4, curtain: 0, front: [45, WARM], back: [0, colour(230)], spots: [0, colour(215), floor(0.8)], wash: [0, colour(215), floor(0.7)] },
    { name: "Curtain up", fade: 4500, hold: 8, front: [12, WARM], back: [75, colour(228)], spots: [85, colour(205, 62), floor(0.5, -3.5)], wash: [0, colour(228), floor(0.7)] },
    { name: "First song", fade: 2000, hold: 8, front: [60, WARM], back: [100, [18, 32, 18, 18, 32, 18].map(h => colour(h))], spots: [100, colour(38, 58), x => ({ x: -x * 0.55, y: 1, z: -2 })], wash: [60, colour(345, 55), floor(0.9, -4)] },
    { name: "Beams over the crowd", fade: 1800, hold: 12, front: [25, WARM], back: [90, colour(285)], spots: [85, [180, 310, 180, 310, 180, 310].map(h => colour(h)), audience(1.25)], wash: [70, colour(260), floor(1.1, -4)], effects: [["figure8", "spots", { speed: 0.16, size: 9 }]] },
    { name: "One voice", fade: 3000, hold: 8, front: [0, WARM], back: [18, colour(235)], spots: [0, colour(235), floor(0.5)], wash: [0, WHITE, () => ({ x: 0, y: 2, z: -1.7 })], only: { wash: [1, 2], level: 95 } },
    { name: "Big finish", fade: 900, hold: 14, front: [45, WARM], back: [100, [0, 50, 110, 180, 230, 300].map(h => colour(h))], spots: [100, [0, 50, 110, 180, 230, 300].map(h => colour(h, 55)), x => ({ x: x * 1.1, y: 1, z: -0.6 })], wash: [90, [300, 200, 200, 300].map(h => colour(h)), floor(1.2, -3.5)], effects: [["rainbow", "back", { speed: 0.14 }], ["ballyhoo", "spots", { speed: 0.2, size: 12 }], ["circle", "wash", { speed: 0.22, size: 7 }]] },
    { name: "Bows", fade: 1500, hold: 8, front: [95, WARM], back: [80, colour(345, 60)], spots: [80, WARM, floor(1, -2.4)], wash: [80, WARM, floor(1, -2.4)] },
    { name: "Curtain down", fade: 3500, hold: 5, curtain: 0, front: [0, WARM], back: [0, colour(228)], spots: [0, WARM, floor(1, -2.4)], wash: [0, WARM, floor(1, -2.4)] }
  ];

  function look(cue) {
    return RIG.map(light => {
      const mates = RIG.filter(l => l.part === light.part), i = mates.indexOf(light);
      const [level, tint, aim] = cue[light.part];
      const lit = cue.only?.[light.part]?.includes(i) ? cue.only.level : level;
      const definition = window.FixtureLibrary[light.name];
      return [light.id, {
        ...OFF, ...(Array.isArray(tint) ? tint[i % tint.length] : tint), intensity: lit,
        ...(aim ? window.AutoCreate.aim({ def: definition }, light.at, aim(light.at.x)) : {})
      }];
    });
  }

  function build() {
    let address = 1;
    const fixtures = RIG.map(light => {
      const fixture = { id: light.id, name: light.name, uni: 1, addr: address, fixtureNumber: light.number, ...(light.name === PAR ? { beamAngle: light.part === "front" ? 24 : 30 } : {}) };
      address += window.FixtureLibrary[light.name].channels;
      return fixture;
    });
    const current = { intensity: 100, master: 100, hue: 0, sat: 0, light: 100, mixW: 1, strobe: 0, pan: 128, tilt: 128 };
    const numbers = part => RIG.filter(l => l.part === part).map(l => l.number);
    return {
      format: "lx-console-show", version: 8, fixtures, current,
      groups: [["Front light", "front"], ["Back light", "back"], ["Spots", "spots"], ["Moving wash", "wash"]].map(([name, part]) => ({ name, members: numbers(part) })),
      cues: CUES.map((cue, i) => ({
        number: i + 1, name: cue.name, globalState: { ...current }, state: { ...current }, fixtureStates: look(cue),
        fade: cue.fade, follow: 0, followEnabled: false, effect: null, curtain: cue.curtain ?? 1,
        effects: (cue.effects || []).map(([type, part, options]) => ({ type, fixtureMode: "custom", fixtureIds: RIG.filter(l => l.part === part).map(l => l.id), ...options }))
      })),
      fixtureStates: RIG.map(l => [l.id, { ...OFF }]),
      visualizer: {
        version: 2,
        positions: Object.fromEntries(RIG.map(l => [l.id, l.at])),
        aims: Object.fromEntries(RIG.filter(l => l.aim).map(l => [l.id, l.aim])),
        settings: { house: false, work: false, grid: false, targets: false, haze: 0.3, hazeFromMachines: true, curtain: 0, quality: "auto", qualityAuto: true },
        venue: { version: 1, stage: { width: 12, depth: 9, height: 1, color: "#3b3b40" }, room: { width: 22, height: 11, house: 17, backstage: 1, color: "#101014" }, proscenium: { show: true, width: 12, height: 8.4, color: "#070708" }, tabs: { show: true, color: "#5a0710" }, items: STAGE, assets: {} }
      }
    };
  }

  // ------------------------------------------------------------- playing

  let timer = null;
  function stopPlaying() { clearInterval(timer); timer = null; card(); }
  function playFrom(index) {
    clearInterval(timer);
    window.goToCue(index);
    const until = Date.now() + CUES[index].fade + CUES[index].hold * 1000;
    timer = setInterval(() => {
      // You pressed GO, or went somewhere else: it's yours now.
      if (!practising || S().currentCue !== index) return stopPlaying();
      if (Date.now() < until) return;
      if (index + 1 < CUES.length) playFrom(index + 1); else stopPlaying();
    }, 150);
    card();
  }

  function card() {
    if (!practising || !window.LXCoach) return window.LXCoach?.hide("demo");
    window.LXCoach.show({
      id: "demo", target: "#btnCueGo", title: "The demo show",
      text: timer ? "Playing all eight cues. Watch the 3D view. Press GO at any time to take over." : "A band, 20 lights and eight cues. Press <b>GO ▶</b> to run the next cue, and watch the 3D view. You can change anything: it isn't saved unless you save it.",
      buttons: [timer ? ["Stop", stopPlaying] : ["▶ Play it for me", () => playFrom(0), "main"], ["Show the 3D view", () => window.parseCommand("viz")], ["Teach me the basics", () => { stopPlaying(); window.LXFirstSteps?.start(); }]],
      close: () => { clearInterval(timer); timer = null; }
    });
  }

  async function open({ play = false } = {}) {
    if (!(await openPractice(build(), "the demo show"))) return false;
    window.AutoCreate?.run({ chases: false });
    window.LXShowCommands.markSaved(); // nothing of yours in it yet
    document.querySelector('.nav-link[data-page="live"]')?.click();
    window.goToCue(0, 0);
    window.LXVisualizer?.command("view", "close"); // opens it if need be
    say("The demo show is open — press GO, or “Play it for me”");
    if (play) playFrom(0); else card();
    return true;
  }
  document.addEventListener("lx-show-loaded", () => { clearInterval(timer); timer = null; window.LXCoach?.hide("demo"); });

  window.addEventListener("load", () => LXCommands.use("demo-show", previous => function (raw) {
    if (/^demo(?: show)?$/i.test(String(raw ?? "").trim())) return void open();
    return previous.apply(this, arguments);
  }), { once: true });

  window.LXDemo = Object.freeze({
    open, build, openPractice,
    practising: () => practising,
    // Nothing in it is worth autosaving: an untouched demo, or the guide's show.
    throwaway: () => practising && (window.LXFirstSteps?.running() || !window.LXShowCommands.isDirty())
  });
})();
