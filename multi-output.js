'use strict';

const { SerialPort } = require('serialport');
const WebSocket = require('ws');
const dgram = require('dgram');
const crypto = require('crypto');
const os = require('os');

const WS_HOST = '127.0.0.1';
const WS_PORT = 8084;
const MAX_OUTPUTS = 10;
const USB_RATES = [10, 15, 20, 25, 30, 35, 40];
const NETWORK_REFRESH_RATE = 40;
const NETWORK_INTERVAL = Math.round(1000 / NETWORK_REFRESH_RATE);
// Broadcast: every Art-Net node on the network hears it, whatever its address.
const DEFAULT_NETWORK_TARGET = process.env.LIGHTING_CONSOLE_NETWORK_TARGET || '255.255.255.255';
const WS_KEEPALIVE_INTERVAL = 15000;

const outputs = new Map();
const universes = new Map();
const artnetSocket = dgram.createSocket('udp4');
const sacnSocket = dgram.createSocket('udp4');
const cid = crypto.randomBytes(16);
let wss = null;
let artnetSequence = 0;
let sacnSequence = 0;
let udpReady = false;
let configQueue = Promise.resolve();
let outputMode = 'BLIND';
let licenseTier = 'free';

const clamp = (v, min, max, fallback) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : fallback;
};

artnetSocket.on('error', err => console.error('MULTI ART-NET UDP ERROR:', err.message));
sacnSocket.on('error', err => console.error('MULTI sACN UDP ERROR:', err.message));
// Broadcast targets (2.255.255.255, 192.168.1.255…) are refused with
// EACCES unless the socket is allowed to broadcast.
const markUdpReady = () => {
  try { artnetSocket.setBroadcast(true); } catch (_) {}
  udpReady = true;
  console.log(`MULTI NETWORK OUTPUT READY → ${NETWORK_REFRESH_RATE}Hz`);
};
artnetSocket.bind(0, '0.0.0.0', markUdpReady);
sacnSocket.bind(0, '0.0.0.0', () => { try { sacnSocket.setBroadcast(true); } catch (_) {} });

function frameFor(universe) {
  const key = String(Number(universe));
  return universes.get(key) || Buffer.alloc(512, 0);
}

// Which patch universe (1, 2… as on the Patch page) an output sends. The
// number on the wire is output.universe: Art-Net counts from 0, so patch
// universe 1 normally goes out as Art-Net universe 0. Outputs saved before
// there was a separate source send the patch universe with their own number.
function sourceUniverseFor(output) {
  return Number(output.source ?? output.universe);
}

function buildArtDMX(frame, universe) {
  const packet = Buffer.alloc(530);
  Buffer.from('Art-Net\0', 'ascii').copy(packet, 0);
  packet.writeUInt16LE(0x5000, 8);
  packet.writeUInt16BE(14, 10);
  packet[12] = artnetSequence = (artnetSequence + 1) & 0xff;
  packet[13] = 0;
  packet.writeUInt16LE(clamp(universe, 0, 32767, 0), 14);
  packet.writeUInt16BE(512, 16);
  frame.copy(packet, 18, 0, 512);
  return packet;
}

function setFlagsAndLength(packet, offset, length) {
  packet.writeUInt16BE(0x7000 | (length & 0x0fff), offset);
}

function buildSacn(frame, universe, priority = 100) {
  const packet = Buffer.alloc(638);
  packet.writeUInt16BE(0x0010, 0);
  packet.writeUInt16BE(0x0000, 2);
  Buffer.from('ASC-E1.17\0\0\0', 'ascii').copy(packet, 4, 0, 12);
  setFlagsAndLength(packet, 16, 620);
  packet.writeUInt32BE(0x00000004, 18);
  cid.copy(packet, 22);

  setFlagsAndLength(packet, 38, 77);
  packet.writeUInt32BE(0x00000002, 40);
  Buffer.from('Lighting Console', 'ascii').copy(packet, 44, 0, 64);
  packet[108] = clamp(priority, 0, 200, 100);
  packet.writeUInt16BE(0, 109);
  packet[111] = sacnSequence = (sacnSequence + 1) & 0xff;
  packet[112] = 0;
  packet.writeUInt16BE(clamp(universe, 1, 63999, 1), 113);

  setFlagsAndLength(packet, 115, 523);
  packet[117] = 0x02;
  packet[118] = 0xa1;
  packet.writeUInt16BE(0, 119);
  packet.writeUInt16BE(1, 121);
  packet.writeUInt16BE(513, 123);
  packet[125] = 0;
  frame.copy(packet, 126, 0, 512);
  return packet;
}

