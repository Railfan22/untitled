"use strict";

// A USB DMX dongle that drops out and comes back (multi-output.js), with
// pretend dongles that can be unplugged, moved, swapped and frozen.
const assert = require("assert"), Module = require("module");

const FTDI = { vendorId: "0403", productId: "6001" };
const plugged = new Map(); // path -> { serialNumber, busy, freeze, silent, port }
const plug = (path, serialNumber, more = {}) => plugged.set(path, { ...FTDI, serialNumber, ...more });
function unplug(path, { quiet = false } = {}) { // quiet: the computer doesn't say so, writes just fail
  const d = plugged.get(path); plugged.delete(path);
  if (d?.port) { d.port.dead = true; if (!quiet) { d.port.isOpen = false; d.port.emit("close"); } }
}
let sent = []; // { path, data }
let opens = 0;
class SerialPort {
  static async list() { return [...plugged].map(([path, d]) => ({ path: process.platform === "darwin" ? path.replace("/cu.", "/tty.") : path, vendorId: d.vendorId, productId: d.productId, serialNumber: d.serialNumber })); }
  constructor(o) { this.path = o.path; this.isOpen = false; this.writable = true; this.handlers = {}; }
  on(name, fn) { this.handlers[name] = fn; }
  emit(name, x) { this.handlers[name]?.(x); }
  open(done) {
    opens++;
    const d = plugged.get(this.path);
    setTimeout(() => {
      if (!d) return done(new Error(`No such file or directory, cannot open ${this.path}`));
      if (d.busy || d.port) return done(new Error("Resource temporarily unavailable, cannot lock port"));
      d.port = this; this.isOpen = true; done();
    }, 2);
  }
  close(done) { const d = plugged.get(this.path); if (d?.port === this) d.port = null; if (this.isOpen) { this.isOpen = false; setTimeout(() => this.emit("close"), 1); } done?.(); }
  set(_o, done) { this.dead ? done(new Error("ENXIO: device not configured")) : done(); }
  write(data, done) { if (plugged.get(this.path)?.freeze) return; if (this.dead) return done(new Error("ENXIO: device not configured")); sent.push({ path: this.path, data: Buffer.from(data) }); done(); }
  drain(done) { done(); }
}
let client, status = [];
class Server {
  constructor() { const ws = { readyState: 1, send: text => { const m = JSON.parse(text); if (m.type === "MULTI_OUTPUT_STATUS") status = m.outputs; }, on: (n, fn) => { this[n] = fn; } }; this.ws = ws; this.clients = new Set([ws]); }
  on(event, handler) { if (event === "connection") { handler(this.ws); client = m => this.message(JSON.stringify(m)); } }
  close() {}
}
const socket = () => ({ on() {}, off() {}, close() {}, setBroadcast() {}, bind(_p, _h, ready) { ready?.(); }, send() {} });
const pretend = { serialport: { SerialPort }, ws: Object.assign(class {}, { Server, OPEN: 1 }), dgram: { createSocket: socket } };
const load = Module._load; Module._load = function (name, ...rest) { return pretend[name] || load.call(this, name, ...rest); };
const real = { log: console.log, warn: console.warn, error: console.error };
console.log = console.warn = console.error = () => {};
const service = require("../../multi-output.js");

const wait = ms => new Promise(done => setTimeout(done, ms));
async function until(check, what, ms = 6000) { const end = Date.now() + ms; while (!check()) { if (Date.now() > end) throw new Error(`waited ${ms / 1000} s: ${what}`); await wait(10); } }
const levels = (...v) => Object.assign(new Array(512).fill(0), v);
const of = id => status.find(o => o.id === id) || {};
const usb = (id, path, more = {}) => ({ id, protocol: "usb", usbDevice: path, universe: 1, source: 1, refreshRate: 40, enabled: true, ...more });
const config = (...outputs) => client({ type: "MULTI_OUTPUT_CONFIG", outputs });
const test = async (name, fn) => { await fn(); real.log(`ok   ${name}`); };
// Named as each system names them. A Mac lists them as tty and opens them as cu.
const [A, B, C, D] = process.platform === "win32" ? ["COM3", "COM4", "COM5", "COM6"] : ["A", "B", "C", "D"].map(x => `/dev/cu.usbserial-${x}`);
const fresh = async () => { await config(); await wait(40); plugged.clear(); sent = []; };

