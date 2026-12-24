"use strict";

/*
 * Show lock: GO and Back work, and nothing else can be changed by a stray
 * click, key, MIDI knob or phone.
 *
 *   lock        lock now (asks for an optional PIN)
 *   unlock      or click the red LOCKED button
 *
 * Still allowed when locked: GO, Back (buttons and keys), the manual
 * crossfade, looking at other pages, scrolling, emergency white, and, if you
 * tick it, the Faders page. Cues, follows, timecode, QLab, timed events and
 * macros a cue runs all carry on: only what a person touches is stopped, so
 * the check is where clicks, keys, MIDI and the phone come in, not on the
 * commands themselves.
 *
 * It's for accidents, not a security lock: restarting Light Spark unlocks it.
 *
 *   lock screen           your own picture over every screen, opened with a fingerprint
 *   lock screen picture   choose that picture
 *
 * The covers are the app's own windows (../lock-screen.js). While they're up
 * nothing here can be touched at all; the phone, MIDI GO and QLab still work.
 */
(function () {
  if (window.LXLock) return;
  const say = (m, t = "ok") => (window.log?.(m, t), true);
  let on = false, covered = false, pin = "", faders = false, asking = false, toldAt = 0;

  const GO = "#btnCueGo,#btnCueBack,[data-cl='go'],[data-cl='back'],.st-gobar [data-act='go'],.st-gobar [data-act='back']";
  const LOOK = ".nav-link,#btnEmergencyWhite,#lxLockBtn,.mx,.lxw-bar,.cmd-ticker";
  const allowed = el => Boolean(el?.closest?.(`${GO},${LOOK}`) || (faders && el?.closest?.("#page-faders [data-track],#page-faders [data-flash],#page-faders .fd-page")) || (asking && el?.closest?.(".lx-ask-back")));
  const typing = el => Boolean(el?.closest?.("input, textarea, select, [contenteditable='true']"));

  function keyAllowed(e) {
    if (asking && e.target?.closest?.(".lx-ask-back")) return true;
    if (typing(e.target)) return false;
    // A focused button and Space or Enter is a click on it.
    if (e.metaKey || e.ctrlKey || e.altKey) return false;
    const go = window.LXPrefs?.get("goKey") ?? "space", back = window.LXPrefs?.get("backKey") ?? "off";
    if (go === "space" && e.code === "Space") return true;
    if (go === "shift" && e.key === "Shift") return true;
    return (back === "left" && e.key === "ArrowLeft") || (back === "backspace" && e.key === "Backspace");
  }
  // Would this be stopped?
  const blocks = e => covered || on && (/^key/.test(e.type) ? !keyAllowed(e) : !allowed(e.target));

  function told() { if (Date.now() - toldAt > 3000) { toldAt = Date.now(); say("🔒 The show is locked. Click LOCKED at the top to unlock", "warn"); } const b = document.getElementById("lxLockBtn"); b?.classList.remove("nudge"); void b?.offsetWidth; b?.classList.add("nudge"); }
  const guard = e => {
    if (!(on || covered) || !e.isTrusted || !blocks(e)) return; // (the console's own clicks, from MIDI GO say, aren't trusted events)
    e.preventDefault(); e.stopImmediatePropagation();
    if (e.type === "pointerdown" || e.type === "keydown") told();
  };
  for (const type of ["pointerdown", "pointerup", "mousedown", "mouseup", "click", "dblclick", "contextmenu", "touchstart", "keydown", "keyup", "keypress", "beforeinput", "dragstart", "drop", "change", "paste"]) window.addEventListener(type, guard, { capture: true, passive: false });
  // Space on a focused button would press it as well as GO.
  window.addEventListener("keydown", e => { if (on && !asking && e.isTrusted) document.activeElement?.blur?.(); }, true);

  function draw() {
    const b = document.getElementById("lxLockBtn");
    if (!b) return;
    b.classList.toggle("on", on);
    b.textContent = on ? "🔒 LOCKED" : "🔓 LOCK";
    b.title = on ? "Click to unlock the show" : "Lock the show: only GO and Back work";
    document.documentElement.toggleAttribute("data-show-locked", on);
    // The Studio layout has no top bar: there it floats while locked, or you couldn't unlock.
    const float = on && Boolean(window.LXStudio?.isOn?.()), home = float ? document.body : document.querySelector(".topbar-status");
    b.classList.toggle("float", float);
    if (home && b.parentElement !== home) home.appendChild(b);
  }
  function set(value, options = {}) {
    on = Boolean(value);
    if (on) { pin = String(options.pin || ""); faders = Boolean(options.faders); document.activeElement?.blur?.(); }
    else pin = "";
    draw();
    return on;
  }
  async function ask(title, fields, options) {
    asking = true;
    try { return await window.LXAsk?.(title, fields, options); } finally { asking = false; }
  }
  // ---- your picture over every screen
  const screens = window.LXLockScreen;
  const HOW = "lx-lock-how";
  async function choosePicture() {
    const r = await screens.choosePicture();
    if (r?.error) say(r.error, "warn");
    else if (r) say(`Lock screen picture: ${r.picture.name}`);
    return Boolean(r && !r.error);
  }
  async function screen(options = {}) {
    if (!screens) return say("Covering every screen works in the Light Spark app only", "warn");
    if (covered || asking) return covered;
    const now = await screens.state();
    let code = "";
    if (!now.touch) {
      const a = await ask("Lock every screen", [{ key: "pin", label: "PIN to unlock", value: "", type: "password" }], { ok: "Lock", message: "The fingerprint button isn't available, so it needs a PIN this time." });
      if (!a) return false;
      code = a.pin.trim();
      if (!code) return say("It needs a PIN, or you couldn't unlock it", "warn"), false;
    } else if (!now.picture && !options.plain) return choose("picture");
    window.LXBlindEdit?.close?.(true);
    const r = await screens.lock({ pin: code });
    if (!r?.ok) say(`The screens couldn't be locked${r?.error ? `: ${r.error}` : ""}`, "warn");
    return Boolean(r?.ok);
  }
  // Which lock, and which picture.
  async function choose(how) {
    const now = await screens.state(), have = now.picture;
    const a = await ask("Lock", [
      { key: "how", label: "Lock", type: "select", value: how || localStorage.getItem(HOW) || "picture", options: [["picture", "Every screen, with a picture"], ["go", "Everything except GO and Back"]] },
      { key: "picture", label: "Picture", type: "select", value: have ? "keep" : "new", options: [...(have ? [["keep", have.name]] : []), ["new", have ? "Choose another…" : "Choose one…"], ["ice", "Ice (built in)"]] }
    ], { ok: "Lock", message: `Cues and lights carry on. ${now.touch ? "A picture lock opens with your fingerprint." : "The fingerprint button isn't available, so a picture lock asks for a PIN."}` });
    if (!a) return false;
    localStorage.setItem(HOW, a.how);
    if (a.how === "go") return lockShow();
    if (a.picture === "new" && !(await choosePicture())) return false;
    if (a.picture === "ice") await screens.clearPicture();
    return screen({ plain: true });
  }
  function cover(value) {
    covered = Boolean(value);
    document.activeElement?.blur?.();
    say(covered ? "🔒 Every screen is locked" : "🔓 Unlocked");
  }
  function unlockFromPhone() { set(false); if (covered) cover(false); say("🔓 Unlocked from the phone"); }
  screens?.on(value => { if (value !== covered) cover(value); });
  screens?.state().then(s => { if (s?.locked) cover(true); }).catch(() => {}); // the page restarted while locked

  const lock = () => (on ? true : screens ? choose() : lockShow());
  async function lockShow() {
    if (on) return true;
    const a = await ask("Lock the show", [{ key: "faders", label: "Faders page", type: "select", value: "no", options: [["no", "Locked too"], ["yes", "Still works"]] }, { key: "pin", label: "PIN to unlock (optional)", value: "" }],
      { ok: "Lock", message: "GO, Back and emergency white still work. Everything else on this computer, the phone remote and MIDI is stopped until you unlock." });
    if (!a) return false;
    window.LXBlindEdit?.close?.(true);
    set(true, { pin: a.pin.trim(), faders: a.faders === "yes" });
    return say(`🔒 Show locked: only GO and Back work${pin ? ", and it needs your PIN to unlock" : ""}`);
  }
  async function unlock() {
    if (!on || asking) return !on;
    const a = await ask("Unlock the show?", pin ? [{ key: "pin", label: "PIN", value: "", type: "password" }] : [], { ok: "Unlock", safe: !pin, message: "Everything can be changed again." });
    if (!a) return false;
    if (pin && a.pin.trim() !== pin) { say("That's not the PIN", "warn"); return false; }
    set(false);
    return say("🔓 Show unlocked");
  }

  (function install(tries = 0) {
    const status = document.querySelector(".topbar-status");
    if (!status) { if (tries < 60) setTimeout(() => install(tries + 1), 200); return; }
    const st = document.createElement("style");
    st.textContent = `#lxLockBtn{min-height:26px;padding:0 10px;border:1px solid var(--border-strong);border-radius:6px;background:#0d1418;color:#9fb0ac;font-size:10px;font-weight:800;letter-spacing:.4px;white-space:nowrap;cursor:pointer}
      #lxLockBtn.on{background:#8f2222;border-color:#d64545;color:#fff}#lxLockBtn.nudge{animation:lxLockNudge .35s}
      #lxLockBtn.float{position:fixed;top:10px;left:50%;margin-left:-50px;width:100px;min-height:30px;z-index:99990}
      @keyframes lxLockNudge{25%{transform:translateX(-4px)}75%{transform:translateX(4px)}}
      html[data-show-locked] .workspace,html[data-show-locked] .bottom-row{filter:saturate(.75)}`;
    document.head.appendChild(st);
    const b = document.createElement("button");
    b.type = "button"; b.id = "lxLockBtn";
    b.addEventListener("click", () => (on ? unlock() : lock()));
    status.appendChild(b);
    draw();
  })();

  window.LXCommands.use("show-lock", previous => function (raw) {
    const text = String(raw ?? "").trim();
    if (/^lock(?: (?:the )?(?:show|desk|console))?$/i.test(text)) { lock(); return true; }
    if (/^lock (?:the )?screens?$/i.test(text)) { screen(); return true; }
    if (/^lock (?:the )?screens? picture$/i.test(text)) { if (screens) choosePicture(); else screen(); return true; }
    if (/^unlock(?: (?:the )?(?:show|desk|console))?$/i.test(text)) { unlock(); return true; }
    return previous.apply(this, arguments);
  });

  // For what doesn't come through this window's clicks and keys: may a MIDI
  // control, the phone or the menu bar do this? Says so once if not.
  const allows = what => { if (!(on || covered) || ["go", "back", "blackout"].includes(what) || (what === "fader" && faders && !covered)) return true; if (!covered) told(); return false; };
  window.LXLock = Object.freeze({ lock, unlock, set, screen, cover, unlockFromPhone, on: () => on || covered, allows, blocks });
})();
