"use strict";

// The lock screen (lock-screen.js) with pretend windows, screens and
// fingerprint reader, so running this never covers a real screen.
const assert = require("assert");
const { EventEmitter } = require("events");
const { spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { createLockScreen } = require("../../lock-screen.js");

const wait = ms => new Promise(r => setTimeout(r, ms));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "light-spark-lock-"));
let focused = null;
class Win extends EventEmitter {
  constructor(o) { super(); Object.assign(this, { o, b: { x: o.x, y: o.y, width: o.width, height: o.height }, visible: false, dead: false, sent: [] }); this.webContents = Object.assign(new EventEmitter(), { win: this, setIgnoreMenuShortcuts() {}, setWindowOpenHandler() {}, isLoading: () => false, send: (...a) => this.sent.push(a) }); setImmediate(() => this.emit("ready-to-show")); }
  static fromWebContents(c) { return c.win; }
  static getFocusedWindow() { return focused; }
  setAlwaysOnTop(...a) { this.level = a; } setVisibleOnAllWorkspaces() {} async loadFile() {}
  setBounds(b) { this.b = { ...b }; } getBounds() { return this.b; }
  isVisible() { return this.visible; } showInactive() { this.visible = true; } isDestroyed() { return this.dead; }
  focus() { focused = this; } destroy() { this.dead = true; if (focused === this) focused = null; }
}
const A = { id: 1, bounds: { x: 0, y: 0, width: 1512, height: 982 } }, B = { id: 2, bounds: { x: 1512, y: 0, width: 1323, height: 919 } }, C = { id: 3, bounds: { x: -1920, y: 0, width: 1920, height: 1080 } };
let displays = [A, B], chosen = null, hasTouch = true, finger = async () => {};
const handlers = {}, app = Object.assign(new EventEmitter(), { getPath: () => dir, focus() {} });
const screen = Object.assign(new EventEmitter(), { getAllDisplays: () => displays, getCursorScreenPoint: () => ({ x: 0, y: 0 }), getDisplayNearestPoint: () => displays[0] });
const electron = { app, BrowserWindow: Win, screen, ipcMain: { handle: (name, fn) => { handlers[name] = fn; } }, dialog: { showOpenDialog: async () => (chosen ? { filePaths: [chosen] } : { canceled: true }) }, systemPreferences: {}, powerSaveBlocker: { start: () => 1, stop() {} } };
const main = new Win(A.bounds); main.visible = true;
const lock = createLockScreen({ electron, main: () => main, touch: { can: () => hasTouch, ask: () => finger() } });
const call = (name, from, ...a) => handlers[name]({ sender: from.webContents }, ...a);
const quit = () => { let stopped = false; app.emit("before-quit", { preventDefault() { stopped = true; } }); return stopped; };