(async () => {
  service.setLicenseTier("live");
  client({ type: "MULTI_OUTPUT_MODE", mode: "LIVE" });
  client({ type: "MULTI_DMX_UPDATE", universes: { 1: levels(10) } });

  await test("unplugged and put back: it carries on with the levels as they are now", async () => {
    plug(A, "S1"); await config(usb("u", A)); await until(() => sent.length > 2, "it never started");
    unplug(A); await wait(30); assert(!of("u").connected && of("u").lostAt, "it should say it's lost");
    client({ type: "MULTI_DMX_UPDATE", universes: { 1: levels(200) } }); // the show goes on
    await wait(1300); assert(!of("u").connected); sent = []; plug(A, "S1");
    const t = Date.now(); await until(() => sent.length, "it never came back"); assert(Date.now() - t < 2200, `took ${Date.now() - t} ms`);
    assert.strictEqual(sent[0].data[1], 200, "an old look was sent"); await wait(30); assert(of("u").connected && !of("u").lostAt && !of("u").error);
  });
  await test("a dongle the computer doesn't report as gone is noticed", async () => {
    unplug(A, { quiet: true }); await until(() => of("u").lostAt, "it never noticed", 1500); plug(A, "S1"); await until(() => of("u").connected, "it never came back");
  });
  await test("a frozen dongle is closed and opened again", async () => {
    plugged.get(A).freeze = true; await until(() => of("u").lostAt, "it never noticed", 4000);
    for (let i = 0; i < 20; i++) { await wait(100); assert(of("u").lostAt, "it isn't back until it takes a frame"); }
    plugged.get(A).freeze = false; sent = []; await until(() => sent.length && !of("u").lostAt, "it never came back");
  });
  await test("in another USB socket, it's found by its serial number", async () => {
    unplug(A); plug(B, "S1"); plug(C, "OTHER"); await until(() => of("u").connected, "it wasn't found"); assert.strictEqual(of("u").openedAs, B);
  });
  await test("a spare of the same model takes over, but never one another output has", async () => {
    await fresh(); plug(A, "S1"); plug(B, "S2"); await config(usb("u", A), usb("v", B)); await until(() => of("u").connected && of("v").connected, "both should start");
    unplug(A); await wait(1800); assert(!of("u").connected && of("v").connected, "it took the other output's dongle");
    plug(D, "S3"); await until(() => of("u").connected, "the spare wasn't used"); assert.strictEqual(of("u").openedAs, D); assert.strictEqual(of("v").openedAs, B);
  });
  await test("not plugged in when Light Spark starts: it starts when it's plugged in, wherever that is", async () => {
    await fresh(); await config(usb("w", A, { usbId: { ...FTDI, serialNumber: "S9" } })); await wait(1200); assert(!of("w").connected && of("w").error && !of("w").lostAt, "it was never connected, so it isn't lost");
    plug(B, "S9"); await until(() => of("w").connected, "it never started");
  });
  await test("switched off, or in Blind, it's left alone", async () => {
    await config(usb("w", A, { enabled: false })); await wait(30); const n = opens; await wait(1500); assert.strictEqual(opens, n, "it kept trying"); assert(!of("w").lostAt);
    await config(usb("w", A, { usbId: { ...FTDI, serialNumber: "S9" } })); await until(() => of("w").connected, "back on");
    client({ type: "MULTI_OUTPUT_MODE", mode: "BLIND" }); await wait(60); sent = []; unplug(B); await wait(20); plug(B, "S9"); await until(() => of("w").connected, "it reconnects in Blind too"); await wait(100); assert.strictEqual(sent.length, 0, "but sends nothing");
    client({ type: "MULTI_OUTPUT_MODE", mode: "LIVE" });
  });
  await test("settings changed while it's out, and pulled twenty times", async () => {
    unplug(B); await config(usb("w", A, { refreshRate: 25, usbId: { ...FTDI, serialNumber: "S9" } })); await wait(30); assert(of("w").lostAt, "still lost");
    plug(B, "S9"); await until(() => of("w").connected, "it never came back");
    for (let i = 0; i < 20; i++) { unplug(B); await wait(5); plug(B, "S9"); await until(() => of("w").connected, `pull ${i + 1}`); }
    sent = []; await wait(400); assert(sent.length >= 4 && sent.length <= 17, `${sent.length} frames in 0.4 s: one timer should be left running`);
  });
  await service.shutdown();
  process.exit(0);
})().catch(e => { real.error(`FAIL ${e.stack}`); process.exit(1); });
