// Announces a service on the network with Bonjour, so phones (the remote) and
// DJ software (OS2L) find Light Spark by themselves.
const crypto = require('crypto');
const net = require('net');
const os = require('os');

// Light Spark's own name on the network, never the computer's: macOS answers
// for that one, takes a second answer for another computer with the same name,
// and renames the Mac (-2, -3, -4…). New each run, so two never share it.
const HOST = `light-spark-${crypto.randomBytes(4).toString('hex')}.local`;

const plainAddress = address => String(address || '').split('%')[0].replace(/^::ffff:(?=\d+\.)/i, '');
// 192.0.0.0/29: what a Mac gives itself on an IPv6-only network (CLAT46).
// Nothing else on the network can reach it.
const isClat = address => /^192\.0\.0\.[0-7]$/.test(address);
const inSubnet = (address, network, prefix, family) => {
  const list = new net.BlockList(); list.addSubnet(network, prefix, family);
  return list.check(address, family);
};
const isLinkLocal6 = address => inSubnet(address, 'fe80::', 10, 'ipv6');

// What each network can be reached on: its IPv4 addresses, or one IPv6 address
// where it has no IPv4 that works. (fe80:: ones mean nothing on another device.)
function reachable(interfaces = os.networkInterfaces()) {
  return Object.entries(interfaces).map(([name, list]) => {
    const own = (list || []).filter(a => !a.internal);
    const v4 = own.filter(a => a.family === 'IPv4' && !isClat(a.address)).map(a => a.address);
    const v6 = own.filter(a => a.family === 'IPv6' && !isLinkLocal6(plainAddress(a.address))).map(a => plainAddress(a.address));
    return { name, index: own.find(a => a.scopeid)?.scopeid, v6Only: !v4.length && v6.length > 0, addresses: v4.length ? v4 : v6.slice(0, 1) };
  });
}
// name null: nothing is announced, but a change of network is still noticed.
// ipv6: the service can be reached over IPv6 too.
function announce({ name, type, port, ipv6 = false, tag, onNetworkChange }) {
  let adverts = [], restart = null;

  // Sending the announcement can fail while the computer has no usable network
  // (Wi-Fi off or switching, asleep: EADDRNOTAVAIL, ENETUNREACH…). The library
  // throws those by default, which pops up a main-process error; log them
  // instead — it announces again on its own when it can.
  let lastWarn = 0;
  const warn = err => {
    if (Date.now() - lastWarn > 60000) { lastWarn = Date.now(); console.warn(`[${tag}] Bonjour:`, err?.code || err?.message || err); }
  };
  function add(options, service) {
    try {
      const { Bonjour } = require('bonjour-service');
      const bonjour = new Bonjour(options, warn);
      const mdns = bonjour.server.mdns;
      mdns.on('error', warn);
      // Never give out the address nothing can reach.
      const respond = mdns.respond, usable = list => list?.filter(r => r.type !== 'A' || !isClat(r.data));
      mdns.respond = (res, ...rest) => respond(Array.isArray(res) ? usable(res) : { ...res, answers: usable(res.answers), additionals: usable(res.additionals) }, ...rest);
      const advert = bonjour.publish({ name, type, port, host: HOST, ...service });
      adverts.push({ bonjour, advert });
    } catch (err) { console.warn(`[${tag}] Bonjour unavailable:`, err.message); }
  }
  function start() {
    if (!name) return;
    add({}, {});
    // The library only speaks Bonjour over IPv4, so a network with no working
    // IPv4 gets a second one over IPv6.
    for (const n of ipv6 ? reachable().filter(n => n.v6Only) : []) {
      const scope = process.platform === 'win32' ? n.index : n.name;
      // No check for the name being taken: the IPv4 one does that.
      add({ type: 'udp6', ip: 'ff02::fb', interface: `::%${scope}` }, { probe: false });
    }
  }
  function clear() {
    clearTimeout(restart);
    for (const { bonjour, advert } of adverts) { try { advert.stop?.(); bonjour.destroy?.(); } catch (_) {} }
    adverts = [];
  }

  // Joining another network (a hotspot, say): announce the new addresses.
  const networks = () => JSON.stringify(reachable().filter(n => n.addresses.length));
  let last = networks();
  const timer = setInterval(() => {
    const next = networks();
    if (next === last) return;
    last = next;
    onNetworkChange?.();
    clear();
    // Not at once, or it hears its own goodbye and thinks the name is taken.
    restart = setTimeout(start, 1500);
  }, 5000);
  timer.unref?.();

  start();
  return { stop() { clearInterval(timer); clear(); } };
}

module.exports = { announce, plainAddress, inSubnet, reachable };