const tests = {
  "covers every screen, over everything but the Touch ID box": async () => {
    assert.deepStrictEqual(await call("lx-lock-on", main, {}), { ok: true }); await wait(20);
    const c = lock.covers(); assert.strictEqual(c.length, 2); assert(c.every(w => w.visible));
    assert.deepStrictEqual(c.map(w => w.b), [A.bounds, B.bounds]); assert.deepStrictEqual(c[0].level, [true, "screen-saver", -1]);
    assert.deepStrictEqual(main.sent.pop(), ["lx-lock-screen", true]); assert(c.includes(focused), "the keys should go to the lock");
  },
  "can't be quit, closed or opened by the page": async () => {
    assert(quit(), "it quit while locked");
    let stopped = false; lock.covers()[0].emit("close", { preventDefault() { stopped = true; } }); assert(stopped);
    assert.deepStrictEqual(await call("lx-lock-open", main), { ok: false }); assert(lock.locked());
    let blocked = false; lock.covers()[0].webContents.emit("before-input-event", { preventDefault() { blocked = true; } }, { meta: true, key: "q" }); assert(blocked, "⌘Q reached the app");
  },
  "a screen plugged in is covered, one unplugged is let go": async () => {
    displays = [A, B, C]; screen.emit("display-added"); await wait(20); assert.deepStrictEqual(lock.covers().map(w => w.b.x), [0, 1512, -1920]);
    displays = [A, C]; screen.emit("display-removed"); assert.deepStrictEqual(lock.covers().map(w => w.b.x), [0, -1920]);
  },
  "takes the keys back from another app": async () => {
    focused = null; lock.covers()[0].emit("blur"); await wait(120); assert(lock.covers().includes(focused));
  },
  "the wrong finger leaves it locked, the right one opens it": async () => {
    finger = async () => { throw new Error("cancelled"); };
    const r = await call("lx-lock-open", lock.covers()[0]); assert(!r.ok && /try again/.test(r.message)); assert(lock.locked());
    let asked = 0, yes; finger = () => { asked++; return new Promise(ok => { yes = ok; }); };
    const first = call("lx-lock-open", lock.covers()[0]); await call("lx-lock-open", lock.covers()[1]); assert.strictEqual(asked, 1, "one box at a time");
    yes(); assert.deepStrictEqual(await first, { ok: true }); assert(!lock.locked()); assert.strictEqual(lock.covers().length, 0);
    assert.deepStrictEqual(main.sent.pop(), ["lx-lock-screen", false]); assert(!quit(), "it should quit when it's not locked");
  },
  "a cover whose page never started can still be unlocked": async () => {
    lock.lock({}); finger = async () => {};
    const c = lock.covers()[0]; c.webContents.emit("before-input-event", { preventDefault() {} }, { type: "keyDown", key: "a" }); await wait(10); assert(!lock.locked());
    // Its own page has the key when it's running.
    lock.lock({}); const d = lock.covers()[0]; await call("lx-lock-state", d); d.webContents.emit("before-input-event", { preventDefault() {} }, { type: "keyDown", key: "a" }); await wait(10); assert(lock.locked());
    await call("lx-lock-open", d);
  },
  "the phone can open it, even with the Touch ID box up": async () => {
    let yes; finger = () => new Promise(ok => { yes = ok; });
    lock.lock({}); const box = call("lx-lock-open", lock.covers()[0]);
    lock.unlockFromPhone(); assert(!lock.locked()); assert.strictEqual(lock.covers().length, 0);
    lock.lock({}); yes(); assert.strictEqual((await box).ok, false); assert(lock.locked(), "an old box opened a new lock");
    lock.unlockFromPhone();
  },
  "no fingerprint button: a PIN, or it won't lock": async () => {
    hasTouch = false;
    assert.deepStrictEqual(lock.lock({}), { ok: false, needsPin: true }); assert(!lock.locked());
    lock.lock({ pin: "4321" }); const c = lock.covers()[0]; assert.strictEqual((await call("lx-lock-state", c)).pin, true);
    for (let i = 0; i < 5; i++) assert(/not the PIN/.test((await call("lx-lock-open", c, "1")).message));
    assert(/Wait/.test((await call("lx-lock-open", c, "4321")).message), "guessing should be slowed down");
    const now = Date.now; Date.now = () => now() + 31000; try { assert((await call("lx-lock-open", c, "4321")).ok); } finally { Date.now = now; }
    hasTouch = true;
  },
  "your picture is copied in, and the old one goes": async () => {
    const from = path.join(dir, "from"); fs.mkdirSync(from);
    const png = path.join(from, "Frozen #1.png"); fs.copyFileSync(path.join(__dirname, "../../assets/icon.png"), png);
    chosen = png; const r = await call("lx-lock-picture", main); assert.strictEqual(r.picture.name, "Frozen #1.png");
    fs.unlinkSync(png); assert.strictEqual(lock.state().picture.name, "Frozen #1.png", "it needed the original");
    chosen = path.join(from, "x.txt"); fs.writeFileSync(chosen, "no"); assert(/JPG/.test((await call("lx-lock-picture", main)).error)); assert(lock.state().picture, "a bad choice lost the picture");
    if (process.platform === "darwin") {
      chosen = path.join(from, "IMG_1.HEIC"); spawnSync("/usr/bin/sips", ["-s", "format", "heic", path.join(__dirname, "../../assets/icon.png"), "--out", chosen]);
      const h = await call("lx-lock-picture", main); assert(h.picture && /\.jpg\?/.test(h.picture.url), h.error);
      assert.strictEqual(fs.readdirSync(dir).filter(f => /^lock-picture/.test(f)).length, 1);
    }
    await call("lx-lock-picture", main, "clear"); assert.strictEqual(lock.state().picture, null);
  }
};
(async () => {
  let failed = 0;
  for (const [name, fn] of Object.entries(tests)) { try { await fn(); console.log(`ok   ${name}`); } catch (e) { failed++; console.log(`FAIL ${name}\n     ${e.stack}`); } }
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(`lock screen: ${Object.keys(tests).length - failed} of ${Object.keys(tests).length} passed`);
  process.exit(failed ? 1 : 0);
})();
