"use strict";

/*
 * A cue by hand: instead of the clock, a fader moves it, as slowly or as
 * unevenly as the scene needs, and back again if you go too early.
 *
 *   manual             the Manual Crossfade window (drag up to go into the next cue)
 *   manual go          take the next cue by hand from the start
 *   manual finish      let the clock finish it from here
 *
 * A fader on the Faders page (and so any MIDI fader) can do it as well:
 * assign it to "Manual crossfade".
 *
 * Moving the fader off the bottom starts the next cue; at the top the cue is
 * done, and the fader has to come back to the bottom before the next one.
 * Pressing GO part way finishes the cue in its own time, from where it is.
 */
(function () {
  if (window.LXManual) return;
  const S = () => window.State || {};
  const say = (m, t = "ok") => (window.log?.(m, t), true);
  const esc = v => String(v ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  let at = 0;            // the fader, 0-1
  let run = null;        // the cue being moved: { index, cue }
  let starting = false;  // our own goToCue
  let ready = true;      // it's been back to the bottom since the last cue
  let body = null;

  const next = () => { const n = window.LXCueList?.next?.(); return Number.isInteger(n) ? n : window.peekNextCue?.() ?? -1; };
  const name = i => { const c = S().cues?.[i]; return c ? `${window.cueLabel(i)} ${c.name || ""}`.trim() : "—"; };

  // goToCue asks this: a function giving how far through the fade is, or null.
  function taking(index) {
    if (!starting) { run = null; return null; }
    const mine = run = { index, cue: S().cues[index] };
    return () => {
      const f = mine.finishing;
      return f ? Math.min(1, f.from + (1 - f.from) * (performance.now() - f.at) / f.ms) : run === mine ? at : 1;
    };
  }
  function start() {
    if (run) return true;
    const i = next();
    if (i < 0 || !S().cues?.[i]) { say("There's no next cue to fade into", "warn"); return false; }
    starting = true;
    // GO's own way in, so links, loops and a chosen next cue all work.
    try { window.goNextCue(); } finally { starting = false; }
    ready = false;
    return Boolean(run);
  }
  function move(v) {
    v = Math.max(0, Math.min(1, Number(v) || 0));
    at = v;
    if (!run && v <= 0.005) ready = true;
    if (!run && ready && v > 0.005) start();
    draw();
  }
  window.addEventListener("lx-cue-complete", e => {
    if (!run || e.detail?.index !== run.index) return;
    run = null;
    ready = at <= 0.005;
    draw();
  });
  // The rest of it in the cue's own time. The same fade carries on, so its
  // command, sound and OSC don't run a second time.
  function finish() {
    if (!run) return false;
    run.finishing = { at: performance.now(), from: at, ms: Math.max(1, (1 - at) * window.cueTiming(run.cue).total) };
    run = null; ready = false;
    draw();
    return true;
  }

  // GO while a cue is half way by hand finishes that one, not the one after.
  (function wrap(tries = 0) {
    const go = window.goNextCue;
    if (typeof go !== "function") { if (tries < 40) setTimeout(() => wrap(tries + 1), 250); return; }
    if (go.__lxManual) { if (tries < 8) setTimeout(() => wrap(tries + 1), 1000); return; }
    const wrapped = function () {
      if (run && !starting) { say(`Cue ${name(run.index)}: finishing in its own time`); return finish(); }
      return go.apply(this, arguments);
    };
    wrapped.__lxManual = true;
    window.goNextCue = wrapped;
    // Other files wrap GO as they start: stay outside them.
    if (tries < 8) setTimeout(() => wrap(tries + 1), 1000);
  })();

  // -------------------------------------------------------------- window

  function draw() {
    if (!body?.isConnected) return;
    const fill = body.querySelector(".mx-fill"), knob = body.querySelector(".mx-knob");
    fill.style.height = `${at * 100}%`; knob.style.bottom = `calc((100% - 34px) * ${at})`;
    body.querySelector(".mx-top").textContent = run ? name(run.index) : name(next());
    body.querySelector(".mx-bottom").textContent = run ? `${Math.round(at * 100)}%` : name(S().currentCue);
    body.querySelector(".mx-say").textContent = run ? "Up to go on, down to go back. At the top the cue is done." : ready ? "Drag up to fade into the next cue." : "Bring it back to the bottom for the next cue.";
    body.querySelector("button").disabled = !run;
  }
  function build(el) {
    if (!document.getElementById("mxStyles")) {
      const st = document.createElement("style"); st.id = "mxStyles";
      st.textContent = `.mx{height:100%;box-sizing:border-box;padding:12px;display:flex;flex-direction:column;align-items:center;gap:8px;color:#c9d5d2;font-size:12px;text-align:center}
        .mx b{color:#e3ebe9;font-size:14px;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
        .mx-track{position:relative;flex:1;min-height:120px;width:90px;border:1px solid var(--border-strong);border-radius:10px;background:#071012;touch-action:none;cursor:ns-resize}
        .mx-fill{position:absolute;left:0;right:0;bottom:0;border-radius:9px;background:rgba(92,168,255,.45);pointer-events:none}
        .mx-knob{position:absolute;left:-8px;right:-8px;height:34px;border-radius:7px;background:#dfe9e6;box-shadow:0 2px 8px rgba(0,0,0,.6);pointer-events:none}
        .mx p{margin:0;color:#8c9a97;min-height:32px;line-height:1.4}.mx button{width:auto;min-height:30px;padding:0 14px}`;
      document.head.appendChild(st);
    }
    el.innerHTML = `<div class="mx"><b class="mx-top"></b><div class="mx-track" role="slider" aria-label="Manual crossfade"><div class="mx-fill"></div><div class="mx-knob"></div></div><b class="mx-bottom"></b><p class="mx-say"></p><button type="button" class="btn-secondary">Finish it for me</button></div>`;
    body = el;
    const track = el.querySelector(".mx-track");
    // Grabbing it doesn't make it jump: it moves by as much as you do.
    track.addEventListener("pointerdown", e => {
      e.preventDefault(); track.setPointerCapture(e.pointerId);
      const y = e.clientY, from = at, h = track.getBoundingClientRect().height - 34;
      const drag = ev => move(from + (y - ev.clientY) / h);
      const up = () => { track.removeEventListener("pointermove", drag); track.removeEventListener("pointerup", up); track.removeEventListener("pointercancel", up); };
      track.addEventListener("pointermove", drag); track.addEventListener("pointerup", up); track.addEventListener("pointercancel", up);
    });
    el.querySelector("button").addEventListener("click", () => finish());
    draw();
  }
  setInterval(draw, 200);
  (function install(tries = 0) {
    if (window.LXWindows?.register) window.LXWindows.register({ id: "manual", title: "Manual Crossfade", build, w: 260, h: 440 });
    else if (tries < 40) setTimeout(() => install(tries + 1), 250);
  })();

  window.LXCommands.use("manual-fade", previous => function (raw) {
    const m = String(raw ?? "").trim().match(/^manual(?:\s+(go|finish|fade|crossfade))?$/i);
    if (!m) return previous.apply(this, arguments);
    const word = (m[1] || "").toLowerCase();
    if (word === "finish") return finish() || say("No cue is being faded by hand", "info");
    window.LXWindows?.open("manual");
    if (word === "go") { at = 0; start(); draw(); }
    return true;
  });
  window.addEventListener("lx-show-file", () => { run = null; at = 0; ready = true; draw(); });

  window.LXManual = Object.freeze({ taking, move, finish, position: () => at, running: () => (run ? run.index : -1) });
})();
