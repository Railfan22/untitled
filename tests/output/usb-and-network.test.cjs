"use strict";

// Tests multi-output.js (what goes down the USB cable and out to Art-Net and
// sACN) with a pretend USB port and network, so it needs no hardware and
// sends nothing.
const assert = require("assert");
const Module = require("module");

const usb = [];      // what the USB port was told, with times
const packets = [];  // what would have gone out on the network
let client = null;   // the console page's end of the connection

class SerialPort {
  static list() { return Promise.resolve([]); }
  constructor(options) { this.options = options; this.isOpen = false; this.writable = true; }
  on() {}
  open(done) { this.isOpen = true; done(); }
  close(done) { this.isOpen = false; done?.(); }
  set(options, done) { usb.push({ at: performance.now(), brk: options.brk }); done(); }
  write(data, done) { usb.push({ at: performance.now(), data: Buffer.from(data) }); done(); }
  drain(done) { done(); } // many USB interfaces say "sent" straight away
}
class Server {
  constructor() { this.clients = new Set(); }
  on(event, handler) {
    if (event !== "connection") return;
    const handlers = {};
    handler({ send() {}, on(name, fn) { handlers[name] = fn; } });
    client = message => handlers.message(JSON.stringify(message));
  }
  close() {}
}
const socket = () => ({ on() {}, off() {}, close() {}, setBroadcast() {}, bind(_port, _host, ready) { ready?.(); }, send(data, port, target) { packets.push({ data: Buffer.from(data), port, target }); } });
const pretend = { serialport: { SerialPort }, ws: Object.assign(class {}, { Server, OPEN: 1 }), dgram: { createSocket: socket } };
const load = Module._load;
Module._load = function (name, ...rest) { return pretend[name] || load.call(this, name, ...rest); };

// Timers are kept so the test can fire them itself.
const timers = new Set();
const realSetInterval = global.setInterval, realClearInterval = global.clearInterval;
global.setInterval = (fn, ms) => { const t = { fn, ms }; timers.add(t); return t; };
global.clearInterval = t => timers.delete(t);
const log = console.log; console.log = () => {};
const service = require("../../multi-output.js");
console.log = log;

const wait = ms => new Promise(done => setTimeout(done, ms));
const levels = (...values) => Object.assign(new Array(512).fill(0), values);
async function configure(...outputs) {
  console.log = () => {};
  await client({ type: "MULTI_OUTPUT_CONFIG", outputs });
  await wait(5);
  console.log = log;
}
// Fires the output timers every 2 ms for a while, as macOS can when the app
// isn't in front and its timers come in bunches.
async function hammer(ms) {
  const tick = realSetInterval(() => { for (const t of [...timers]) if (t.ms < 1000) t.fn(); }, 2);
  await wait(ms);
  realClearInterval(tick);
  await wait(40);
}

(async () => {
  client({ type: "MULTI_OUTPUT_MODE", mode: "LIVE" });
  client({ type: "MULTI_DMX_UPDATE", universes: { 1: levels(255, 10, 20), 2: levels(7, 8, 9) } });

  await configure({ id: "usb", protocol: "usb", usbDevice: "/dev/pretend", universe: 1, source: 1, refreshRate: 40, enabled: true });
  await hammer(60);
  assert.strictEqual(usb.filter(e => e.data).length, 0, "an unauthenticated LIVE request enabled USB output");
  service.setLicenseTier("live");
  client({ type: "MULTI_OUTPUT_MODE", mode: "LIVE" });
  await hammer(400);
  const frames = usb.filter(e => e.data);
  assert(frames.length >= 5, `only ${frames.length} USB frames were sent`);
  assert.strictEqual(frames[0].data.length, 513, "a DMX frame is a start code and 512 levels");
  assert.deepStrictEqual([...frames[0].data.subarray(0, 4)], [0, 255, 10, 20]);
  for (let i = 0; i < usb.length - 1; i++) {
    if (!usb[i].data) continue;
    const gap = usb[i + 1].at - usb[i].at;
    assert(usb[i + 1].brk === true, "each frame must start with a break");
    assert(gap >= 22.6, `a USB frame was cut short after ${gap.toFixed(1)} ms (it takes 22.6): the lights would flicker`);
  }
  console.log("ok   USB: whole frames, never cut short");

  client({ type: "MULTI_OUTPUT_MODE", mode: "BLIND" });
  usb.length = 0; await hammer(80);
  assert.strictEqual(usb.length, 0, "USB kept sending in Blind");
  client({ type: "MULTI_OUTPUT_MODE", mode: "LIVE" });
  console.log("ok   USB: nothing is sent in Blind");

  service.setLicenseTier("free");
  client({ type: "MULTI_OUTPUT_MODE", mode: "LIVE" });
  usb.length = 0; await hammer(60);
  assert.strictEqual(usb.filter(e => e.data).length, 0, "LIVE mode was enabled after trusted license state was revoked");
  service.setLicenseTier("live");
  client({ type: "MULTI_OUTPUT_MODE", mode: "LIVE" });

  packets.length = 0;
  await configure({ id: "art", protocol: "artnet", universe: 1, source: 2, target: "127.0.0.1", enabled: true });
  const art = packets.find(p => p.port === 6454)?.data;
  assert(art, "no Art-Net was sent");
  assert.strictEqual(art.toString("ascii", 0, 7), "Art-Net");
  assert.deepStrictEqual([art.readUInt16LE(8), art.readUInt16LE(14), art.readUInt16BE(16), ...art.subarray(18, 21)], [0x5000, 1, 512, 7, 8, 9]);
  console.log("ok   Art-Net: right universe and levels");

  packets.length = 0;
  await configure({ id: "sacn", protocol: "sacn", universe: 2, source: 2, multicast: true, enabled: true });
  const sacn = packets.find(p => p.port === 5568);
  assert(sacn, "no sACN was sent");
  assert.strictEqual(sacn.target, "239.255.0.2");
  assert.deepStrictEqual([sacn.data.length, sacn.data.readUInt16BE(113), sacn.data[125], ...sacn.data.subarray(126, 129)], [638, 2, 0, 7, 8, 9]);
  console.log("ok   sACN: right universe and levels");

  await service.shutdown();
  process.exit(0);
})().catch(error => { console.log = log; console.error(`FAIL ${error.message}`); process.exit(1); });
