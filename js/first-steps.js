"use strict";

/*
 * First steps: a two-minute guide on the real console. Patch a light, see it
 * in 3D, bring it up, colour it, record two cues and press GO. Each step
 * moves on by itself once you've done it, and "Do it for me" does it; the ones
 * nothing else needs can be skipped. It runs in a new, empty show (a practice show, js/demo-show.js),
 * so nothing of yours is touched. App menu, Help, the start screen, or
 * "first steps" on the command line.
 *
 * LXCoach is the card it talks through, with a ring around the part of the
 * screen it's about; the demo show uses it too.
 */
(function () {
  if (window.LXFirstSteps) return;
  const S = () => window.State;
  const $ = selector => document.querySelector(selector);
  const seen = el => Boolean(el && el.getClientRects().length && getComputedStyle(el).visibility !== "hidden");

  // ------------------------------------------------------------ the card

  let shown = null, box = null, ring = null, follow = null;
  function install() {
    if (box) return;
    const style = document.createElement("style");
    style.textContent = `
      .lx-coach{position:fixed;z-index:900;width:min(330px,calc(100vw - 24px));box-sizing:border-box;padding:14px 16px 13px;border:1px solid var(--accent-line);border-radius:12px;background:var(--bg-2,#10171b);color:var(--text);box-shadow:0 18px 50px rgba(0,0,0,.55);font-size:13px;line-height:1.5}
      .lx-coach[hidden],.lx-coach-ring[hidden]{display:none}
      .lx-coach small{display:block;margin-bottom:2px;color:var(--text-soft);font-size:11px}
      .lx-coach h3{margin:0 24px 5px 0;font-size:15px;line-height:1.3}
      .lx-coach p{margin:0 0 12px}
      .lx-coach .row{display:flex;flex-wrap:wrap;gap:7px}
      .lx-coach .row button{width:auto;height:30px;padding:0 11px;font-size:12px}
      .lx-coach .close{position:absolute;top:9px;right:10px;width:26px;height:26px;border:0;border-radius:7px;background:transparent;color:var(--text-soft);font-size:17px;line-height:1;cursor:pointer}
      .lx-coach .close:hover{background:var(--accent-soft);color:var(--text)}
      .lx-coach-ring{position:fixed;z-index:899;box-sizing:border-box;border:2px solid var(--accent);border-radius:10px;box-shadow:0 0 0 4px var(--accent-soft),0 0 22px var(--accent-line);pointer-events:none}
    `;
    document.head.appendChild(style);
    ring = document.createElement("div"); ring.className = "lx-coach-ring"; ring.hidden = true;
    box = document.createElement("section"); box.className = "lx-coach"; box.hidden = true; box.setAttribute("aria-live", "polite");
    document.body.append(ring, box);
    box.addEventListener("click", e => {
      const button = e.target.closest("button");
      if (!button || !shown) return;
      if (button.classList.contains("close")) { const { close } = shown; hide(); close?.(); return; }
      shown.buttons[Number(button.dataset.i)]?.[1]();
    });
  }

  // Beside what it's about, wherever there's room; a corner if there's nothing to point at.
  function place() {
    if (!shown) return;
    const wanted = [].concat(typeof shown.target === "function" ? shown.target() : shown.target || []);
    const el = wanted.map($).find(seen);
    ring.hidden = !el;
    const w = box.offsetWidth, h = box.offsetHeight, gap = 14, W = innerWidth, H = innerHeight;
    let at = { left: W - w - 18, top: H - h - 18 };
    if (el) {
      const r = el.getBoundingClientRect();
      Object.assign(ring.style, { left: `${r.left - 5}px`, top: `${r.top - 5}px`, width: `${r.width + 10}px`, height: `${r.height + 10}px` });
      const across = Math.max(12, Math.min(W - w - 12, r.left + r.width / 2 - w / 2)), down = Math.max(12, Math.min(H - h - 12, r.top + r.height / 2 - h / 2));
      const fits = [
        { ok: r.right + gap + w < W - 8, left: r.right + gap, top: down }, { ok: r.left - gap - w > 8, left: r.left - gap - w, top: down },
        { ok: r.top - gap - h > 8, left: across, top: r.top - gap - h }, { ok: r.bottom + gap + h < H - 8, left: across, top: r.bottom + gap }
      ];
      if (shown.below) fits.unshift(fits.pop()); // the sides are in use
      at = fits.find(spot => spot.ok) || at;
    }
    box.style.left = `${at.left}px`; box.style.top = `${at.top}px`;
  }

  function show(card) {
    install();
    shown = card;
    box.innerHTML = `${card.step ? `<small>${card.step}</small>` : ""}<h3>${card.title}</h3><button type="button" class="close" aria-label="Close">×</button><p>${card.text}</p><div class="row">${card.buttons.map(([label, , kind], i) => `<button type="button" data-i="${i}" class="${kind === "main" ? "btn-primary" : "btn-secondary"}">${label}</button>`).join("")}</div>`;
    box.hidden = false;
    place();
    clearInterval(follow);
    follow = setInterval(place, 250); // pages change and lists grow under it
  }
  function hide(id) {
    if (!shown || (id && shown.id !== id)) return;
    shown = null;
    clearInterval(follow);
    box.hidden = ring.hidden = true;
  }
  window.LXCoach = Object.freeze({ show, hide, shown: () => shown?.id || null });

  // ----------------------------------------------------------- the steps

  const LIGHT = "Showtec Compact Par 18 Q4 (6ch)";
  const page = name => $(`.nav-link[data-page="${name}"]`)?.click();
  const tab = name => $(`button[data-tab="${name}"]`)?.click();
  const states = () => [...(S().fixtureStates?.values() || [])];
  const cues = () => (S().cues || []).filter(Boolean).length;
  const colours = () => JSON.stringify(states().map(s => [s.hue, s.sat, s.light, s.mixW]));
  const selectAll = () => { S().selected = new Set(S().fixtures.map(f => f.id)); window.renderFixtures?.(); window.updateControlsForSelection?.(); };
  let before = "", goes = 0;
  window.addEventListener("lx-cue-complete", () => { goes++; });

  const STEPS = [
    {
      title: "Patch some lights", below: true, enter: () => page("patch"),
      target: () => ($("#patchName")?.value ? "#btnPatch" : "#libList"),
      text: "Patching tells Light Spark which lights you have and which DMX address each one listens to. Pick a light from the library, then press <b>＋ Patch</b>.",
      done: () => S().fixtures.length > 0,
      help() {
        const set = (id, value) => { const input = document.getElementById(id); if (input) { input.value = value; input.dispatchEvent(new Event("input", { bubbles: true })); } };
        set("patchName", LIGHT); set("patchQty", 4); set("patchUni", 1); set("patchAddr", 1);
        $("#btnPatch").click();
      },
      after() { // dark, so the next steps bring them up
        S().fixtureStates.forEach(s => { s.intensity = 0; });
        window.updateDMX?.(); selectAll();
      }
    },
    {
      title: "See them in 3D", skip: true, enter: () => page("live"), target: [],
      text: "The 3D view shows your lights on a stage, so you can work without any plugged in. Put its window beside this one.",
      done: () => Boolean(window.LXVisualizer?.isOpen()), help: () => window.parseCommand("viz"), helpLabel: "Open the 3D view"
    },
    {
      title: "Bring them up", enter: () => { page("live"); selectAll(); }, target: [".parameter-card:has(#intensity)", "#intensity", "#cmdInput"],
      text: "Your lights are selected. Raise the <b>Intensity</b> fader. Typing works too: <b>1 @ full</b> puts light 1 at 100%.",
      done: () => states().some(s => Number(s.intensity) >= 40), help() { window.applyLevel(100); window.renderFixtures?.(); }
    },
    {
      title: "Pick a colour", skip: true, enter: () => { page("live"); if (!S().selected.size) selectAll(); tab("colour"); before = colours(); }, target: ["#colourGroup .colour-wheel", "#colourGroup", "#cmdInput"],
      text: "Click the colour wheel. The edge is full colour and the middle is white.",
      done: () => colours() !== before, help: () => window.applyColour({ hue: 24, sat: 100 })
    },
    {
      title: "Save it as a cue", target: "#btnRecordCue",
      text: "A cue remembers how every light looks right now. Press <b>＋ Save</b>, then <b>Record</b>.",
      done: () => cues() >= 1, help: () => window.recordCue(1, "My first cue", 1000, 0, false)
    },
    {
      title: "Make a second cue", enter: () => { tab("colour"); if (!S().selected.size) selectAll(); before = colours(); },
      target: () => (colours() === before ? ["#colourGroup .colour-wheel", "#btnRecordCue"] : "#btnRecordCue"),
      text: "Pick a different colour, then press <b>＋ Save</b> and <b>Record</b> again.",
      done: () => cues() >= 2,
      help() { window.applyColour({ hue: 225, sat: 100 }); window.finishFade?.(); window.recordCue(2, "My second cue", 2000, 0, false); }
    },
    {
      title: "Run your show", enter: () => { goes = 0; }, target: "#btnCueGo",
      text: "Press <b>GO ▶</b> for cue 1. When it's up, press it again and the lights fade to cue 2. That's how a show runs.",
      done: () => goes >= 2,
      help() { window.goToCue(0); const t = setInterval(() => { if (index !== STEPS.length - 1) return clearInterval(t); if (goes >= 1) { clearInterval(t); setTimeout(() => window.goToCue(1), 700); } }, 100); }
    }
  ];

  let index = -1, poll = null, moving = null;
  const running = () => index >= 0;

  function enter(i) {
    clearTimeout(moving); moving = null;
    index = i;
    if (i >= STEPS.length) return finish();
    const step = STEPS[i];
    step.enter?.();
    show({
      id: "steps", step: `Step ${i + 1} of ${STEPS.length}`, title: step.title, text: step.text, target: step.target, below: step.below,
      buttons: [[step.helpLabel || "Do it for me", () => step.help(), "main"], ...(step.skip ? [["Skip", () => next()]] : [])], close: stop
    });
  }
  function next() { if (running()) { STEPS[index].after?.(); enter(index + 1); } }

  function check() {
    if (!running() || moving || !STEPS[index]) return;
    let done = false;
    try { done = STEPS[index].done(); } catch (_) {}
    if (!done) return;
    // A moment to see what it did before the card changes.
    moving = setTimeout(next, 900);
  }

  function finish() {
    clearInterval(poll); poll = null; index = -1;
    show({
      id: "steps", title: "That's a show", target: [],
      text: "Patch, look, cue, GO: everything else builds on that. Save this one to carry on with it, or see what a bigger show does.",
      buttons: [["▶ Try the demo show", () => { hide(); window.LXDemo.open(); }, "main"], ["Save this show", () => { hide(); window.LXShowCommands.saveCurrent(); }], ["All the commands", () => { hide(); window.LXWindows?.open("commands"); }]]
    });
  }
  function stop() {
    clearInterval(poll); clearTimeout(moving); poll = moving = null; index = -1;
    hide("steps");
  }

  async function start() {
    const empty = {
      format: "lx-console-show", version: 8, fixtures: [], cues: [],
      current: { intensity: 100, master: 100, hue: 0, sat: 0, light: 100, mixW: 1, strobe: 0, pan: 128, tilt: 128 },
      visualizer: { version: 2, positions: {}, aims: {}, settings: { haze: 0.35, hazeFromMachines: true, qualityAuto: true }, venue: null }
    };
    if (!(await window.LXDemo.openPractice(empty, "the First steps guide"))) return false;
    enter(0);
    poll = setInterval(check, 200);
    return true;
  }
  document.addEventListener("lx-show-loaded", stop);

  window.addEventListener("load", () => LXCommands.use("first-steps", previous => function (raw) {
    if (/^(?:first steps|guide|tutorial)$/i.test(String(raw ?? "").trim())) return void start();
    return previous.apply(this, arguments);
  }), { once: true });

  window.LXFirstSteps = Object.freeze({ start, stop, running, step: () => index });
})();