function sacnTarget(universe) {
  const u = clamp(universe, 1, 63999, 1);
  return `239.255.${(u >> 8) & 0xff}.${u & 0xff}`;
}

function stopNetwork(output) {
  if (output.networkTimer) clearInterval(output.networkTimer);
  output.networkTimer = null;
}

function stopUsb(output) {
  if (output.timer) clearInterval(output.timer);
  output.timer = null;
  const port = output.port;
  output.port = null;
  output.connected = false;
  if (port?.isOpen) {
    try { port.close(() => {}); } catch (_) {}
  }
}

function stopOutput(output) {
  stopNetwork(output);
  stopUsb(output);
}

function usbPath(device) {
  const path = String(device || '').trim();
  if (process.platform === 'darwin' && path.startsWith('/dev/tty.')) return `/dev/cu.${path.slice('/dev/tty.'.length)}`;
  return path;
}

// How long one Open DMX frame takes on the wire, with a little to spare.
const OPEN_DMX_FRAME_MS = 25;

async function sendOpenDMX(output) {
  // What's in progress is kept on the port itself: a settings change makes a
  // new output object, and a reconnect makes a new port.
  const port = output.port;
  if (outputMode === 'BLIND' || !port?.isOpen || !port.writable || port.sendingSince) return false;
  port.sendingSince = Date.now();
  try {
    await new Promise((resolve, reject) => port.set({ brk: true }, err => err ? reject(err) : resolve()));
    await new Promise(resolve => setTimeout(resolve, 1));
    await new Promise((resolve, reject) => port.set({ brk: false }, err => err ? reject(err) : resolve()));
    const packet = Buffer.alloc(513);
    packet[0] = 0;
    frameFor(sourceUniverseFor(output)).copy(packet, 1);
    const started = Date.now();
    await new Promise((resolve, reject) => port.write(packet, err => err ? reject(err) : port.drain(e2 => e2 ? reject(e2) : resolve())));
    // Hold the port until the frame has gone down the wire (513 slots x 44us
    // = 22.6ms). The next frame begins with a break, and a break sent while
    // this one is still going out cuts it short: the lights read a broken
    // frame and flicker. That happened when the app wasn't in front, as
    // macOS bunches timers together then.
    const left = OPEN_DMX_FRAME_MS - (Date.now() - started);
    if (left > 0) await new Promise(resolve => setTimeout(resolve, left));
    output.tx = (output.tx || 0) + 1;
    port.failures = 0;
    if (output.stuck) { output.stuck = false; usbBack(output); }
    return true;
  } catch (err) {
    // A few failed frames in a row: the dongle has gone.
    port.failures = (port.failures || 0) + 1;
    if (port.failures >= 3) usbLost(port, err?.message || String(err));
    return false;
  } finally {
    port.sendingSince = 0;
  }
}

// ------------------------------------------------------------- USB reconnect
//
// A USB DMX dongle can drop out mid-show: a knocked cable, a hub, the computer
// waking up. It's opened again every second until it's back, and the console
// page shows a warning meanwhile (js/multi-output.js).
const USB_RETRY_MS = 1000;
const USB_STALL_MS = 1500;
const USB_OPEN_MS = 5000;

// The output using a port now, or null if it has since been given up.
const holderOf = port => [...outputs.values()].find(o => o.port === port) || null;
const identityOf = p => (p?.vendorId ? { vendorId: p.vendorId, productId: p.productId || null, serialNumber: p.serialNumber || null } : null);
const sameModel = (a, b) => Boolean(a && b && a.vendorId === b.vendorId && a.productId === b.productId);

function usbLost(port, reason) {
  const output = holderOf(port);
  if (!output) return;
  stopUsb(output);
  if (!output.lostAt) {
    output.lostAt = Date.now();
    console.warn(`MULTI USB LOST → ${output.usbDevice}: ${reason}`);
  }
  output.error = reason;
  output.lastTry = 0;
  broadcastStatus();
}

