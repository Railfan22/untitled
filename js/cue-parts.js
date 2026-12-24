"use strict";

/*
 * Cue parts: one GO, several changes, each with its own lights, name, time
 * and delay. The cyc turning to dawn over 20 seconds, while the front light
 * comes up in 3, is cue 5 with a part 2, not two cues.
 *
 *   cue.parts = [{ number, name, lights: [light ids], fade, delay }]   (ms)
 *
 * The look is still the whole cue's; a part only says when its lights get
 * there. Lights in no part are "part 1": the cue's own times. A light is in
 * one part at most. js/cues.js cueTiming() does the timing.
 *
 *   record cue 5 part 2          the selected lights as they are now, as part 2
 *   cue 5 part 2 = 1 thru 4      which lights (or group Cyc)
 *   cue 5 part 2 time 20         cue 5 part 2 delay 1     cue 5 part 2 name Dawn
 *   delete cue 5 part 2          its lights go back to the cue's own times
 */
(function () {
  if (window.LXCueParts) return;
  const S = () => window.State || {};
  const say = (m, t = "ok") => (window.log?.(m, t), true);
  const esc = v => String(v ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const secs = ms => String(Math.round((Number(ms) || 0) / 10) / 100);
  const numbers = ids => (S().fixtures || []).filter(f => f && ids.includes(f.id)).map(f => f.fixtureNumber).sort((a, b) => a - b);
  // 1, 2, 3, 7 → "1 thru 3, 7"
  function short(ids) {
    const n = numbers(ids), out = [];
    for (let i = 0; i < n.length; i++) { let j = i; while (n[j + 1] === n[j] + 1) j++; out.push(j > i + 1 ? `${n[i]} thru ${n[j]}` : j > i ? `${n[i]}, ${n[j]}` : `${n[i]}`); i = j; }
    return out.join(", ");
  }
  const partOf = (cue, n) => cue.parts?.find(p => p.number === Number(n)) || null;

  function changed(cue, message) {
    if (cue.parts && !cue.parts.length) delete cue.parts;
    window.renderCues?.();
    window.LXCueInspector?.render();
    return message ? say(message) : true;
  }
  function ensure(cue, n) {
    cue.parts ||= [];
    let part = partOf(cue, n);
    if (!part) { part = { number: Number(n), name: "", lights: [], fade: Number(cue.fade ?? 800), delay: 0 }; cue.parts.push(part); cue.parts.sort((a, b) => a.number - b.number); }
    return part;
  }
  function setLights(cue, n, ids) {
    const part = ensure(cue, n);
    for (const p of cue.parts) if (p !== part) p.lights = p.lights.filter(id => !ids.includes(id));
    part.lights = [...ids];
    return part;
  }
  const label = cue => window.formatCueNumber(cue.number);

  // The selected lights' look now goes into the cue, in this part. The rest of the cue keeps its look.
  function record(number, n) {
    const ids = (S().fixtures || []).filter(f => f && S().selected?.has(f.id)).map(f => f.id);
    if (!ids.length) return say(`Select the lights for part ${n} first`, "warn");
    window.finishFade?.();
    let i = window.cueIndexOf(number);
    if (i < 0) { if (!window.recordCue(number)) return true; i = window.cueIndexOf(number); }
    else {
      const cue = S().cues[i], look = window.LXTracking.look(i).fixtureMap;
      for (const id of ids) look.set(id, JSON.parse(JSON.stringify(S().fixtureStates.get(id) || {})));
      window.LXTracking.store(i, { ...cue }, cue.mode === "block" && cue.blocked === true, [...look]);
    }
    const cue = S().cues[i], part = setLights(cue, n, ids);
    return changed(cue, `Cue ${label(cue)} part ${n}: light${ids.length === 1 ? "" : "s"} ${short(ids)}, ${secs(part.fade)} s. Change its time with: cue ${label(cue)} part ${n} time 10`);
  }

  function command(raw) {
    const text = String(raw ?? "").trim(), CUE = "(\\d+(?:\\.\\d+)?|\\.\\d+)";
    let m = text.match(new RegExp(`^(?:record|rec)\\s+(?:cue\\s+)?${CUE}\\s+part\\s+(\\d+)$`, "i"));
    const wrong = n => Number(n) < 2 || Number(n) > 99;
    const first = () => say("Part 1 is everything that isn't in another part, with the cue's own time. Use part 2 and up", "warn");
    if (m) return wrong(m[2]) ? first() : record(m[1], Number(m[2]));
    m = text.match(new RegExp(`^delete\\s+cue\\s+${CUE}\\s+part\\s+(\\d+)$`, "i"));
    const remove = Boolean(m);
    m ||= text.match(new RegExp(`^cue\\s+${CUE}\\s+part\\s+(\\d+)\\b\\s*(.*)$`, "i"));
    if (!m) return false;
    const i = window.cueIndexOf(m[1]);
    if (i < 0) return say(`Cue ${m[1]} not found`, "warn");
    if (wrong(m[2])) return first();
    const cue = S().cues[i], n = Number(m[2]), rest = (m[3] || "").trim(), at = `Cue ${label(cue)} part ${n}`;
    if (remove || /^(delete|off|none)$/i.test(rest)) {
      if (!partOf(cue, n)) return say(`${at} doesn't exist`, "warn");
      cue.parts = cue.parts.filter(p => p.number !== n);
      return changed(cue, `${at} removed: its lights use the cue's time again`);
    }
    let r = rest.match(/^(?:=|lights?)\s*(.+)$/i);
    if (r) {
      const ids = window.LXToolCommands.idsFrom(r[1]);
      if (!ids.length) return say(`No lights “${r[1]}”`, "warn");
      const part = setLights(cue, n, ids);
      return changed(cue, `${at}: light${ids.length === 1 ? "" : "s"} ${short(ids)}, ${secs(part.fade)} s`);
    }
    const part = partOf(cue, n);
    if (!part) return say(`${at} doesn't exist yet. Give it some lights: cue ${label(cue)} part ${n} = 1 thru 4`, "warn");
    if (!rest) return say(`${at}${part.name ? ` “${part.name}”` : ""}: light${part.lights.length === 1 ? "" : "s"} ${short(part.lights) || "none"}, ${secs(part.fade)} s${part.delay ? ` after ${secs(part.delay)} s` : ""}`, "info");
    if ((r = rest.match(/^name\s+(.+)$/i))) { part.name = r[1]; return changed(cue, `${at} is “${part.name}”`); }
    const times = [...rest.matchAll(/(time|fade|delay)\s+(\d*\.?\d+)\s*s?\s*/gi)];
    if (times.length && times.map(t => t[0]).join("").trim() === rest) {
      for (const [, what, v] of times) part[/^delay$/i.test(what) ? "delay" : "fade"] = Math.round(Number(v) * 1000);
      return changed(cue, `${at}: ${secs(part.fade)} s${part.delay ? ` after ${secs(part.delay)} s` : ""}`);
    }
    return say(`Try: cue ${label(cue)} part ${n} = 1 thru 4, …time 10, …delay 2, …name Dawn`, "warn");
  }
  window.LXCommands.use("cue-parts", previous => function (raw) { return command(raw) ? true : previous.apply(this, arguments); });

  // ------------------------------------------------- in the Cue Inspector

  function html(cue) {
    const rows = (cue.parts || []).map(p => `<div class="ci-pd"><b>Part ${p.number}</b>
      <input class="ci-in" data-part="${p.number}:name" value="${esc(p.name)}" placeholder="Name, e.g. Dawn">
      <label>lights <input class="ci-in" data-part="${p.number}:lights" value="${esc(short(p.lights))}" placeholder="1 thru 4"></label>
      <label>time <input class="ci-in" inputmode="decimal" data-part="${p.number}:fade" value="${secs(p.fade)}"></label>
      <label>delay <input class="ci-in" inputmode="decimal" data-part="${p.number}:delay" value="${secs(p.delay)}"></label>
      <button type="button" class="btn-secondary ci-small" data-partdel="${p.number}" title="Remove this part. Its lights stay in the cue.">×</button></div>`).join("");
    return `<div class="ci-pds"><div class="ci-pd-head"><b>Parts</b><span>${rows ? "" : "Some of the lights on a time of their own, in the same GO."}</span>
      <button type="button" class="btn-secondary ci-small" data-partadd title="The selected lights become the next part">＋ Part from selected lights</button></div>${rows}</div>`;
  }
  const current = () => S().cues?.[window.LXCueInspector?.current()];
  document.addEventListener("click", e => {
    const add = e.target.closest?.("[data-partadd]"), del = e.target.closest?.("[data-partdel]"), cue = (add || del) && current();
    if (!cue) return;
    if (del) return void command(`delete cue ${label(cue)} part ${del.dataset.partdel}`);
    if (!S().selected?.size) return void say("Select the lights for the new part first (Live Control), then press this", "warn");
    const n = Math.max(1, ...(cue.parts || []).map(p => p.number)) + 1;
    setLights(cue, n, (S().fixtures || []).filter(f => f && S().selected.has(f.id)).map(f => f.id));
    changed(cue, `Cue ${label(cue)} part ${n} added: give it a time`);
  });
  document.addEventListener("change", e => {
    const field = e.target.dataset?.part, cue = field && current();
    if (!cue) return;
    e.stopPropagation();
    const [n, what] = field.split(":"), part = partOf(cue, n), v = e.target.value.trim();
    if (!part) return;
    if (what === "name") part.name = v;
    else if (what === "lights") { const ids = window.LXToolCommands.idsFrom(v); if (v && ids.length) setLights(cue, n, ids); else say("Which lights? e.g. 1 thru 4, or group Cyc", "warn"); }
    else if (v !== "" && Number(v) >= 0) part[what] = Math.round(Number(v) * 1000);
    else say("A time in seconds, e.g. 3 or 0.5", "warn");
    changed(cue);
  }, true);

  window.LXCueParts = Object.freeze({ html, record, partOf });
})();
