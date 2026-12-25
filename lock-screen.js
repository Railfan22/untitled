'use strict';

/*
 * The lock screen: your own picture over every screen until you touch the
 * fingerprint button (or, where there isn't one, type a PIN).
 *
 * It lives here, not in the page, so nothing the page does can open it. The
 * show carries on underneath: cues, follows, timecode, QLab and the lights.
 * Each screen gets a window of its own (lock/lock.html), one level below the
 * Touch ID box, which has to appear on top. A screen plugged in later is covered too.
 *
 * It keeps people off the desk; it isn't the Mac's own lock. Somebody who
 * forces the computer to restart gets past it.
 */
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { execFile } = require('child_process');

const TYPES = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'heic', 'heif'];
const MAX = 60 * 1024 * 1024;

function createLockScreen({ electron, main, mark = () => {}, touch = null }) {
  const { app, BrowserWindow, ipcMain, dialog, screen, systemPreferences, powerSaveBlocker } = electron;
  const mac = process.platform === 'darwin', linux = process.platform === 'linux';
  const dir = app.getPath('userData'), settings = path.join(dir, 'lock-screen.json');
  const covers = new Map(); // display id → window
  const ready = new WeakSet(); // covers whose page is running
  let locked = false, asking = false, pin = '', awake = null, watch = null, wrong = 0, waitUntil = 0, turn = 0;

  // Your fingerprint, or your Mac password in the same box after a few misses.
  const reader = touch || {
    can: () => { try { return Boolean(mac && systemPreferences.canPromptTouchID()); } catch (_) { return false; } },
    ask: () => systemPreferences.promptTouchID('unlock the lighting console')
  };

  // ------------------------------------------------------------ the picture
  function picture() {
    try {
      const { file, name } = JSON.parse(fs.readFileSync(settings, 'utf8')), full = path.join(dir, path.basename(file));
      return { name, url: `${pathToFileURL(full).href}?${Math.round(fs.statSync(full).mtimeMs)}` };
    } catch (_) { return null; }
  }
  // A copy is kept, so moving or deleting the original doesn't matter.
  async function setPicture(from) {
    const type = path.extname(from).slice(1).toLowerCase();
    if (!TYPES.includes(type)) throw new Error('Choose a JPG, PNG, WebP, GIF or HEIC picture');
    if (fs.statSync(from).size > MAX) throw new Error('That picture is over 60 MB');
    const heic = /^hei/.test(type), file = `lock-picture-${Date.now()}.${heic ? 'jpg' : type}`, to = path.join(dir, file);
    if (heic) { // iPhone photos: a web page can't show them, so they become JPGs
      if (!mac) throw new Error('Save that photo as a JPG first');
      await new Promise((done, fail) => execFile('/usr/bin/sips', ['-s', 'format', 'jpeg', from, '--out', to], { timeout: 30000 }, e => (e || !fs.existsSync(to) ? fail(new Error("That photo couldn't be opened")) : done())));
    } else fs.copyFileSync(from, to);
    clearPicture();
    fs.writeFileSync(settings, JSON.stringify({ file, name: path.basename(from) }));
    return picture();
  }
  function clearPicture() {
    try { fs.unlinkSync(path.join(dir, path.basename(JSON.parse(fs.readFileSync(settings, 'utf8')).file))); } catch (_) {}
    try { fs.unlinkSync(settings); } catch (_) {}
  }

  // ------------------------------------------------------------ the covers
  const isCover = win => Boolean(win) && [...covers.values()].includes(win);
  const live = () => [...covers.values()].filter(w => !w.isDestroyed());

  function cover(display) {
    const win = new BrowserWindow({
      ...display.bounds, show: false, frame: false, ...(mac ? { type: 'panel' } : {}), title: 'Locked', backgroundColor: '#06131f',
      movable: false, resizable: false, minimizable: false, maximizable: false, fullscreenable: linux, hasShadow: false, roundedCorners: false,
      enableLargerThanScreen: true, skipTaskbar: true,
      webPreferences: { preload: path.join(__dirname, 'lock', 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false }
    });
    covers.set(display.id, win);
    win.setAlwaysOnTop(true, 'screen-saver', -1); // over the menu bar and the Dock, under the Touch ID box
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
    win.setBounds(display.bounds);
    if (linux) win.setFullScreen?.(true); // else the desktop's own bars stay on top
    win.webContents.setIgnoreMenuShortcuts(true);
    win.webContents.on('before-input-event', (event, input) => {
      if (input.meta || input.control || input.alt) { event.preventDefault(); return; }
      // If the cover's own page didn't start, a key still brings up Touch ID: never a lock with no way out.
      if (input.type === 'keyDown' && !input.isAutoRepeat && !ready.has(win) && !pin) unlock();
    });
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', event => event.preventDefault());
    win.on('close', event => { if (locked) event.preventDefault(); });
    win.on('blur', () => setTimeout(hold, 80));
    win.webContents.on('render-process-gone', () => { mark('a lock screen crashed'); ready.delete(win); if (locked && !win.isDestroyed()) setTimeout(() => { if (locked && !win.isDestroyed()) win.reload(); }, 300); });
    win.once('ready-to-show', () => show(win));
    // Even if the picture never loads, the screen is covered.
    setTimeout(() => show(win), 1500);
    win.loadFile(path.join(__dirname, 'lock', 'lock.html')).catch(() => {});
    return win;
  }
  function show(win) {
    if (!locked || win.isDestroyed() || win.isVisible()) return;
    win.showInactive();
    hold();
  }
  // One for each screen, as they are now.
  function arrange() {
    if (!locked) return;
    const displays = screen.getAllDisplays();
    for (const [id, win] of covers) if (win.isDestroyed() || !displays.some(d => d.id === id)) { covers.delete(id); if (!win.isDestroyed()) win.destroy(); }
    for (const d of displays) {
      const win = covers.get(d.id);
      if (!win) cover(d);
      else { const b = win.getBounds(); if (["x", "y", "width", "height"].some(k => b[k] !== d.bounds[k])) win.setBounds(d.bounds); }
    }
  }
  // Keys go to the lock, not to whatever is underneath (⌘Tab, or QLab coming forward).
  function hold() {
    if (!locked || asking) return;
    const up = live().filter(w => w.isVisible());
    if (!up.length || isCover(BrowserWindow.getFocusedWindow())) return;
    if (mac) app.focus({ steal: true });
    const at = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).id;
    (up.find(w => covers.get(at) === w) || up[0]).focus();
  }

  // ------------------------------------------------------------ lock and unlock
  const state = () => ({ locked, touch: reader.can(), pin: Boolean(pin), picture: picture() });
  function tell() {
    const win = main();
    if (win && !win.isDestroyed()) win.webContents.send('lx-lock-screen', locked);
  }
  function lock(options = {}) {
    if (locked) return { ok: true };
    const typed = String(options.pin || '').trim();
    if (!reader.can() && !typed) return { ok: false, needsPin: true };
    turn++; locked = true; asking = false; wrong = 0; waitUntil = 0;
    pin = reader.can() ? '' : typed;
    try { arrange(); } catch (error) { mark(`the lock screen failed: ${error.message}`); open(); return { ok: false, error: error.message }; }
    try { awake = powerSaveBlocker.start('prevent-display-sleep'); } catch (_) {}
    watch = setInterval(() => { if (asking) return; if (mac && app.isHidden?.()) app.show(); arrange(); for (const w of live()) if (!w.webContents.isLoading()) show(w); hold(); }, 1000);
    mark('screens locked'); tell();
    return { ok: true };
  }
  function open() {
    locked = false; asking = false; pin = '';
    clearInterval(watch);
    if (awake != null) { try { powerSaveBlocker.stop(awake); } catch (_) {} awake = null; }
    for (const win of live()) win.destroy();
    covers.clear();
    mark('screens unlocked'); tell();
    const win = main();
    if (win && !win.isDestroyed()) win.focus();
  }
  async function unlock(typed) {
    if (!locked) return { ok: true };
    if (pin) {
      if (Date.now() < waitUntil) return { ok: false, message: `Wait ${Math.ceil((waitUntil - Date.now()) / 1000)} seconds, then try again` };
      if (typed == null) return { ok: false, needsPin: true };
      if (String(typed).trim() !== pin) { if (++wrong % 5 === 0) waitUntil = Date.now() + 30000; return { ok: false, message: "That's not the PIN" }; }
      open(); return { ok: true };
    }
    if (asking) return { ok: false };
    asking = true;
    const mine = turn; // the phone may open it, and it may be locked again, while the box is up
    try { await reader.ask(); } catch (_) {
      if (mine !== turn || !locked) return { ok: false };
      asking = false; hold();
      return { ok: false, message: reader.can() ? 'Still locked. Click to try again' : "The fingerprint button isn't available. Open the laptop's lid, then click" };
    }
    if (mine !== turn) return { ok: false };
    if (locked) open();
    return { ok: true };
  }

  // From a paired phone, which has already checked its owner's face, finger or
  // passcode. main.js calls this straight from the phone's connection.
  function unlockFromPhone() {
    if (!locked) return;
    mark('unlocked from the phone');
    open();
  }

  screen.on('display-added', arrange); screen.on('display-removed', arrange); screen.on('display-metrics-changed', arrange);
  app.on('before-quit', event => { if (locked) { event.preventDefault(); mark('quit stopped: locked'); } });

  // Only the covers may ask to unlock, and only the console may lock.
  const fromCover = event => isCover(BrowserWindow.fromWebContents(event.sender));
  const fromMain = event => Boolean(main()) && event.sender === main().webContents;
  ipcMain.handle('lx-lock-state', event => { if (fromCover(event)) ready.add(BrowserWindow.fromWebContents(event.sender)); return (fromCover(event) || fromMain(event) ? state() : null); });
  ipcMain.handle('lx-lock-on', (event, options) => (fromMain(event) ? lock(options || {}) : { ok: false }));
  ipcMain.handle('lx-lock-open', (event, typed) => (fromCover(event) ? unlock(typed) : { ok: false }));
  ipcMain.handle('lx-lock-picture', async (event, what) => {
    if (!fromMain(event) || locked) return null;
    if (what === 'clear') { clearPicture(); return { picture: null }; }
    const result = await dialog.showOpenDialog(main(), { title: 'Choose a Lock Screen Picture', buttonLabel: 'Use This Picture', properties: ['openFile'], filters: [{ name: 'Pictures', extensions: TYPES }] });
    if (result.canceled || !result.filePaths?.[0]) return null;
    try { return { picture: await setPicture(result.filePaths[0]) }; } catch (error) { return { error: error.message }; }
  });

  return { lock, unlock, unlockFromPhone, state, setPicture, clearPicture, locked: () => locked, covers: live };
}

module.exports = { createLockScreen };