function usbBack(output) {
  output.error = null;
  if (output.lostAt) console.log(`MULTI USB BACK → ${output.openedAs} after ${((Date.now() - output.lostAt) / 1000).toFixed(1)} s`);
  output.lostAt = null;
  broadcastStatus();
}

// Where an output's dongle is now. A dongle can get another name when it's
// plugged into another socket, so it's known by its serial number, or failing
// that by being the only one of its model that no other output is using.
async function findUsb(output) {
  const chosen = usbPath(output.usbDevice), id = output.usbId;
  let ports = [];
  try { ports = await SerialPort.list(); } catch (_) {}
  ports = ports.map(p => ({ ...p, path: usbPath(p.path) }));
  const here = ports.find(p => p.path === chosen);
  if (!id || (here && (!identityOf(here) || (sameModel(id, here) && (!id.serialNumber || id.serialNumber === here.serialNumber))))) return { path: chosen, id: identityOf(here) || id || null };
  const taken = new Set([...outputs.values()].filter(o => o !== output && o.protocol === 'usb' && o.enabled).flatMap(o => [o.port && o.openedAs, usbPath(o.usbDevice)]).filter(Boolean));
  const free = [...new Map(ports.filter(p => sameModel(id, p) && !taken.has(p.path)).map(p => [p.path, p])).values()];
  const found = (id.serialNumber && free.find(p => p.serialNumber === id.serialNumber)) || (free.length === 1 ? free[0] : null);
  return { path: found ? found.path : chosen, id: identityOf(found) || id };
}

async function startUsb(output) {
  stopUsb(output);
  if (!output.enabled || !output.usbDevice) return;
  output.lastTry = Date.now();
  const { path, id } = await findUsb(output);
  const port = new SerialPort({ path, baudRate: 250000, dataBits: 8, stopBits: 2, parity: 'none', autoOpen: false });
  output.port = port;
  output.openedAs = path;
  // Unplugged, or a hub dropped it.
  port.on('error', err => usbLost(port, err?.message || String(err)));
  port.on('close', () => usbLost(port, 'unplugged'));
  await new Promise((resolve, reject) => {
    // An open that never answers would hold up every other output.
    let late = false;
    const timer = setTimeout(() => { late = true; reject(new Error('the USB device did not answer')); }, USB_OPEN_MS);
    port.open(err => {
      clearTimeout(timer);
      if (late) { if (!err) try { port.close(() => {}); } catch (_) {} return; }
      err ? reject(err) : resolve();
    });
  });
  output.connected = true;
  output.usbId = id;
  output.tx = 0;
  // One that froze opens happily and may freeze again: it's back once it has
  // taken a whole frame (sendOpenDMX).
  if (!output.stuck) usbBack(output);
  const interval = Math.max(25, Math.round(1000 / output.refreshRate));
  // Each settings change makes a new output object; send the current one.
  output.timer = setInterval(() => { const current = outputs.get(output.id) || output; if (current.enabled) sendOpenDMX(current); }, interval);
  console.log(`MULTI USB CONNECTED → ${path} @ ${output.refreshRate}Hz universe ${output.universe}`);
}

async function openUsb(output) {
  try { await startUsb(output); }
  catch (err) {
    stopUsb(output);
    const error = err?.message || String(err);
    if (error !== output.error) console.error(`MULTI USB OPEN ERROR → ${output.usbDevice}:`, error);
    output.error = error;
  }
}

function watchUsb() {
  const now = Date.now();
  for (const output of outputs.values()) {
    if (output.protocol !== 'usb' || !output.enabled || !output.usbDevice) continue;
    // A frame that never finished: the dongle is stuck, not unplugged.
    if (output.connected && output.port?.sendingSince && now - output.port.sendingSince > USB_STALL_MS) { output.stuck = true; usbLost(output.port, 'it stopped taking data'); }
    if (output.connected || output.retrying || now - (output.lastTry || 0) < USB_RETRY_MS) continue;
    output.retrying = true;
    // In line with settings changes, so the two never open a port at once.
    configQueue = configQueue.then(async () => {
      const current = outputs.get(output.id);
      if (current?.protocol === 'usb' && current.enabled && !current.connected) { await openUsb(current); broadcastStatus(); }
    }).catch(err => console.warn('MULTI USB RETRY:', err.message)).finally(() => { output.retrying = false; const current = outputs.get(output.id); if (current) current.retrying = false; });
  }
}
const usbTimer = setInterval(watchUsb, 500);

