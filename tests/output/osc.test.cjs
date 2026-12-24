"use strict";
// OSC in and out (desk-link.js): what each message means, and that one sent
// really arrives, and reads back the same.
const assert = require("assert"), dgram = require("dgram");
const { commandFor, decodeOsc, encodeOsc, sendOsc } = require("../../desk-link.js");
const means = (address, ...args) => commandFor({ address, args });

(async () => {
  assert.deepStrictEqual(means("/lightspark/light/5/level", 50), { kind: "level", light: 5, value: 50 });
  assert.deepStrictEqual(means("/lightspark/light/5/fader", 0.5), { kind: "level", light: 5, value: 50 });
  assert.deepStrictEqual(means("/lightspark/group/front_wash/level", 20), { kind: "level", group: "front wash", value: 20 });
  assert.deepStrictEqual(means("/lightspark/light/5/colour", 300, 0, 10), { kind: "colour", light: 5, rgb: [255, 0, 10] });
  assert.deepStrictEqual(means("/lightspark/light/5/color", "Red"), { kind: "colour", light: 5, name: "red" });
  assert.deepStrictEqual(means("/lightspark/master", 80), { kind: "master", value: 80 });
  assert.deepStrictEqual(means("/lightspark/list/2/go"), { kind: "list", number: 2, action: "go" });
  assert.strictEqual(means("/lightspark/list/2/go", 0), null); // the button being let go
  assert.deepStrictEqual(means("/lightspark/macro/1", 1), { kind: "macro", number: 1 });
  assert.strictEqual(means("/lightspark/light/abc/level", 50), null);
  assert.strictEqual(means("/lightspark/light/5/level"), null);
  assert.ok(means("/lightspark/go"), "GO still works");
  console.log("ok   levels, colours, lists and macros are understood");

  // As sent to an ETC Eos.
  assert.deepStrictEqual(means("/eos/cue/5/fire"), { kind: "cue", playback: null, cue: "5" });
  assert.deepStrictEqual(means("/eos/cue/1/5.5/fire"), { kind: "cue", playback: null, cue: "5.5" });
  assert.deepStrictEqual(means("/eos/cue/2/5/fire", 1), { kind: "command", text: "go 2/5" });
  assert.deepStrictEqual(means("/eos/key/go_0", 1), { kind: "go" });
  assert.deepStrictEqual(means("/eos/key/go_0", 0), { kind: "nothing" }); // let go
  assert.deepStrictEqual(means("/eos/newcmd", "Chan 1 Thru 5 At 50#"), { kind: "command", text: "1 thru 5 @ 50" });
  assert.deepStrictEqual(means("/eos/cmd", "Go To Cue %1 Enter", 7), { kind: "command", text: "go 7" });
  assert.deepStrictEqual(means("/eos/newcmd", "Chan 1"), { kind: "nothing" });
  assert.deepStrictEqual(means("/eos/cmd", "At Full #"), { kind: "command", text: "1 @ full" });
  assert.deepStrictEqual(means("/eos/chan/5", 50), { kind: "level", light: 5, value: 50 });
  assert.deepStrictEqual(means("/eos/user/1/chan/5/full"), { kind: "level", light: 5, value: 100 });
  assert.deepStrictEqual(means("/eos/sub/3", 0.5), { kind: "fader", number: 3, value: 50 });
  assert.deepStrictEqual(means("/eos/sub/3/fire", 0), { kind: "flash", number: 3, on: false });
  assert.deepStrictEqual(means("/eos/color/hs", 400, 50), { kind: "colour", selected: true, hs: [40, 50] });
  assert.deepStrictEqual(means("/eos/param/pan", 50), { kind: "param", key: "pan", value: 50 });
  assert.strictEqual(means("/eos/wheel/pan", 1), null);
  console.log("ok   messages made for an Eos are understood");

  const socket = dgram.createSocket("udp4");
  await new Promise(done => socket.bind(0, "127.0.0.1", done));
  const got = new Promise((done, fail) => { socket.once("message", done); setTimeout(() => fail(new Error("nothing arrived")), 3000).unref(); });
  const sent = await sendOsc({ host: "127.0.0.1", port: socket.address().port, address: "/cue/5/start", args: ["Déjà", { i: -3 }, { f: 0.5 }] });
  assert.deepStrictEqual(sent, { ok: true });
  const packet = await got;
  assert.strictEqual(packet.length % 4, 0);
  const back = [].concat(decodeOsc(packet))[0];
  assert.strictEqual(back.address, "/cue/5/start");
  assert.deepStrictEqual(back.args, ["Déjà", -3, 0.5]);
  assert.ok((await sendOsc({ host: "127.0.0.1", port: 99999, address: "/x" })).error);
  assert.ok((await sendOsc({ host: "127.0.0.1", port: 53000, address: "no slash" })).error);
  assert.ok(encodeOsc("/a").length % 4 === 0);
  socket.close();
  console.log("ok   a message sent arrives as it was written");
})().catch(e => { console.error(`FAIL ${e.stack}`); process.exit(1); });
