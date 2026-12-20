"use strict";

// Tests announce.js with a pretend Bonjour and network, so nothing is
// announced and the computer's name is safe.
const assert = require("assert");
const Module = require("module");
const os = require("os");

const published = [], answered = [];
let stopped = 0;
class Bonjour {
  constructor(options) {
    this.options = options;
    this.server = { mdns: { on() {}, respond: res => answered.push(res) } };
    this.mdns = this.server.mdns;
  }
  publish(service) { published.push({ ...service, options: this.options, mdns: this.server.mdns }); return { stop() { stopped++; } }; }
  destroy() {}
}
const load = Module._load;
Module._load = function (name, ...rest) { return name === "bonjour-service" ? { Bonjour } : load.call(this, name, ...rest); };
let tick = null;
global.setInterval = fn => { tick = fn; return { unref() {} }; };
global.setTimeout = fn => { fn(); return 0; };

const v4 = address => ({ address, family: "IPv4", internal: false });
const v6 = address => ({ address, family: "IPv6", internal: false, scopeid: 0 });
const wifi = { en0: [v4("192.168.1.20"), v6("2001:db8::1")] }, hotspot = { en0: [v4("192.0.0.2"), v6("2001:db8::1")] };
let network = wifi;
os.networkInterfaces = () => network;
const { announce } = require("../../announce.js");

const remote = announce({ name: "Test", type: "lxconsole", port: 1, ipv6: true, tag: "TEST" });
assert.strictEqual(published.length, 1);
let changes = 0;
const os2l = announce({ name: "Test", type: "os2l", port: 2, tag: "TEST", onNetworkChange: () => changes++ });
network = hotspot;
tick();
assert.deepStrictEqual([changes, stopped, published.length], [1, 1, 3]);
console.log("ok   announces again when the network changes");
os2l.stop();

published.length = 0;
announce({ name: "Test", type: "lxconsole", port: 1, ipv6: true, tag: "TEST" });
assert.deepStrictEqual(published.map(p => p.options.type), [undefined, "udp6"]);
console.log("ok   announces over IPv6 where there's no working IPv4");

// The computer's own name belongs to macOS: claiming it makes the Mac rename itself.
for (const p of published) {
  assert.match(p.host, /^light-spark-[0-9a-f]{8}\.local$/);
  assert.notStrictEqual(p.host.toLowerCase(), os.hostname().toLowerCase());
}
console.log("ok   never announces the computer's own name");

published[0].mdns.respond([{ type: "A", data: "192.0.0.2" }, { type: "A", data: "192.168.1.20" }]);
assert.deepStrictEqual(answered.pop(), [{ type: "A", data: "192.168.1.20" }]);
console.log("ok   never gives out 192.0.0.x");
remote.stop();
process.exit(0);