function startNetwork(output) {
  stopNetwork(output);
  if (!output.enabled || output.protocol === 'usb') return;
  sendNetwork(output);
  // Each settings change makes a new output object: send the current one, or
  // a new target or universe would never be used until the output was
  // switched off and on again.
  output.networkTimer = setInterval(() => {
    const current = outputs.get(output.id);
    if (current?.enabled && current.protocol !== 'usb') sendNetwork(current);
  }, NETWORK_INTERVAL);
}

async function configureOutput(config) {
  const id = String(config?.id || '').trim();
  if (!id) return;
  const previous = outputs.get(id);
  const protocol = ['artnet', 'sacn', 'usb'].includes(String(config.protocol || '').toLowerCase()) ? String(config.protocol).toLowerCase() : 'artnet';
  const output = {
    ...(previous || {}), ...config, id, protocol,
    universe: protocol === 'sacn' ? clamp(config.universe, 1, 63999, 1) : clamp(config.universe, 0, 32767, 0),
    source: config.source == null ? null : clamp(config.source, 0, 32767, 1),
    refreshRate: USB_RATES.includes(Number(config.refreshRate)) ? Number(config.refreshRate) : (previous?.refreshRate || 25),
    enabled: Boolean(config.enabled),
    target: String(config.target || DEFAULT_NETWORK_TARGET).trim(),
    multicast: protocol === 'sacn' ? Boolean(config.multicast) : false,
    local: protocol === 'artnet' && config.local !== false,
    priority: clamp(config.priority, 0, 200, 100),
    connected: previous?.connected || false, error: null,
    port: previous?.port || null, timer: previous?.timer || null, networkTimer: previous?.networkTimer || null,
    tx: previous?.tx || 0,
    usbId: config.usbId || (previous?.usbDevice === config.usbDevice ? previous?.usbId : null) || null
  };
  const usbChanged = previous && (previous.protocol !== protocol || previous.usbDevice !== output.usbDevice || previous.refreshRate !== output.refreshRate || previous.universe !== output.universe);
  outputs.set(id, output);
  if (protocol === 'usb') {
    stopNetwork(output);
    if (!output.enabled || previous?.usbDevice !== output.usbDevice) { output.lostAt = null; output.stuck = false; }
    if (!output.enabled) stopUsb(output);
    else if (!previous?.connected || usbChanged) await openUsb(output);
  } else {
    stopUsb(output);
    output.lostAt = null;
    if (!output.enabled) stopNetwork(output);
    else if (!previous || !previous.networkTimer) startNetwork(output);
    else sendNetwork(output);
  }
}

async function applyConfigNow(message) {
  const list = Array.isArray(message?.outputs) ? message.outputs.slice(0, MAX_OUTPUTS) : [];
  const ids = new Set(list.map(o => String(o?.id || '').trim()).filter(Boolean));
  for (const [id, output] of outputs) { if (!ids.has(id)) { stopOutput(output); outputs.delete(id); } }
  for (const config of list) await configureOutput(config);
  broadcastStatus();
}

function applyConfig(message) {
  configQueue = configQueue.then(() => applyConfigNow(message)).catch(err => { console.error('MULTI OUTPUT CONFIG ERROR:', err.message); broadcastStatus(); });
  return configQueue;
}

// A failed send (no route, wrong address) shows on the output's card; the
// status goes out when the error starts or stops, not every packet.
function noteSend(output, err) {
  const error = err ? err.message : null;
  if (!err) output.tx = (output.tx || 0) + 1;
  if (error !== output.error) { output.error = error; broadcastStatus(); }
}

