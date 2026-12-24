"use strict";

// QLab Connect link: lets QLab Connect (or anything else that speaks OSC)
// fire Light Spark the way it fires a Zero 88 ZerOS desk.
//
// QLab Connect sends a desk command when a QLab cue tagged "LX 5", "LXP 2",
// "LXR 2" or "LXM 3" starts. Point its lighting desk at this computer (port
// 8830 unless changed) and Light Spark answers the same messages:
//   /zeros/cue/go/5        GO cue 5            (/zeros/cue/go/1/5: playback 1, cue 5)
//   /zeros/playback/go/2   run chase 2
//   /zeros/playback/release/2  stop chase 2
//   /zeros/macro/3         run effect 3
// plus simple ones for other software: /go, /back, /stop, /cue/5/go,
// /lightspark/blackout.
//
// Levels and colours too, for TouchOSC, Companion and the like:
//   /lightspark/light/5/level 50     /lightspark/group/front/level 50
//   /lightspark/light/5/fader 0.5    /lightspark/light/5/colour 255 0 0  (or "red")
//   /eos/…   the common messages of an ETC Eos desk, so a show file, app or
//            QLab cue made for one works here (see eosCommand)
//   /lightspark/master 80            /lightspark/list/2/go    /lightspark/macro/1
//
// OSC over UDP (QLab Connect's default) or TCP, in whichever framing QLab
// Connect uses (SLIP with or without a leading END, or a 4-byte length).

const dgram = require("dgram");
const net = require("net");
const fs = require("fs");
const os = require("os");

const DEFAULTS = { enabled: false, port: 8830, localOnly: false };

// ---------------------------------------------------------------- OSC

function readString(buffer, offset) {
  let end = offset;
  while (end < buffer.length && buffer[end] !== 0) end++;
  const text = buffer.toString("utf8", offset, end);
  return [text, (end + 4) & ~3];
}

function decodeOsc(buffer) {
  const messages = [];
  if (!buffer || buffer.length < 4) return messages;
  if (buffer.toString("ascii", 0, 7) === "#bundle") {
    let offset = 16; // "#bundle\0" + timetag
    while (offset + 4 <= buffer.length) {
      const size = buffer.readInt32BE(offset);
      offset += 4;
      if (size <= 0 || offset + size > buffer.length) break;
      messages.push(...decodeOsc(buffer.subarray(offset, offset + size)));
      offset += size;
    }
    return messages;
  }
  let [address, offset] = readString(buffer, 0);
  if (!address.startsWith("/")) return messages;
  const args = [];
  if (offset < buffer.length && buffer[offset] === 44) { // ","
    let tags;
    [tags, offset] = readString(buffer, offset);
    for (const tag of tags.slice(1)) {
      if (tag === "i" && offset + 4 <= buffer.length) { args.push(buffer.readInt32BE(offset)); offset += 4; }
      else if (tag === "f" && offset + 4 <= buffer.length) { args.push(buffer.readFloatBE(offset)); offset += 4; }
      else if (tag === "s") { let s; [s, offset] = readString(buffer, offset); args.push(s); }
      else if (tag === "T") args.push(true);
      else if (tag === "F") args.push(false);
      else break;
    }
  }
  messages.push({ address, args });
  return messages;
}

