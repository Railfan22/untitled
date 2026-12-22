"use strict";

/*
 * Macros: command lines saved under a number and a name, played in one go.
 *
 *   State.macros = [{ number, name, text }]
 *
 * One command per line (or separated by ;). As well as every command there's:
 *   wait 2          carry on after 2 seconds
 *   repeat 3 … end  do the lines between three times (repeat forever … end)
 *
 * Learn: type "learn macro NAME", do it once by typing, then "learn stop".
 * A cue's command can be "macro 3". Macros are saved with the show.
 */
(function () {
  if (window.LXMacros) return;
  const S = () => window.State || {};
  const say = (m, t = "ok") => (window.log?.(m, t), true);
  const macros = () => (Array.isArray(S().macros) ? S().macros : (S().macros = []));
  const clean = v => String(v ?? "").trim().replace(/\s+/g, " ");

  const find = ref => { const r = clean(ref).toLowerCase(); return macros().find(m => String(m.number) === r) || macros().find(m => m.name.toLowerCase() === r) || null; };
  const nextNumber = () => macros().reduce((n, m) => Math.max(n, m.number), 0) + 1;

  function save(name, text, number = null) {
    name = clean(name);
    let macro = number != null ? macros().find(m => m.number === Number(number)) : find(name);
    if (!macro) { macro = { number: Number(number) || nextNumber(), name: name || "Macro" }; macros().push(macro); macros().sort((a, b) => a.number - b.number); }
    if (name) macro.name = name;
    macro.text = String(text ?? "").trim();
    window.LXTools?.refresh();
    return macro;
  }
  function remove(macro) { S().macros = macros().filter(m => m !== macro); window.LXTools?.refresh(); }

  // "a; repeat 2; b; end" → [{do}, {repeat, steps}, …]
  function parse(text) {
    const lines = String(text || "").split(/\s*;\s*|\r?\n+/).map(clean).filter(Boolean);
    const root = [], stack = [root];
    for (const line of lines) {
      const top = stack[stack.length - 1];
      let m;
      if ((m = line.match(/^wait\s+(\d*\.?\d+)\s*s?$/i))) top.push({ wait: Number(m[1]) });
      else if ((m = line.match(/^repeat(?:\s+(\d+|forever))?$/i))) { const steps = []; top.push({ repeat: !m[1] || /forever/i.test(m[1]) ? Infinity : Number(m[1]), steps }); stack.push(steps); }
      else if (/^end$/i.test(line)) { if (stack.length > 1) stack.pop(); }
      else top.push({ do: line });
    }
    return root;
  }

  const playing = new Set();
  let depth = 0;
  function runText(text, title) {
    if (depth > 4) { say(`${title} stopped: macros are running each other in a circle`, "warn"); return false; }
    const run = { title, stopped: false, timer: null };
    playing.add(run);
    const pause = s => new Promise(done => { run.timer = setTimeout(done, s * 1000); run.wake = done; });
    // Straight through until there's a wait, so a macro without one is done
    // when this returns. It stays where it was started: the stage, or a cue
    // being edited blind.
    const command = window.LXStage.bind(line => { depth++; try { window.parseCommand(line); } catch (e) { say(`${title}: “${line}” failed: ${e.message}`, "error"); } finally { depth--; } });
    const play = steps => {
      let i = 0;
      const next = () => {
        while (i < steps.length && !run.stopped) {
          const step = steps[i++];
          if (step.do) command(step.do);
          else if (step.wait != null) return pause(step.wait).then(next);
          else {
            let n = 0;
            const again = () => {
              while (n < step.repeat && !run.stopped) {
                n++;
                const waiting = play(step.steps);
                // Nothing to wait for in a "forever": breathe, or the desk would lock up.
                if (waiting) return waiting.then(again);
                if (step.repeat === Infinity) return pause(0.05).then(again);
              }
              return null;
            };
            const waiting = again();
            if (waiting) return waiting.then(next);
          }
        }
        return null;
      };
      return next();
    };
    const finish = () => { playing.delete(run); window.LXTools?.refresh(); };
    const waiting = play(parse(text));
    if (waiting) waiting.then(finish); else finish();
    return true;
  }

  function run(ref) {
    const macro = typeof ref === "object" ? ref : find(ref);
    if (!macro) return say(`There's no macro ${ref}`, "warn"), false;
    if (!macro.text) return say(`Macro ${macro.number} is empty`, "warn"), false;
    say(`Macro ${macro.number} “${macro.name}”`);
    return runText(macro.text, `Macro ${macro.number}`);
  }
  function stopAll(quiet = false) {
    const n = playing.size;
    playing.forEach(r => { r.stopped = true; clearTimeout(r.timer); r.wake?.(); });
    playing.clear();
    if (n) window.LXTools?.refresh();
    if (!quiet) say(n ? `Stopped ${n} macro${n === 1 ? "" : "s"}` : "No macro is running", n ? "ok" : "info");
    return n;
  }

  // --------------------------------------------------------------- learn

  let learning = null; // { name, lines }
  function learn(name) {
    learning = { name: clean(name) || `Macro ${nextNumber()}`, lines: [] };
    window.LXTools?.refresh();
    return say(`Learning “${learning.name}”: type the commands, then learn stop`, "info");
  }
  function learnStop() {
    if (!learning) return say("Not learning a macro — learn macro NAME starts", "warn");
    const { name, lines } = learning;
    learning = null;
    if (!lines.length) { window.LXTools?.refresh(); return say("Nothing was typed, so no macro was made", "warn"); }
    const macro = save(name, lines.join("\n"));
    return say(`Macro ${macro.number} “${macro.name}”: ${lines.length} command${lines.length === 1 ? "" : "s"}. macro ${macro.number} plays it`);
  }
  // Each typed command, as it's run (js/tool-commands.js). Not what a macro types.
  const heard = raw => { if (learning && !depth) learning.lines.push(raw); };

  window.LXMacros = Object.freeze({ list: macros, find, save, remove, run, runText, stopAll, parse, learn, learnStop, heard, learning: () => learning?.name || null, playing: () => [...playing].map(r => r.title) });
})();