function sendNetwork(output) {
  if (outputMode === 'BLIND' || !output.enabled || !udpReady || output.protocol === 'usb') return;
  const frame = frameFor(sourceUniverseFor(output));
  if (output.protocol === 'sacn') {
    const universe = clamp(output.universe, 1, 63999, 1);
    const target = output.multicast ? sacnTarget(universe) : (output.target || DEFAULT_NETWORK_TARGET);
    sacnSocket.send(buildSacn(frame, universe, output.priority), 5568, target, err => noteSend(output, err));
    return;
  }
  const target = output.target || DEFAULT_NETWORK_TARGET;
  const packet = buildArtDMX(frame, output.universe);
  const here = localAddresses();
  // 255.255.255.255 only leaves by the Mac's main network; send it to each
  // network's own broadcast address so every network the computer is on hears.
  const targets = target === '255.255.255.255' && here.broadcasts.length ? here.broadcasts : [target];
  targets.forEach((t, i) => artnetSocket.send(packet, 6454, t, i ? () => {} : err => noteSend(output, err)));
  // A visualiser on this computer (Capture…) only hears Art-Net sent to this
  // computer: a node's address goes out of the network port and never comes
  // back. sACN multicast does come back, which is why sACN reached it.
  // Capture listens on the computer's network address (Options →
  // Connectivity), others on 127.0.0.1, so the copy goes to both.
  if (output.local && !/^127\./.test(target)) {
    for (const address of ['127.0.0.1', ...here.addresses]) if (address !== target) artnetSocket.send(packet, 6454, address, () => {});
  }
}

function statusFor(output) {
  return { id: output.id, protocol: output.protocol, universe: output.universe, source: sourceUniverseFor(output), lit: frameFor(sourceUniverseFor(output)).some(v => v > 0), target: output.target || '', local: Boolean(output.local), usbDevice: output.usbDevice || '', enabled: output.enabled, connected: output.protocol === 'usb' ? Boolean(output.connected) : Boolean(output.enabled && udpReady), error: output.error || null, lostAt: output.lostAt || null, usbId: output.usbId || null, openedAs: output.connected ? output.openedAs || null : null, refreshRate: output.refreshRate, networkRefreshRate: output.protocol === 'usb' ? null : NETWORK_REFRESH_RATE, tx: output.tx || 0 };
}

function broadcastStatus() {
  if (!wss) return;
  const message = { type: 'MULTI_OUTPUT_STATUS', maxOutputs: MAX_OUTPUTS, outputs: [...outputs.values()].map(statusFor) };
  wss.clients.forEach(ws => { if (ws.readyState === WebSocket.OPEN) { try { ws.send(JSON.stringify(message)); } catch (_) {} } });
}

// ------------------------------------------------------------ finding nodes

// This computer's network addresses, so the settings can say when the target
// isn't on any network the computer is plugged into.
function networkInterfaces() {
  const list = [];
  for (const [name, addresses] of Object.entries(os.networkInterfaces())) {
    for (const a of addresses || []) {
      if (a.family !== 'IPv4' && a.family !== 4) continue;
      if (a.internal) continue;
      const ip = a.address.split('.').map(Number), mask = String(a.netmask || '255.255.255.0').split('.').map(Number);
      list.push({ name, address: a.address, netmask: a.netmask, broadcast: ip.map((b, i) => (b & mask[i]) | (~mask[i] & 255)).join('.') });
    }
  }
  return list;
}

// This computer's addresses, looked up every few seconds (Wi-Fi joins, cables
// go in) rather than 40 times a second.
let addressCache = { at: 0, addresses: [], broadcasts: [] };
function localAddresses() {
  if (Date.now() - addressCache.at > 5000) {
    const list = networkInterfaces();
    addressCache = { at: Date.now(), addresses: [...new Set(list.map(i => i.address))], broadcasts: [...new Set(list.map(i => i.broadcast))] };
  }
  return addressCache;
}

function buildArtPoll() {
  const packet = Buffer.alloc(14);
  Buffer.from('Art-Net\0', 'ascii').copy(packet, 0);
  packet.writeUInt16LE(0x2000, 8);
  packet.writeUInt16BE(14, 10);
  packet[12] = 0x02; // send ArtPollReply when something changes, too
  packet[13] = 0;
  return packet;
}