// ETC Eos's own messages (its manual: Show Control, OSC). Also what it calls a
// user's: /eos/user/1/….  /eos/cmd "Chan 1 At 50#" runs a line; # or Enter ends
// it, and without one it waits for the rest, as on an Eos.
const EOS_WORDS = [[/\bchan(?:nel)?\b/gi, ""], [/\bthru\b/gi, "thru"], [/\bgo[ _]to[ _]cue\b/gi, "go"], [/\b(color|focus|intensity|beam)[ _]palette\b/gi, "palette"], [/\bsub\b/gi, "fader"], [/\bfull\b/gi, "full"], [/\bat\b/gi, "@"]];
function eosLine(text) {
  let t = String(text).replace(/[#\r\n]+$/, "").replace(/\benter\s*$/i, "");
  for (const [a, b] of EOS_WORDS) t = t.replace(a, b);
  return t.replace(/\s+/g, " ").trim();
}
let eosTyped = "";
function eosCommand(parts, args) {
  if (parts[0] === "user" && parts[1]) parts = parts.slice(2);
  const [what, a, b, c] = parts, v = Number(args[0]), plain = x => /^\d+(\.\d+)?$/.test(x || ""), pressed = args[0] == null || args[0] === true || v > 0;
  const line = text => ({ kind: "command", text });
  if (what === "cmd" || what === "newcmd") {
    let text = String(args[0] ?? "");
    // %1, %2… in it are the other arguments.
    text = text.replace(/%(\d)/g, (_, n) => String(args[Number(n)] ?? ""));
    if (what === "newcmd") eosTyped = "";
    const whole = `${eosTyped} ${text}`.slice(-500);
    if (!/(#|[\r\n]|\benter)\s*$/i.test(text)) { eosTyped = whole; return { kind: "nothing" }; }
    eosTyped = "";
    const said = eosLine(whole);
    return said ? line(said) : null;
  }
  if (what === "key" && a) {
    const key = { go: "go", go_0: "go", stop: "back", stop_back: "back", back: "back", blackout: "blackout" }[a];
    return key ? (pressed ? { kind: key } : { kind: "nothing" }) : null;
  }
  if (what === "cue") {
    // /eos/cue/5/fire, /eos/cue/<list>/<cue>/fire, /eos/cue/fire 5
    const n = b === "fire" && plain(a) ? [null, a] : c === "fire" && plain(a) && plain(b) ? [a, b] : a === "fire" && Number.isFinite(v) ? [null, String(Math.round(v * 1000) / 1000)] : null;
    if (!n) return null;
    if (!pressed && a !== "fire") return { kind: "nothing" };
    return n[0] && Number(n[0]) !== 1 ? line(`go ${n[0]}/${n[1]}`) : { kind: "cue", playback: null, cue: n[1] };
  }
  if (what === "macro" && b === "fire" && plain(a)) return pressed ? { kind: "macro", number: Number(a) } : { kind: "nothing" };
  if (what === "sub" && plain(a)) {
    if (b === "fire" || b === "bump") return { kind: "flash", number: Number(a), on: args[0] == null || v > 0 };
    return !b && Number.isFinite(v) ? { kind: "fader", number: Number(a), value: Math.max(0, Math.min(1, v)) * 100 } : null;
  }
  if ((what === "chan" || what === "group") && a) {
    let name = a; try { name = decodeURIComponent(name); } catch (_) {}
    if (what === "chan" && !/^\d+$/.test(name)) return null;
    const target = what === "chan" ? { light: Number(name) } : { group: name };
    if (!b) return Number.isFinite(v) ? { kind: "level", ...target, value: v } : line(what === "chan" ? name : `group ${name}`);
    if (b === "full" || b === "out") return pressed ? { kind: "level", ...target, value: b === "full" ? 100 : 0 } : { kind: "nothing" };
    return null;
  }
  if (what === "at") return a === "full" || a === "out" ? (pressed ? line(`@ ${a}`) : { kind: "nothing" }) : !a && Number.isFinite(v) ? line(`@ ${Math.max(0, Math.min(100, Math.round(v)))}`) : null;
  if (what === "color" && (a === "rgb" || a === "hs")) {
    const n = args.map(Number);
    if (a === "rgb" && n.length >= 3 && n.slice(0, 3).every(Number.isFinite)) return { kind: "colour", selected: true, rgb: n.slice(0, 3).map(x => Math.max(0, Math.min(1, x)) * 255) };
    if (a === "hs" && n.length >= 2 && n.slice(0, 2).every(Number.isFinite)) return { kind: "colour", selected: true, hs: [((n[0] % 360) + 360) % 360, Math.max(0, Math.min(100, n[1]))] };
    return null;
  }
  if (what === "param" && ["pan", "tilt", "zoom", "focus", "iris", "frost", "intensity"].includes(a) && !b && Number.isFinite(v)) return { kind: "param", key: a, value: v };
  if (what === "ping") return { kind: "ping", args };
  return null;
}

// What an OSC message asks Light Spark to do, or null.
function commandFor({ address, args }) {
  const parts = address.split("/").filter(Boolean).map(p => p.toLowerCase());
  const number = value => (value != null && /^\d+(\.\d+)?$/.test(String(value)) ? String(value) : null);
  if (parts[0] === "eos") return eosCommand(parts.slice(1), args);
  if (parts[0] === "zeros") {
    if (parts[1] === "cue" && parts[2] === "go") {
      // /zeros/cue/go/5 or /zeros/cue/go/<playback>/5
      const [a, b] = [number(parts[3]), number(parts[4])];
      if (b) return { kind: "cue", playback: a, cue: b };
      if (a) return { kind: "cue", playback: null, cue: a };
      if (number(args[0])) return { kind: "cue", playback: null, cue: number(args[0]) };
    }
    if (parts[1] === "playback" && number(parts[3])) {
      if (parts[2] === "go") return { kind: "chase", number: Number(parts[3]) };
      if (parts[2] === "release") return { kind: "release", number: Number(parts[3]) };
    }
    if (parts[1] === "macro" && number(parts[2])) return { kind: "effect", number: Number(parts[2]) };
    return null;
  }
  if (parts[0] === "lightspark") {
    parts.shift();
    const v = Number(args[0]), pressed = args[0] == null || args[0] === true || v > 0; // (a button sends 1, then 0 as it's let go)
    if (parts[0] === "master" && Number.isFinite(v)) return { kind: "master", value: v };
    if (parts[0] === "list" && number(parts[1]) && ["go", "back", "release"].includes(parts[2])) return pressed ? { kind: "list", number: Number(parts[1]), action: parts[2] } : null;
    if (parts[0] === "macro" && number(parts[1])) return pressed ? { kind: "macro", number: Number(parts[1]) } : null;
    if ((parts[0] === "light" || parts[0] === "group") && parts[1] && parts[2]) {
      let name = parts[1]; try { name = decodeURIComponent(name); } catch (_) {}
      if (parts[0] === "light" && !/^\d+$/.test(name)) return null;
      const target = parts[0] === "light" ? { light: Number(name) } : { group: name.replace(/_/g, " ") };
      if (parts[2] === "level" && Number.isFinite(v)) return { kind: "level", ...target, value: v };
      if (parts[2] === "fader" && Number.isFinite(v)) return { kind: "level", ...target, value: v * 100 };
      if (/^colou?r$/.test(parts[2])) {
        const rgb = args.slice(0, 3).map(Number);
        if (rgb.length === 3 && rgb.every(Number.isFinite)) return { kind: "colour", ...target, rgb: rgb.map(x => Math.max(0, Math.min(255, x))) };
        if (typeof args[0] === "string") return { kind: "colour", ...target, name: args[0].trim().toLowerCase() };
      }
      return null;
    }
  }
  if (parts.length === 1 && ["go", "back", "stop", "blackout"].includes(parts[0])) return { kind: parts[0] };
  // /cue/5/go, /cue/5/start, /cue/go/5
  if (parts[0] === "cue") {
    const cue = number(parts[1]) || number(parts[2]);
    if (cue) return { kind: "cue", playback: null, cue };
  }
  return null;
}

// An OSC message to send. A number is a float unless given as { i: 5 };
// { f: 5 } is always a float.
function encodeOsc(address, args = []) {
  const text = s => { const b = Buffer.from(`${s}\0`, "utf8"); return Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4)]); };
  let tags = ","; const data = [];
  for (const arg of args) {
    if (typeof arg === "string") { tags += "s"; data.push(text(arg)); continue; }
    if (typeof arg === "boolean") { tags += arg ? "T" : "F"; continue; }
    const b = Buffer.alloc(4);
    if (arg && Number.isInteger(arg.i)) { tags += "i"; b.writeInt32BE(Math.max(-2147483648, Math.min(2147483647, arg.i))); }
    else { tags += "f"; b.writeFloatBE(Number(arg?.f ?? arg) || 0); }
    data.push(b);
  }
  return Buffer.concat([text(address), text(tags), ...data]);
}
// Plain words, for software that takes them instead of OSC.
function sendText({ host, port, text }) {
  return new Promise(resolve => {
    if (!/^[a-z0-9][a-z0-9.-]*$/i.test(String(host)) || !(port > 0 && port < 65536) || !text) return resolve({ error: "that address isn't right" });
    const socket = dgram.createSocket("udp4");
    const done = error => { try { socket.close(); } catch (_) {} resolve(error ? { error: error.code === "ENOTFOUND" ? "no computer with that name" : error.message } : { ok: true }); };
    socket.on("error", done);
    socket.send(Buffer.from(String(text).slice(0, 1000), "utf8"), port, String(host), done);
  });
}
function sendOsc({ host, port, address, args }) {
  return new Promise(resolve => {
    if (!/^[a-z0-9][a-z0-9.-]*$/i.test(String(host)) || !(port > 0 && port < 65536) || !/^\/[^\s\0]*$/.test(String(address))) return resolve({ error: "that address isn't right" });
    const socket = dgram.createSocket("udp4");
    const done = error => { try { socket.close(); } catch (_) {} resolve(error ? { error: error.code === "ENOTFOUND" ? "no computer with that name" : error.message } : { ok: true }); };
    socket.on("error", done);
    socket.send(encodeOsc(address, Array.isArray(args) ? args.slice(0, 32) : []), port, String(host), done);
  });
}

// TCP: split a stream into OSC packets.
function tcpReader(onPacket) {
  let buffer = Buffer.alloc(0);
  let mode = null; // "slip" | "length"
  return chunk => {
    buffer = Buffer.concat([buffer, chunk]);
    // A length prefix starts with a 0 byte; OSC itself starts with "/" or "#".
    if (!mode) mode = buffer[0] === 0 ? "length" : "slip";
    if (mode === "length") {
      while (buffer.length >= 4) {
        const size = buffer.readInt32BE(0);
        if (size <= 0 || size > 65536) { buffer = Buffer.alloc(0); return; }
        if (buffer.length < 4 + size) return;
        onPacket(buffer.subarray(4, 4 + size));
        buffer = buffer.subarray(4 + size);
      }
      return;
    }
    let end;
    while ((end = buffer.indexOf(0xc0)) !== -1) {
      const frame = buffer.subarray(0, end);
      buffer = buffer.subarray(end + 1);
      if (!frame.length) continue;
      const out = [];
      for (let i = 0; i < frame.length; i++) {
        if (frame[i] === 0xdb && i + 1 < frame.length) out.push(frame[++i] === 0xdc ? 0xc0 : 0xdb);
        else out.push(frame[i]);
      }
      onPacket(Buffer.from(out));
    }
  };
}

// ---------------------------------------------------------------- server

function createDeskLink({ configPath, onCommand, onInfo }) {
  let config = { ...DEFAULTS };
  try { config = { ...DEFAULTS, ...JSON.parse(fs.readFileSync(configPath, "utf8")) }; } catch (_) {}
  let udp = null, tcp = null, error = "", last = null, received = 0;

  const addresses = () => Object.values(os.networkInterfaces()).flat().filter(a => a && a.family === "IPv4" && !a.internal).map(a => a.address);
  const info = () => ({ available: true, enabled: config.enabled, port: config.port, localOnly: config.localOnly, listening: Boolean(udp), error, last, received, addresses: addresses() });
  const changed = () => { try { onInfo?.(info()); } catch (_) {} };
  const save = () => { try { fs.writeFileSync(configPath, JSON.stringify(config, null, 2)); } catch (_) {} };

  function handle(packet, from, reply) {
    for (const message of decodeOsc(packet)) {
      const command = commandFor(message);
      last = { at: new Date().toISOString(), address: message.address, from, understood: Boolean(command) };
      received++;
      // "Are you there?": answered straight back, with what it sent.
      if (command?.kind === "ping") reply?.(encodeOsc("/eos/out/ping", command.args.map(x => (Number.isInteger(x) ? { i: x } : x))));
      else if (command && command.kind !== "nothing") onCommand?.({ ...command, address: message.address, from });
      changed();
    }
  }

  function stop() {
    try { udp?.close(); } catch (_) {}
    try { tcp?.close(); } catch (_) {}
    udp = null; tcp = null;
  }

  function start() {
    stop();
    error = "";
    if (!config.enabled) { changed(); return; }
    const host = config.localOnly ? "127.0.0.1" : "0.0.0.0";
    udp = dgram.createSocket({ type: "udp4", reuseAddr: true });
    udp.on("message", (packet, remote) => handle(packet, remote.address, answer => udp?.send(answer, remote.port, remote.address, () => {})));
    udp.on("error", err => { error = err.code === "EADDRINUSE" ? `Port ${config.port} is already in use by another app` : err.message; stop(); changed(); });
    udp.bind(config.port, host, () => changed());
    tcp = net.createServer(socket => {
      const read = tcpReader(packet => handle(packet, socket.remoteAddress));
      socket.on("data", read);
      socket.on("error", () => {});
    });
    tcp.on("error", () => { try { tcp.close(); } catch (_) {} tcp = null; }); // UDP still works
    tcp.listen(config.port, host);
    changed();
  }

  start();
  return {
    info,
    configure(next) {
      const port = Number(next?.port);
      config = {
        enabled: next?.enabled != null ? Boolean(next.enabled) : config.enabled,
        port: Number.isInteger(port) && port > 1023 && port < 65536 ? port : config.port,
        localOnly: next?.localOnly != null ? Boolean(next.localOnly) : config.localOnly
      };
      save();
      start();
      return info();
    },
    close: stop
  };
}

module.exports = { createDeskLink, encodeOsc, sendOsc, sendText, decodeOsc, commandFor, tcpReader };
