"use strict";

/*
 * Commands that run themselves at a time of day: preshow on at 18:30, the
 * house worklights off at 23:00.
 *
 *   at 18:30 macro 1              every day
 *   at 18:30 mon fri go cue 0.5   only those days
 *   events                        the list (Tools → Timed events)
 *   events off / events on        stop them all, and start them again
 *
 * State.timedEvents = [{ id, time: "18:30", days: [1, 5], command, on, ran }]
 * days: 0 is Sunday; empty means every day. Light Spark has to be open. One
 * that was missed (the Mac was asleep) is skipped, not run late.
 * With a backup desk, only the desk in control runs them.
 */
(function () {
  if (window.LXEvents) return;
  const S = () => window.State || {};
  const say = (m, t = "ok") => (window.log?.(m, t), true);
  const esc = v => String(v ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], LATE = 2; // minutes
  const PAUSED = "lx-events-paused";
  let paused = false; try { paused = localStorage.getItem(PAUSED) === "1"; } catch (_) {}
  const list = () => (Array.isArray(S().timedEvents) ? S().timedEvents : (S().timedEvents = []));
  const describe = e => `${e.time} ${e.days?.length ? e.days.map(d => DAYS[d]).join(" ") : "every day"}: ${e.command}`;

  // "18:30", "6:30pm", "7pm" → "18:30"
  function clock(text) {
    const m = String(text || "").trim().match(/^(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?$/i);
    if (!m || (!m[2] && !m[3])) return null;
    let h = Number(m[1]); const min = Number(m[2] || 0), half = m[3]?.toLowerCase();
    if (min > 59 || (half ? h < 1 || h > 12 : h > 23)) return null;
    if (half) h = (h % 12) + (half === "pm" ? 12 : 0);
    return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
  }
  const dayKey = d => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;

  // Runs whatever is due at `now`. Each at most once a day.
  function check(now = new Date()) {
    if (paused || window.LXDemo?.practising?.()) return 0;
    const session = window.LXSession;
    if (session && (session.role?.() === "client" || session.role?.() === "mirror" || session.inControl?.() === false)) return 0;
    let ran = 0;
    const minutes = now.getHours() * 60 + now.getMinutes();
    for (const e of [...list()]) {
      if (!e?.on || e.ran === dayKey(now) || (e.days?.length && !e.days.includes(now.getDay()))) continue;
      const [h, m] = String(e.time).split(":").map(Number), late = minutes - (h * 60 + m);
      if (late < 0 || late >= LATE) continue;
      e.ran = dayKey(now);
      ran++;
      say(`⏰ ${e.time}: ${e.command}`);
      try { window.LXStage.run(() => (window.LXMacros?.runText ? window.LXMacros.runText(e.command, `Event ${e.time}`) : window.parseCommand(e.command))); }
      catch (error) { say(`Event ${e.time} failed: ${error.message}`, "error"); }
    }
    if (ran) window.LXTools?.refresh();
    return ran;
  }
  setInterval(() => check(), 1000);

  function add(time, command, days = []) {
    const e = { id: `event-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, time, days, command, on: true };
    list().push(e);
    list().sort((a, b) => a.time.localeCompare(b.time));
    // One made for a minute that's already here waits for its next day.
    const now = new Date(); if (clock(`${now.getHours()}:${String(now.getMinutes()).padStart(2, "0")}`) === time) e.ran = dayKey(now);
    window.LXTools?.redraw();
    return e;
  }

  function command(raw) {
    const text = String(raw ?? "").trim();
    if (/^(?:timed )?events$/i.test(text)) { window.LXTools?.show("events"); return true; }
    let m = text.match(/^(?:timed )?events\s+(on|off)$/i);
    if (m) {
      paused = m[1].toLowerCase() === "off";
      try { localStorage.setItem(PAUSED, paused ? "1" : "0"); } catch (_) {}
      window.LXTools?.redraw();
      return say(paused ? "Timed events are off on this computer until you type events on" : "Timed events are on", paused ? "warn" : "ok");
    }
    m = text.match(/^at\s+(\d{1,2}(?:[:.]\d{2})?\s*(?:am|pm)?)\s+(.+)$/i);
    if (!m) return false;
    const time = clock(m[1]);
    if (!time) return false; // "at 50" and the like is someone else's
    let rest = m[2]; const days = [];
    for (let d; (d = rest.match(/^(sun|mon|tue|wed|thu|fri|sat)[a-z]*[\s,]+(.+)$/i)); rest = d[2]) days.push(DAYS.findIndex(x => x.toLowerCase() === d[1].toLowerCase()));
    if (/^(?:every ?day|daily)\s+/i.test(rest)) rest = rest.replace(/^(?:every ?day|daily)\s+/i, "");
    const e = add(time, rest, [...new Set(days)]);
    return say(`Timed event: ${describe(e)}${paused ? ". Events are off: type events on" : ""}`);
  }
  window.LXCommands.use("timed-events", previous => function (raw) { return command(raw) ? true : previous.apply(this, arguments); });

  function html() {
    return `<section class="tl-box"><h4>Add one</h4><div class="tl-row"><label>At <input class="tl-in" id="evTime" type="time" value="18:30"></label><label>do <input class="tl-in" id="evCommand" style="width:260px" placeholder="cue 1, or macro 1"></label><button type="button" class="btn-primary" data-ev="add">＋ Add</button></div></section>
      <div class="tl-row"><h4>Your events</h4><button type="button" class="btn-secondary" data-cmd="events ${paused ? "on" : "off"}">${paused ? "Turn events back on" : "Turn all events off"}</button>${paused ? `<b class="tl-rec">All events are off</b>` : ""}</div>
      <div class="tl-list">${list().map((e, i) => `<div class="tl-item"><input type="checkbox" data-evon="${i}"${e.on ? " checked" : ""} title="On or off"><input class="tl-in" type="time" data-evtime="${i}" value="${esc(e.time)}">
        <input class="tl-in" style="flex:1;min-width:140px" data-evcommand="${i}" value="${esc(e.command)}"><div class="tl-days">${DAYS.map((d, n) => `<button type="button" class="btn-secondary${e.days?.includes(n) ? " on" : ""}" data-evday="${i}:${n}">${d}</button>`).join("")}</div>
        <button type="button" class="btn-secondary" data-evdel="${i}">Delete</button></div>`).join("") || `<p class="tl-empty">No timed events yet.</p>`}</div>${list().length ? `<p class="tl-note">No day pressed means every day.</p>` : ""}`;
  }
  document.addEventListener("click", e => {
    const b = e.target.closest?.("#toolsBody button"); if (!b) return;
    const d = b.dataset;
    if (d.ev === "add") {
      const time = clock(document.getElementById("evTime").value), text = document.getElementById("evCommand").value.trim();
      if (!time || !text) return void say("Give it a time and a command, e.g. macro 1", "warn");
      add(time, text);
    } else if (d.evdel != null) { list().splice(Number(d.evdel), 1); window.LXTools.redraw(); }
    else if (d.evday) { const [i, n] = d.evday.split(":").map(Number), ev = list()[i]; ev.days = ev.days?.includes(n) ? ev.days.filter(x => x !== n) : [...(ev.days || []), n].sort(); window.LXTools.redraw(); }
  });
  document.addEventListener("change", e => {
    const d = e.target.dataset || {};
    if (d.evon != null) list()[d.evon].on = e.target.checked;
    if (d.evtime != null && clock(e.target.value)) { const ev = list()[d.evtime]; ev.time = clock(e.target.value); delete ev.ran; }
    if (d.evcommand != null && e.target.value.trim()) list()[d.evcommand].command = e.target.value.trim();
  });
  window.LXTools?.add("events", "Timed events", html);
  window.LXEvents = Object.freeze({ check, clock, list, add, describe });
})();
