"use strict";

// The command line's one way in.
//
// Every typed command (and GO, palettes, the remote, QLab Connect…) goes
// through window.parseCommand. Files used to add their commands by replacing
// it with a wrapper around whatever was there before, so a command passed
// through about twenty wrappers in an order set by which file happened to
// install first, some on timers. One file was wrapped in twice, and a file
// that installed late could drop out of the chain without anyone noticing.
//
// Now each file registers here:
//
//   LXCommands.use("palette", previous => function (raw) {
//     if (/^palette\s+\d+$/i.test(raw)) return applyPalette(raw);
//     return previous.apply(this, arguments);   // not mine: pass it on
//   });
//
// `previous` is everything after this handler in ORDER, ending with the core
// parser in js/commands.js. The order is written down once, below, and
// doesn't depend on when a file loads. Assigning window.parseCommand directly
// no longer works and logs an error saying who tried.
(() => {
  if (window.LXCommands) return;

  // First asked first. A command not taken by one of these reaches the core.
  // This is the order the wrappers ended up in on a normal launch.
  const ORDER = [
    "sound-light",        // sound, listen, party, dj, os2l, serato, link
    "show-control",       // timecode / tc, MSC
    "effect-chase",       // new effect, run effect N, run chase N
    "playback-master",    // rate 150, freeze, times off, learn alerts, cue 5 allfade
    "show-edit",          // undo show, record only cue 5
    "effect-builder",     // effect builder
    "patch-tools",        // dmx, check address, note 5, export patch
    "faders",             // fader 3 at 80 time 5
    "rig",                // rig 5 flip pan / curve / preheat, lamp on
    "gels",               // lee 201, rosco 02, gels
    "cue-parts",          // cue 5 part 2 …, record cue 5 part 2
    "cue-photos",         // photo, photo cue 5
    "manual-fade",        // manual
    "show-lock",          // lock, unlock
    "timed-events",       // at 18:30 macro 1, events
    "pixels",             // pixels 1 go
    "osc",                // osc /go
    "other-shows",        // compare show, import show
    "select-tools",       // odd, every 3, query, red thru blue, warmer, staging, cue 5 delay 0 thru 3
    "tools",              // other cue lists, blind 5, presets, macros, park, spots
    "groups",             // group Front = 1 thru 6, record / rename / delete group, add 7 to Front
    "command-line",       // undo/redo, selections and levels, sneak, info, help, focus…
    "fast-programming",   // fans, copy light, highlight, effects by type
    "visualizer-link",    // curtain open/close
    "show-tools",         // clean up, cue sheet, update cue N track
    "showfile",           // save / open / new show
    "target",             // target create/aim/capture/release, targets
    "auto-create",        // auto create …
    "palette",            // palette N, update/delete palette N
    "target-fixtures",    // target aim NAME 1 thru 4
    "blackout-guard",     // blackout / full: keeps the blackout flag right
    "extra-commands",     // stats, check, and the error log
    "bulk-delete",        // delete cues 1 thru 5, delete all palettes
    "cue-inspector",      // cue timing commands
    "fixture-editor",     // fixture editor
    "feedback",           // suggestion, bug report
    "palette-names",      // record/update/apply/delete palette NAME, list palettes
    "cue-programming"     // update/rename/copy/follow cue
  ];
  const rank = name => {
    const i = ORDER.indexOf(name);
    return i < 0 ? ORDER.length : i; // unknown names: just before the core
  };

  const handlers = []; // { name, fn } in ORDER
  let core = null;

  function runFrom(index, self, args) {
    const handler = handlers[index];
    if (handler) return handler.fn.apply(self, args);
    if (typeof core === "function") return core.apply(self, args);
    return undefined;
  }

  function use(name, factory) {
    name = String(name);
    if (handlers.some(h => h.name === name)) return false; // once each
    const entry = { name, fn: null };
    // What comes after this handler, looked up each time, so handlers that
    // register later still slot into the right place.
    const previous = function (...args) {
      return runFrom(handlers.indexOf(entry) + 1, this, args.length ? args : [""]);
    };
    entry.fn = factory(previous);
    if (typeof entry.fn !== "function") throw new TypeError(`LXCommands.use("${name}"): the factory must return a function`);
    const at = handlers.findIndex(h => rank(h.name) > rank(name));
    handlers.splice(at < 0 ? handlers.length : at, 0, entry);
    return true;
  }

  function dispatch(raw) {
    return runFrom(0, this, arguments.length ? [...arguments] : [""]);
  }

  Object.defineProperty(window, "parseCommand", {
    configurable: false,
    enumerable: true,
    get: () => dispatch,
    set: value => {
      console.error("[COMMANDS] window.parseCommand was assigned directly and the change was ignored. Use LXCommands.use(name, previous => handler) instead.", value, new Error().stack);
    }
  });

  window.LXCommands = Object.freeze({
    use,
    setCore(fn) { if (typeof fn === "function") core = fn; },
    has: name => handlers.some(h => h.name === name),
    // For tests and the "status" command: who's in the chain, in order.
    list: () => handlers.map(h => h.name).concat(core ? ["core"] : [])
  });
})();
