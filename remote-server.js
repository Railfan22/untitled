// LAN remote-control server.
//
// Serves the phone UI in ./remote over HTTP and relays state/commands over a
// WebSocket on the same port. The console's renderer owns all show state, so
// this process is only a relay: renderer -> snapshot -> every remote, and
// remote command -> renderer. Off by default; a PIN gates every connection.
const http = require('http');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const WebSocket = require('ws');

const PORT = Number(process.env.LX_REMOTE_PORT || 8090);
const ROOT = path.join(__dirname, 'remote');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const MAX_FAILURES = 5;
const LOCKOUT_MS = 60 * 1000;

// ---- Who may connect, and which addresses to show ----
// IPv6 addresses can be reached from the internet (a phone's hotspot hands out
// public ones), so anything that isn't from this network is refused before it
// can send a thing. The functions take os.networkInterfaces()' answer.
const LOCAL_V4 = [['127.0.0.0', 8], ['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16], ['169.254.0.0', 16]];
const LOCAL_V6 = [['::1', 128], ['fe80::', 10], ['fc00::', 7]];
const plainAddress = address => String(address || '').split('%')[0].replace(/^::ffff:(?=\d+\.)/i, '');
// 192.0.0.0/29: what a Mac gives itself on an IPv6-only network (CLAT46).
// Nothing else on the network can reach it.
const isClat = address => /^192\.0\.0\.[0-7]$/.test(address);
const inSubnet = (address, network, prefix, family) => {
  const list = new net.BlockList(); list.addSubnet(network, prefix, family);
  return list.check(address, family);
};
const isLinkLocal6 = address => inSubnet(address, 'fe80::', 10, 'ipv6');
const ownAddresses = interfaces => Object.values(interfaces).flatMap(list => list || []).filter(a => !a.internal);

function isLocalPeer(remoteAddress, interfaces = os.networkInterfaces()) {
  const address = plainAddress(remoteAddress);
  const own = ownAddresses(interfaces);
  if (net.isIPv4(address)) {
    // The Mac's own IPv4 subnets too: Art-Net networks often use 2.x.x.x.
    const subnets = own.filter(a => a.family === 'IPv4').map(a => [a.address, Number(String(a.cidr).split('/')[1] || 32)]);
    return [...LOCAL_V4, ...subnets].some(([network, prefix]) => inSubnet(address, network, prefix, 'ipv4'));
  }
  if (net.isIPv6(address)) {
    const subnets = own.filter(a => a.family === 'IPv6').map(a => [plainAddress(a.address), 64]);
    return [...LOCAL_V6, ...subnets].some(([network, prefix]) => inSubnet(address, network, prefix, 'ipv6'));
  }
  return false;
}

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
const shownAddresses = interfaces => reachable(interfaces).flatMap(n => n.addresses);

// Who a wrong PIN counts against. A device can make itself any number of IPv6
// addresses, so those count by network: otherwise the lockout would do nothing.
function lockoutKey(remoteAddress) {
  const address = plainAddress(remoteAddress);
  if (!net.isIPv6(address)) return address;
  const [head, tail] = address.split('::');
  const left = head ? head.split(':') : [], right = tail ? tail.split(':') : [];
  const zeros = tail === undefined ? 0 : 8 - left.length - right.length;
  return [...left, ...Array(Math.max(0, zeros)).fill('0'), ...right].slice(0, 4).map(g => parseInt(g, 16).toString(16)).join(':') + '::/64';
}

// serviceName: what phones see in their list; null doesn't announce it (tests).
function createRemoteServer({ configPath, onCommand, onClientsChanged, serviceName = `Lighting Console (${os.hostname()})` }) {
  let config = { enabled: false, pin: null };
  let server = null, wss = null, adverts = [];
  let networkTimer = null, advertTimer = null;
  let lastSnapshot = null;
  const tokens = new Set();
  const failures = new Map(); // ip -> { count, until }

  function loadConfig() {
    try { config = { ...config, ...JSON.parse(fs.readFileSync(configPath, 'utf8')) }; } catch (_) {}
    if (!/^\d{6}$/.test(String(config.pin || ''))) { config.pin = newPin(); saveConfig(); }
  }
  function saveConfig() { try { fs.writeFileSync(configPath, JSON.stringify(config)); } catch (_) {} }
  function newPin() { return String(crypto.randomInt(0, 1000000)).padStart(6, '0'); }

  function info() {
    return { enabled: config.enabled, running: !!server, pin: config.pin, port: PORT, addresses: shownAddresses(), clients: wss ? [...wss.clients].filter(c => c.readyState === WebSocket.OPEN && c.authed).length : 0 };
  }
  function notify() { try { onClientsChanged?.(info()); } catch (_) {} }

  function safeEqual(a, b) {
    const x = Buffer.from(String(a)), y = Buffer.from(String(b));
    return x.length === y.length && crypto.timingSafeEqual(x, y);
  }
  function locked(ip) { const f = failures.get(ip); return !!f && f.until > Date.now(); }
  function recordFailure(ip) {
    const f = failures.get(ip) || { count: 0, until: 0 };
    f.count += 1;
    if (f.count >= MAX_FAILURES) { f.until = Date.now() + LOCKOUT_MS; f.count = 0; }
    failures.set(ip, f);
  }

  function serveStatic(req, res) {
    const url = new URL(req.url, 'http://x');
    let rel;
    try { rel = decodeURIComponent(url.pathname); } catch (_) { res.writeHead(400); res.end('Bad request'); return; } // e.g. "/%" would otherwise throw and crash the app
    if (rel === '/') rel = '/index.html';
    const file = path.normalize(path.join(ROOT, rel));
    if (!file.startsWith(ROOT + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); res.end('Not found'); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    fs.createReadStream(file).pipe(res);
  }

  function handleAuth(req, res) {
    const ip = lockoutKey(req.socket.remoteAddress);
    let body = '';
    req.on('data', c => { body += c; if (body.length > 1024) req.destroy(); });
    req.on('end', () => {
      const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
      if (locked(ip)) return send(429, { error: 'Too many attempts. Try again in a minute.' });
      let pin = '';
      try { pin = String(JSON.parse(body).pin || ''); } catch (_) {}
      if (!safeEqual(pin, config.pin)) { recordFailure(ip); return send(401, { error: 'Wrong PIN' }); }
      failures.delete(ip);
      const token = crypto.randomBytes(24).toString('hex');
      tokens.add(token);
      send(200, { token });
    });
  }

  function start() {
    if (server) return info();
    server = http.createServer((req, res) => {
      if (req.method === 'POST' && req.url === '/auth') return handleAuth(req, res);
      if (req.method === 'GET') return serveStatic(req, res);
      res.writeHead(405); res.end();
    });
    server.on('connection', socket => { if (!isLocalPeer(socket.remoteAddress)) socket.destroy(); });
    wss = new WebSocket.Server({ noServer: true, maxPayload: 16 * 1024 });
    server.on('upgrade', (req, socket, head) => {
      const token = new URL(req.url, 'http://x').searchParams.get('token') || '';
      if (!tokens.has(token)) { socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n'); socket.destroy(); return; }
      wss.handleUpgrade(req, socket, head, ws => { ws.authed = true; ws.token = token; wss.emit('connection', ws); });
    });
    wss.on('connection', ws => {
      if (lastSnapshot) ws.send(lastSnapshot);
      ws.on('message', data => {
        let msg; try { msg = JSON.parse(String(data)); } catch (_) { return; }
        if (msg && typeof msg.type === 'string') onCommand?.(msg);
      });
      ws.on('close', notify);
      notify();
    });
    // '::' takes IPv4 as well; where IPv6 is turned off, IPv4 alone.
    let host = '::';
    const listen = () => server.listen(PORT, host, () => console.log(`[REMOTE] listening on :${PORT}`));
    server.on('error', err => {
      if (host === '::' && ['EAFNOSUPPORT', 'EADDRNOTAVAIL', 'EINVAL'].includes(err.code)) { host = '0.0.0.0'; listen(); return; }
      console.error('[REMOTE] server error:', err.message); stop();
    });
    listen();
    advertise();
    watchNetwork();
    notify();
    return info();
  }

  // Phones find the console with Bonjour. The library only speaks it over
  // IPv4, so a network with no working IPv4 gets a second one over IPv6.
  function advertise() {
    if (!serviceName) return;
    // Sending the announcement can fail while the Mac has no usable network
    // (Wi-Fi off or switching, asleep: EADDRNOTAVAIL, ENETUNREACH…). The
    // library throws those by default, which pops up a main-process error;
    // log them instead — it announces again on its own when it can.
    let lastWarn = 0;
    const warn = err => {
      if (Date.now() - lastWarn > 60000) { lastWarn = Date.now(); console.warn('[REMOTE] Bonjour:', err?.code || err?.message || err); }
    };
    const add = (options, service) => {
      try {
        const { Bonjour } = require('bonjour-service');
        const bonjour = new Bonjour(options, warn);
        const mdns = bonjour.server.mdns;
        mdns.on('error', warn);
        // Never tell a phone the address it can't reach.
        const respond = mdns.respond, usable = list => list?.filter(r => r.type !== 'A' || !isClat(r.data));
        mdns.respond = (res, ...rest) => respond(Array.isArray(res) ? usable(res) : { ...res, answers: usable(res.answers), additionals: usable(res.additionals) }, ...rest);
        const advert = bonjour.publish({ name: serviceName, type: 'lxconsole', port: PORT, ...service });
        adverts.push({ bonjour, advert });
      } catch (err) { console.warn('[REMOTE] Bonjour unavailable:', err.message); }
    };
    add({}, {});
    for (const n of reachable().filter(n => n.v6Only)) {
      const scope = process.platform === 'win32' ? n.index : n.name;
      // No check for the name being taken: the IPv4 one does that.
      add({ type: 'udp6', ip: 'ff02::fb', interface: `::%${scope}` }, { probe: false });
    }
  }
  function stopAdvertising() {
    clearTimeout(advertTimer);
    for (const { bonjour, advert } of adverts) { try { advert.stop?.(); bonjour.destroy?.(); } catch (_) {} }
    adverts = [];
  }

  // Joining another network (a hotspot, say): show and announce the new address.
  function watchNetwork() {
    const now = () => JSON.stringify(reachable().filter(n => n.addresses.length));
    let last = now();
    networkTimer = setInterval(() => {
      const next = now();
      if (next === last) return;
      last = next;
      notify();
      stopAdvertising();
      // Not at once, or it hears its own goodbye and thinks the name is taken.
      advertTimer = setTimeout(advertise, 1500);
    }, 5000);
    networkTimer.unref?.();
  }

  function stop() {
    clearInterval(networkTimer);
    stopAdvertising();
    try { wss?.clients.forEach(c => c.terminate()); wss?.close(); } catch (_) {}
    try { server?.close(); } catch (_) {}
    server = wss = null;
    tokens.clear();
    notify();
    return info();
  }

  function setEnabled(enabled) {
    config.enabled = !!enabled; saveConfig();
    return config.enabled ? start() : stop();
  }
  function regeneratePin() {
    config.pin = newPin(); saveConfig();
    tokens.clear(); // drop every paired remote
    wss?.clients.forEach(c => c.terminate());
    notify();
    return info();
  }
  function broadcast(snapshot) {
    lastSnapshot = typeof snapshot === 'string' ? snapshot : JSON.stringify(snapshot);
    if (!wss) return;
    wss.clients.forEach(c => { if (c.readyState === WebSocket.OPEN && c.authed && c.bufferedAmount < 1e6) c.send(lastSnapshot); });
  }

  loadConfig();
  return { start, stop, setEnabled, regeneratePin, broadcast, info, autostart: () => { if (config.enabled) start(); } };
}

module.exports = { createRemoteServer, isLocalPeer, shownAddresses, lockoutKey };