const cstr = (packet, start, length) => packet.subarray(start, start + length).toString('latin1').replace(/\0[\s\S]*$/, '').trim();

// ArtPollReply: who a node is and which universes its outputs listen to.
function parsePollReply(packet, from) {
  if (packet.length < 207 || packet.toString('latin1', 0, 8) !== 'Art-Net\0' || packet.readUInt16LE(8) !== 0x2100) return null;
  const ip = [...packet.subarray(10, 14)].join('.');
  const net = packet[18] & 0x7f, sub = packet[19] & 0x0f;
  const ports = Math.min(4, packet[173]);
  const universes = [];
  for (let i = 0; i < ports; i++) {
    const type = packet[174 + i];
    if (type & 0x80) universes.push((net << 8) | (sub << 4) | (packet[190 + i] & 0x0f));
  }
  return { ip: ip === '0.0.0.0' ? from : ip, from, name: cstr(packet, 26, 18), longName: cstr(packet, 44, 64), universes };
}

// ------------------------------------------------------- saying who we are

// Art-Net receivers like Capture find consoles by asking "who's there?"
// (ArtPoll) and listing the ones that answer (ArtPollReply): a console that
// never answers never shows up under Capture's External Universes, however
// much DMX it sends. sACN needs no answer, which is why it worked. Capture
// on this computer already has port 6454, so rather than listen for the
// question Light Spark says hello every couple of seconds, which Art-Net
// allows, to the same places its DMX goes.
const VERSION = 14;
function buildPollReply(ip, universes, bindIndex) {
  const packet = Buffer.alloc(239);
  Buffer.from('Art-Net\0', 'ascii').copy(packet, 0);
  packet.writeUInt16LE(0x2100, 8);
  String(ip).split('.').forEach((b, i) => { packet[10 + i] = Number(b) & 255; });
  packet.writeUInt16LE(6454, 14);
  packet.writeUInt16BE(1, 16);              // firmware version
  const first = universes[0] ?? 0;
  packet[18] = (first >> 8) & 0x7f;         // Net
  packet[19] = (first >> 4) & 0x0f;         // Sub-Net
  packet.writeUInt16BE(0x00ff, 20);         // OEM unknown
  packet[23] = 0xd0;                        // indicators normal, addresses set here
  Buffer.from('Light Spark', 'ascii').copy(packet, 26, 0, 17);
  Buffer.from('Light Spark lighting console', 'ascii').copy(packet, 44, 0, 63);
  Buffer.from(`#0001 [${String(universes.length).padStart(4, '0')}] Light Spark sending`, 'ascii').copy(packet, 108, 0, 63);
  packet.writeUInt16BE(universes.length, 172);
  universes.forEach((u, i) => {
    packet[174 + i] = 0x40;                 // DMX512, goes onto the network from here
    packet[178 + i] = 0x80;                 // data is coming in
    packet[186 + i] = u & 0x0f;             // SwIn: the universe it sends
  });
  packet[200] = 0x01;                       // StController: a lighting console
  String(ip).split('.').forEach((b, i) => { packet[207 + i] = Number(b) & 255; });
  packet[211] = bindIndex;
  packet[212] = 0x08;                       // 15-bit Port-Addresses (Art-Net 3/4)
  return packet;
}

// One reply per group of up to 4 universes sharing a Net and Sub-Net.
function pollReplyGroups() {
  const universes = [...new Set([...outputs.values()].filter(o => o.enabled && o.protocol === 'artnet').map(o => o.universe))].sort((a, b) => a - b);
  const groups = [];
  for (const u of universes) {
    const last = groups[groups.length - 1];
    if (last && last.length < 4 && (last[0] >> 4) === (u >> 4)) last.push(u);
    else groups.push([u]);
  }
  return groups;
}

