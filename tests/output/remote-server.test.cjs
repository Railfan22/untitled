"use strict";

// Tests remote-server.js: who may connect, which addresses it shows, and a
// phone pairing and sending commands over IPv4 and IPv6. It uses its own port
// and settings and isn't announced on the network, so it's safe to run while
// Light Spark is open.
const assert = require("assert");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const WebSocket = require("ws");

const PORT = process.env.LX_REMOTE_PORT = String(20000 + Math.floor(Math.random() * 20000));
let server = null;
const createServer = http.createServer;
http.createServer = (...args) => (server = createServer(...args));
const { createRemoteServer, isLocalPeer, shownAddresses, lockoutKey } = require("../../remote-server.js");

const v4 = (address, prefix) => ({ address, family: "IPv4", internal: false, cidr: `${address}/${prefix}` });
const v6 = (address, scopeid = 0) => ({ address, family: "IPv6", internal: false, cidr: `${address}/64`, scopeid });
const lo0 = [{ ...v4("127.0.0.1", 8), internal: true }, { ...v6("::1"), internal: true }];
const hotspot = { lo0, en0: [v6("fe80::1c9b:1", 15), v6("2001:db8:1:2:41f:3ad8:9bee:269b"), v6("2001:db8:1:2:7d81::1"), v4("192.0.0.2", 32)], utun0: [v6("fe80::9", 18)] };
const wifi = { lo0, en0: [v6("fe80::1", 15), v6("2001:db8:5:6::7"), v4("192.168.1.20", 24)] };

const post = (host, body) => new Promise((resolve, reject) => {
  const req = http.request({ host, port: PORT, path: "/auth", method: "POST", agent: false }, res => {
    let text = ""; res.on("data", c => { text += c; }); res.on("end", () => resolve({ code: res.statusCode, body: JSON.parse(text) }));
  });
  req.on("error", reject); req.end(JSON.stringify(body));
});

(async () => {
  for (const ok of ["127.0.0.1", "::1", "::ffff:127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.1", "172.20.10.3", "192.168.1.5", "::ffff:192.168.1.5", "169.254.3.4", "fe80::aa%en0", "febf::1", "fd00::1", "fc12::1", "2001:db8:1:2::99", "2001:db8:1:2:ffff:ffff:ffff:ffff"])
    assert(isLocalPeer(ok, hotspot), `${ok} should be let in`);
  for (const no of ["8.8.8.8", "::ffff:8.8.8.8", "172.32.0.1", "172.15.0.1", "192.169.0.1", "100.64.0.1", "2.0.0.5", "2001:db8:1:3::99", "2001:db8:1:1:ffff::1", "2a00:1450::1", "fec0::1", "::", "64:ff9b::a00:1", "", undefined, "nonsense"])
    assert(!isLocalPeer(no, hotspot), `${no} should be refused`);
  const artnet = { en5: [v4("2.0.0.1", 8)] };
  assert(isLocalPeer("2.9.9.9", artnet) && !isLocalPeer("3.0.0.1", artnet));
  console.log("ok   only devices on this network are let in");

  assert.deepStrictEqual(shownAddresses(hotspot), ["2001:db8:1:2:41f:3ad8:9bee:269b"]);
  assert.deepStrictEqual(shownAddresses(wifi), ["192.168.1.20"]);
  assert.deepStrictEqual(shownAddresses({ ...hotspot, en5: [v4("2.0.0.1", 8)] }), ["2001:db8:1:2:41f:3ad8:9bee:269b", "2.0.0.1"]);
  assert.deepStrictEqual(shownAddresses({ lo0, en0: [v4("192.0.0.2", 32), v4("192.0.0.7", 32)] }), []);
  console.log("ok   shows an address a phone can reach, never 192.0.0.x");

  assert.strictEqual(lockoutKey("::ffff:192.168.1.5"), "192.168.1.5");
  assert.strictEqual(lockoutKey("2001:db8:1:2::9"), lockoutKey("2001:db8:1:2:aaaa:bbbb:cccc:dddd"));
  assert.notStrictEqual(lockoutKey("2001:db8:1:2::9"), lockoutKey("2001:db8:1:3::9"));
  assert.strictEqual(lockoutKey("fe80::1%en0"), lockoutKey("fe80::2"));
  console.log("ok   wrong PINs count per device on IPv4, per network on IPv6");

  const work = fs.mkdtempSync(path.join(os.tmpdir(), "light-spark-remote-"));
  const commands = [];
  const remote = createRemoteServer({ configPath: path.join(work, "remote.json"), onCommand: m => commands.push(m), serviceName: null });
  remote.start();
  remote.broadcast({ type: "state" });
  await new Promise(done => setTimeout(done, 200));
  const { pin } = remote.info();

  const hosts = ["127.0.0.1", ...(Object.values(os.networkInterfaces()).flat().some(a => a.address === "::1") ? ["::1"] : [])];
  const real = Object.values(os.networkInterfaces()).flat().find(a => a.family === "IPv6" && !a.internal && !/^fe[89ab]/i.test(a.address));
  if (real) hosts.push(real.address);
  for (const host of hosts) {
    const { code, body } = await post(host, { pin });
    assert.strictEqual(code, 200, `${host}: no token`);
    const ws = new WebSocket(`ws://${host.includes(":") ? `[${host}]` : host}:${PORT}/?token=${body.token}`);
    const state = await new Promise((done, fail) => { ws.once("message", d => done(JSON.parse(d))); ws.once("error", fail); });
    assert.strictEqual(state.type, "state");
    ws.send(JSON.stringify({ type: "go", from: host }));
    for (let i = 0; i < 40 && !commands.some(c => c.from === host); i++) await new Promise(done => setTimeout(done, 25));
    assert(commands.some(c => c.type === "go" && c.from === host), `${host}: the command didn't arrive`);
    ws.terminate();
    console.log(`ok   pairs and sends a command over ${host === real?.address ? "this network's IPv6 address" : host}`);
  }
  if (!real) console.log("--   this network has no IPv6 address: only loopback tried");

  const host = hosts[hosts.length - 1], wrong = pin === "000000" ? "000001" : "000000";
  for (let i = 0; i < 5; i++) assert.strictEqual((await post(host, { pin: wrong })).code, 401);
  assert.strictEqual((await post(host, { pin })).code, 429);
  console.log("ok   five wrong PINs lock it");

  // A device from outside is cut off before it can ask for anything.
  for (const [remoteAddress, refused] of [["2a00:1450::1", true], ["::ffff:8.8.8.8", true], ["::ffff:192.168.1.5", false]]) {
    let destroyed = false;
    server.listeners("connection").at(-1)({ remoteAddress, destroy() { destroyed = true; } });
    assert.strictEqual(destroyed, refused, remoteAddress);
  }
  if (real) {
    const interfaces = os.networkInterfaces;
    os.networkInterfaces = () => wifi; // as if this address were on another network
    await assert.rejects(post(real.address, { pin }), /hang up|ECONNRESET/);
    os.networkInterfaces = interfaces;
  }
  console.log("ok   a device from outside is cut off");

  remote.stop();
  fs.rmSync(work, { recursive: true, force: true });
  process.exit(0);
})().catch(error => { console.error(`FAIL ${error.stack}`); process.exit(1); });
