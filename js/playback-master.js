"use strict";

/*
 * The master playback controls:
 *
 *   rate 150          cues run at 150% speed from now on (a running fade too)
 *   rate normal       back to 100%
 *   freeze            fades and effects stop exactly where they are
 *   unfreeze          they carry on. GO carries on as well.
 *   times off         cues ignore their times and snap, for stepping through quickly
 *   times on
 *   go 0              lights out, and GO starts from the first cue
 *   learn alerts      remember how long it is between each GO
 *   learn alerts off
 *   cue 5 alert 40    the next GO is expected 40 seconds after cue 5 (off: none)
 *   cue 5 allfade     this cue also takes out every other cue list
 *
 * None of it is saved with the show except cue.alert (ms) and cue.allfade.
 * Whatever isn't normal shows in a strip at the top of the screen, so a rate
 * or a freeze can't be left on without anyone noticing.
 *
 *   LXPace.speed()   how fast time runs for a cue: 1, or 0 when frozen
 *   LXPace.strip(key, text, buttons, tone)   show something in the strip
 */
(function () {
  if (window.LXPace) return;
  const S = () => window.State || {};
  const say = (m, t = "ok") => (window.log?.(m, t), true);
  const esc = v => String(v ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  let rate = 100, frozen = false, timesOff = false;

  // --------------------------------------------------------------- strip

  const strips = new Map(); // key -> { text, buttons: [[label, command]], tone }
  function draw() {
    let el = document.getElementById("lxStrip");
    if (!strips.size) { el?.remove(); return; }
    if (!el) {
      if (!document.getElementById("lxStripCss")) {
        const st = document.createElement("style"); st.id = "lxStripCss";
        st.textContent = `#lxStrip{position:fixed;top:6px;left:50%;transform:translateX(-50%);z-index:9000;display:flex;gap:8px;max-width:92vw;flex-wrap:wrap;justify-content:center;pointer-events:none}
          #lxStrip>div{pointer-events:auto;display:flex;align-items:center;gap:9px;min-height:26px;padding:2px 5px 2px 12px;border-radius:8px;border:1px solid #6b5a22;background:#2a2410;color:#f3d98a;font-size:12.5px;font-weight:650;box-shadow:0 4px 16px rgba(0,0,0,.45);font-variant-numeric:tabular-nums}
          #lxStrip>.red{border-color:#8a3030;background:#331414;color:#ffb3a8}#lxStrip>.green{border-color:#2f7a48;background:#10291a;color:#9be3b0}#lxStrip>.plain{border-color:#3a474d;background:#141c20;color:#c9d5d2}
          #lxStrip button{width:auto;min-height:20px;height:20px;padding:0 9px;border:1px solid currentColor;border-radius:5px;background:transparent;color:inherit;font-size:12px;letter-spacing:0;cursor:pointer}`;
        document.head.appendChild(st);
      }
      el = document.createElement("div"); el.id = "lxStrip"; el.setAttribute("role", "status");
      el.addEventListener("click", e => { const b = e.target.closest("[data-run]"); if (b) { window.parseCommand?.(b.dataset.run); b.blur(); } });
      document.body.appendChild(el);
    }
    const html = [...strips.values()].map(s => `<div class="${s.tone || ""}"><span>${esc(s.text)}</span>${(s.buttons || []).map(([t, c]) => `<button type="button" data-run="${esc(c)}">${esc(t)}</button>`).join("")}</div>`).join("");
    // Under the top bar, never over it: White and Blackout are up there.
    const bar = document.getElementById("topPageTitle")?.closest("header")?.getBoundingClientRect();
    el.style.top = `${Math.max(6, Math.round((bar?.bottom || 0) + 8))}px`;
    if (el.__html !== html) { el.__html = html; el.innerHTML = html; }
  }
  function strip(key, text, buttons = [], tone = "") {
    if (text) strips.set(key, { text, buttons, tone }); else if (!strips.delete(key)) return;
    draw();
  }
  function show() {
    strip("freeze", frozen ? "Frozen: fades and effects are held" : "", [["Carry on", "unfreeze"]], "red");
    strip("rate", rate !== 100 ? `Cues at ${rate}% speed` : "", [["Normal", "rate normal"]]);
    strip("times", timesOff ? "Times off: cues snap" : "", [["Times on", "times on"]]);
  }

  // ---------------------------------------------------------- rate, freeze

  function setRate(value, quiet = false) {
    const v = Math.round(Number(value));
    if (!(v >= 10 && v <= 1000)) return say("Rate is a percentage, 10 to 1000: rate 150 is half as fast again", "warn");
    rate = v; show();
    return quiet || say(v === 100 ? "Cues run at their normal speed" : `Cues run at ${v}% speed`);
  }
  function freeze(on, quiet = false) {
    if (frozen === on) return quiet || say(on ? "Already frozen" : "Nothing is frozen", "info");
    frozen = on; show();
    return quiet || say(on ? "Frozen. GO or unfreeze carries on" : "Carrying on");
  }
  // A GO by the operator carries on. (One that follows by itself waits instead.)
  window.addEventListener("lx-cue-started", () => { if (frozen) freeze(false, true); });

  // -------------------------------------------------------------- alerts

  let learning = false, last = null; // { cue, at }
  window.addEventListener("lx-cue-started", e => {
    const cue = e.detail?.cue, now = performance.now();
    if (!cue) return;
    // (A cue that follows on by itself has no GO to warn about.)
    if (learning && last && last.cue !== cue && last.cue.followEnabled !== true) {
      last.cue.alert = Math.round((now - last.at) / 100) * 100;
      say(`Cue ${window.formatCueNumber(last.cue.number)}: next GO after ${clock(last.cue.alert)}`, "info");
    }
    last = { cue, at: now };
    tick();
  });
  window.addEventListener("lx-show-file", () => { last = null; learning = false; freeze(false, true); tick(); });
  const clock = ms => { const s = Math.max(0, Math.ceil(ms / 1000 - 1e-6)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
  function tick() {
    const alert = Number(last?.cue?.alert), live = last && S().cues?.[S().currentCue] === last.cue;
    if (learning) return strip("alert", last && live ? `Learning: ${clock(performance.now() - last.at)} since GO` : "Learning the time between GOs", [["Stop", "learn alerts off"]], "red");
    if (!live || !(alert > 0) || last.cue.followEnabled === true) return strip("alert", "");
    const left = alert - (performance.now() - last.at), i = window.LXCueList?.next?.() ?? window.peekNextCue?.() ?? -1, cue = S().cues?.[i];
    if (!cue) return strip("alert", "");
    const name = `cue ${window.formatCueNumber(cue.number)}${cue.name && !/^cue /i.test(cue.name) ? ` ${cue.name}` : ""}`;
    strip("alert", left > 0 ? `Next GO in ${clock(left)}: ${name}` : `GO expected now: ${name}`, [], left > 5000 ? "plain" : left > 0 ? "" : "green");
  }
  setInterval(tick, 250);

  // ------------------------------------------------------------- commands

  const CUE = "(\\d+(?:\\.\\d+)?|\\.\\d+)";
  function command(raw) {
    const c = String(raw ?? "").trim().toLowerCase().replace(/\s+/g, " ");
    let m;
    if ((m = c.match(/^(?:master )?rate(?: (.+))?$/))) {
      if (!m[1]) return say(`Cues run at ${rate}% speed. Change it with rate 150, or rate normal`, "info");
      if (/^(normal|off|reset|100%?)$/.test(m[1])) return setRate(100);
      return setRate(m[1].replace("%", ""));
    }
    if (c === "freeze" || c === "freeze on") return freeze(true);
    if (c === "unfreeze" || c === "freeze off") return freeze(false);
    if ((m = c.match(/^(?:cue )?times (on|off)$/))) { timesOff = m[1] === "off"; show(); return say(timesOff ? "Times off: cues snap. times on puts them back" : "Cues use their own times again"); }
    if (/^go (?:to )?(?:cue )?0+$/.test(c)) return window.parseCommand("kill"), true;
    if ((m = c.match(/^learn alerts?(?: times?)?(?: (on|off|stop|done))?$/)) || (m = c.match(/^alerts (off|stop)$/))) {
      learning = !m[1] || m[1] === "on"; last = null; tick();
      return say(learning ? "Learning: run the show, and each GO's timing is kept. learn alerts off when you're done" : "Stopped learning. Next time through, you'll see a countdown to each GO");
    }
    if (c === "clear alerts") { let n = 0; for (const cue of S().cues || []) if (cue?.alert) { delete cue.alert; n++; } tick(); window.LXCueInspector?.render(); return say(`${n} countdown${n === 1 ? "" : "s"} removed`); }
    if ((m = c.match(new RegExp(`^cue ${CUE} (alert|all ?fade)(?: (.+))?$`)))) {
      const cue = S().cues?.[window.cueIndexOf(m[1])];
      if (!cue) return say(`There's no cue ${m[1]}`, "warn");
      const off = /^(off|none|0)$/.test(m[3] || ""), at = `Cue ${window.formatCueNumber(cue.number)}`;
      if (m[2] === "alert") {
        if (!off && !(Number(m[3]) > 0)) return say(`How many seconds until the next GO? cue ${m[1]} alert 40`, "warn");
        if (off) delete cue.alert; else cue.alert = Number(m[3]) * 1000;
        window.renderCues?.(); window.LXCueInspector?.render();
        return say(off ? `${at}: no countdown` : `${at}: the next GO is expected after ${clock(cue.alert)}`);
      }
      if (off) delete cue.allfade; else cue.allfade = true;
      window.renderCues?.(); window.LXCueInspector?.render();
      return say(off ? `${at} leaves the other cue lists alone` : `${at} takes out every other cue list`);
    }
    return false;
  }
  window.LXCommands.use("playback-master", previous => function (raw) { return command(raw) ? true : previous.apply(this, arguments); });

  window.LXPace = Object.freeze({
    speed: () => (frozen ? 0 : rate / 100), frozen: () => frozen, rate: () => rate, timesOff: () => timesOff,
    setRate, freeze, strip, learning: () => learning
  });
})();