function announce() {
  if (!udpReady || outputMode === 'BLIND') return;
  const groups = pollReplyGroups();
  if (!groups.length) return;
  const here = networkInterfaces();
  const artnet = [...outputs.values()].filter(o => o.enabled && o.protocol === 'artnet');
  // Each network hears the reply with this computer's address on that network.
  const sends = here.length ? here.map(i => ({ ip: i.address, to: [i.broadcast, i.address] })) : [{ ip: '127.0.0.1', to: [] }];
  sends[0].to.push('127.0.0.1');
  for (const o of artnet) if (o.target && o.target !== '255.255.255.255' && !/^127\./.test(o.target)) {
    const net = here.find(i => i.broadcast === o.target || i.address === o.target) || here[0];
    if (net) (sends.find(s => s.ip === net.address) || sends[0]).to.push(o.target);
  }
  for (const { ip, to } of sends) {
    groups.forEach((g, n) => {
      const packet = buildPollReply(ip, g, n + 1);
      for (const t of new Set(to)) artnetSocket.send(packet, 6454, t, () => {});
    });
  }
}
const announceTimer = setInterval(announce, 2500);

// Ask every Art-Net node on the network to say hello (ArtPoll) and collect
// the replies for a couple of seconds. Replies go to port 6454, so listen
// there if nothing else on this computer already is.
function discover(seconds = 2) {
  return new Promise(resolve => {
    const nodes = new Map();
    const sockets = [];
    const onMessage = (packet, rinfo) => {
      const node = parsePollReply(packet, rinfo.address);
      if (node && node.name === 'Light Spark' && networkInterfaces().some(i => i.address === node.ip)) return;
      if (node) nodes.set(`${node.ip}|${node.name}|${node.universes.join(',')}`, node);
    };
    const poll = socket => {
      const targets = new Set(['255.255.255.255', '2.255.255.255', '10.255.255.255', '127.0.0.1', ...networkInterfaces().flatMap(i => [i.broadcast, i.address])]);
      for (const target of targets) socket.send(buildArtPoll(), 6454, target, () => {});
    };
    const listener = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    listener.on('message', onMessage);
    listener.on('error', () => {});
    listener.bind(6454, '0.0.0.0', () => { try { listener.setBroadcast(true); } catch (_) {} poll(listener); });
    sockets.push(listener);
    artnetSocket.on('message', onMessage);
    if (udpReady) poll(artnetSocket);
    setTimeout(() => {
      artnetSocket.off('message', onMessage);
      for (const socket of sockets) { try { socket.close(); } catch (_) {} }
      resolve([...nodes.values()]);
    }, seconds * 1000);
  });
}

async function listUsbPorts() {
  const ports = await SerialPort.list();
  const seen = new Set();
  return ports.filter(p => { const path = String(p.path || ''); const key = path.replace(/^\/dev\/(tty|cu)\./, ''); if (seen.has(key)) return false; seen.add(key); return true; }).map(p => ({ path: p.path, manufacturer: p.manufacturer || null, product: p.product || null, serialNumber: p.serialNumber || null, locationId: p.locationId || null, vendorId: p.vendorId || null, productId: p.productId || null }));
}

wss = new WebSocket.Server({ host: WS_HOST, port: WS_PORT });
wss.on('listening', () => console.log(`MULTI OUTPUT SERVICE READY — ws://${WS_HOST}:${WS_PORT}`));
wss.on('error', err => console.error('MULTI OUTPUT SERVICE ERROR:', err.message));
wss.on('connection', ws => {
  ws.send(JSON.stringify({ type: 'MULTI_OUTPUT_STATUS', maxOutputs: MAX_OUTPUTS, outputs: [...outputs.values()].map(statusFor) }));
  ws.on('message', async data => {
    try {
      const message = JSON.parse(String(data));
      if (message?.type === 'MULTI_OUTPUT_CONFIG') return applyConfig(message);
      if (message?.type === 'MULTI_OUTPUT_MODE') {
        outputMode = String(message.mode).toUpperCase() === 'BLIND' || !['live', 'pro'].includes(licenseTier) ? 'BLIND' : 'LIVE';
        broadcastStatus();
        return;
      }
      if (message?.type === 'MULTI_INTERFACES') { ws.send(JSON.stringify({ type: 'MULTI_INTERFACES', interfaces: networkInterfaces() })); return; }
      if (message?.type === 'MULTI_DISCOVER') { const nodes = await discover(); ws.send(JSON.stringify({ type: 'MULTI_DISCOVERED', nodes, interfaces: networkInterfaces() })); return; }
      if (message?.type === 'MULTI_USB_PORTS') { ws.send(JSON.stringify({ type: 'MULTI_USB_PORTS', ports: await listUsbPorts() })); return; }
      if (message?.type === 'MULTI_DMX_UPDATE') {
        const incoming = message.universes && typeof message.universes === 'object' ? message.universes : {};
        for (const [u, values] of Object.entries(incoming)) {
          if (!Array.isArray(values) && !ArrayBuffer.isView(values)) continue;
          const frame = Buffer.alloc(512, 0); const src = Array.from(values).slice(0, 512);
          for (let i = 0; i < src.length; i++) frame[i] = Number(src[i]) & 0xff;
          universes.set(String(Number(u)), frame);
        }
      }
    } catch (err) { console.warn('MULTI OUTPUT MESSAGE ERROR:', err.message); }
  });
});

