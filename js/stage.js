"use strict";

/*
 * Two sets of light levels: the stage, and a cue being edited blind.
 *
 * Everything on the console reads and writes State.fixtureStates. While a cue
 * is being edited blind (js/blind-edit.js), that's the editor's own copy, so
 * every control works on the cue instead of the lights. Whatever belongs to
 * the show (GO, cue fades, follows, effects, chases, the DMX output) runs
 * inside LXStage.run(), which puts the stage's levels back for as long as it
 * takes. A fade or timer remembers which of the two it was started in
 * (js/clock.js), so both can be moving at once.
 *
 * With nothing being edited blind there's only the stage, and all of this
 * does nothing.
 *
 *   LXStage.run(fn)     run fn on the stage
 *   LXStage.bind(fn)    fn, always run where bind was called
 *   LXStage.editing()   is a cue being edited blind?
 *   LXStage.inEditor()  is State.fixtureStates the editor's right now?
 */
(() => {
  if (window.LXStage) return;
  const FIELDS = ["fixtureStates", "current", "fading", "fadeFinisher", "paletteRefs"];
  let editor = null, stage = null, depth = 0, session = 0;

  const take = () => Object.fromEntries(FIELDS.map(k => [k, State[k]]));
  const put = values => { for (const k of FIELDS) State[k] = values[k]; };
  const inEditor = () => Boolean(editor) && depth === 0;

  function run(fn) {
    if (!editor || depth) return fn();
    editor = take();
    put(stage);
    depth++;
    try { return fn(); } finally {
      depth--;
      // (If the editor was closed meanwhile, the stage just stays.)
      if (editor) { stage = take(); put(editor); }
    }
  }

  function bind(fn) {
    if (!inEditor()) return (...args) => run(() => fn(...args));
    const mine = session;
    // Something the editor started stops with it, or it would write to the stage.
    return (...args) => (editor && mine === session ? fn(...args) : undefined);
  }

  function begin(values) {
    if (editor) end();
    stage = take();
    editor = { fading: null, fadeFinisher: null, paletteRefs: null, ...values };
    session++;
    put(editor);
  }

  function end() {
    if (!editor) return;
    const values = depth ? editor : take();
    if (values.fading != null) window.LXClock?.cancel(values.fading);
    editor = null;
    session++;
    if (!depth) put(stage);
    stage = null;
  }

  window.LXStage = Object.freeze({ run, bind, begin, end, inEditor, editing: () => Boolean(editor) });
})();