// One line per output in the log: what is going where, how fast, and why
// not. Written when it changes, and every 30 s while anything is on.
let lastLog = '', lastLogAt = 0, lastTx = new Map();
function logOutputs() {
  const now = Date.now(), seconds = Math.max(1, (now - (lastLogAt || now - 10000)) / 1000);
  const lines = [...outputs.values()].map((o, i) => {
    const name = o.protocol === 'sacn' ? 'sACN' : o.protocol === 'usb' ? 'USB DMX' : 'Art-Net';
    const head = `DMX OUTPUT ${i + 1}: ${name} patch universe ${sourceUniverseFor(o)}`;
    if (!o.enabled) return `${head} — OFF (tick Enabled in Settings → Outputs)`;
    if (outputMode === 'BLIND') return `${head} — HELD (Blind, or the Free licence / a backup console)`;
    const rate = Math.round(((o.tx || 0) - (lastTx.get(o.id) || 0)) / seconds);
    lastTx.set(o.id, o.tx || 0);
    const where = o.protocol === 'usb' ? `${o.usbDevice || 'no device'}${o.connected ? '' : ' (not connected)'}`
      : `universe ${o.universe} → ${o.protocol === 'sacn' && o.multicast ? 'multicast' : o.target}${o.local && !/^127\./.test(o.target) ? ` + this computer (127.0.0.1${localAddresses().addresses.map(a => `, ${a}`).join('')})` : ''}`;
    const lit = frameFor(sourceUniverseFor(o)).some(v => v > 0) ? '' : ', all levels 0';
    return `${head} as ${where} — ${o.error ? `ERROR ${o.error}` : `ON, ~${rate} packets/s${lit}`}`;
  });
  const text = lines.length ? lines.join('\n') : 'DMX OUTPUT: none set up (Settings → Outputs → Add Output)';
  const key = text.replace(/~\d+ packets/g, '');
  if (key === lastLog && now - lastLogAt < 30000) return;
  if (key === lastLog && ![...outputs.values()].some(o => o.enabled)) return;
  lastLog = key; lastLogAt = now;
  console.log(text);
}
const logTimer = setInterval(logOutputs, 2000);

// Packet counts and "lights up" change all the time; the cards show them.
const statusTimer = setInterval(() => { if ([...outputs.values()].some(o => o.enabled)) broadcastStatus(); }, 1000);

const keepAliveTimer = setInterval(() => {
  if (!wss) return;
  wss.clients.forEach(ws => { if (ws.readyState === WebSocket.OPEN) { try { ws.ping(); } catch (_) {} } });
}, WS_KEEPALIVE_INTERVAL);

async function shutdown() {
  clearInterval(keepAliveTimer);
  clearInterval(usbTimer);
  clearInterval(statusTimer);
  clearInterval(logTimer);
  clearInterval(announceTimer);
  for (const output of outputs.values()) stopOutput(output);
  try { artnetSocket.close(); } catch (_) {}
  try { sacnSocket.close(); } catch (_) {}
  try { wss?.close(); } catch (_) {}
}

function setLicenseTier(tier) {
  licenseTier = ['live', 'pro'].includes(String(tier || '').trim().toLowerCase()) ? String(tier).trim().toLowerCase() : 'free';
  if (licenseTier === 'free') outputMode = 'BLIND';
  broadcastStatus();
}

module.exports = { shutdown, outputs, parsePollReply, networkInterfaces, buildPollReply, setLicenseTier };