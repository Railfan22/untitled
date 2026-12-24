"use strict";

/*
 * OSC out: Light Spark telling other software what to do, or what it's doing.
 *
 *   osc /go                           send to the address set in Tools → OSC
 *   osc /cue/5/start                  QLab: start its cue 5
 *   osc 192.168.1.20:8000 /scene 3    send somewhere else, with a value
 *
 * In a cue's Command, that's a lighting cue that starts a sound. With "Tell it
 * about every cue" on, each GO also sends /lightspark/cue/active "5" "Name",
 * and /lightspark/cue/done "5" when the fade ends.
 *
 *   send text 192.168.1.20:7000 PLAY 3     plain words, for software without OSC
 *   send midi note 60 100     also: send midi cc 7 64, send midi program 5
 *                             (add "channel 2" for another MIDI channel)
 *
 * OSC in is desk-link.js and js/qlab-connect-link.js.
 */
(function () {
  if (window.LXOsc) return;
  const S = () => window.State || {};
  const say = (m, t = "ok") => (window.log?.(m, t), true);
  const esc = v => String(v ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const STORE = "lx-osc-out";
  let config = { host: "127.0.0.1", port: 53000, announce: false };
  try { config = { ...config, ...JSON.parse(localStorage.getItem(STORE) || "{}") }; } catch (_) {}
  const save = () => { try { localStorage.setItem(STORE, JSON.stringify(config)); } catch (_) {} };
  let last = "";

  // osc [host:port] /address value value "some words"
  function parse(text) {
    const m = String(text || "").trim().match(/^(?:([a-z0-9][a-z0-9.-]*)(?::(\d{2,5}))?\s+)?(\/\S+)\s*(.*)$/i);
    if (!m) return null;
    const args = [...m[4].matchAll(/"([^"]*)"|(\S+)/g)].map(a => (a[1] != null ? a[1] : /^-?\d+$/.test(a[2]) ? { i: Number(a[2]) } : /^-?\d*\.\d+$/.test(a[2]) ? { f: Number(a[2]) } : a[2]));
    const port = Number(m[2] || config.port);
    if (!(port > 0 && port < 65536)) return null;
    return { host: m[1] || config.host, port, address: m[3], args };
  }
  async function send(message, quiet = false) {
    if (!window.LXOscOut) { if (!quiet) say("Sending OSC needs the Light Spark app", "warn"); return false; }
    const r = await window.LXOscOut.send(message).catch(e => ({ error: e.message }));
    last = r?.error ? `Couldn't send ${message.address}: ${r.error}` : `Sent ${message.address} to ${message.host}:${message.port}`;
    if (r?.error) say(last, "warn"); else if (!quiet) say(last);
    window.LXTools?.refresh();
    return !r?.error;
  }
  async function sendText(text) {
    const m = text.match(/^([a-z0-9][a-z0-9.-]*):(\d{2,5})\s+(.+)$/i);
    if (!m) return say("Try: send text 192.168.1.20:7000 PLAY 3", "warn");
    if (!window.LXOscOut?.text) return say("Sending needs the Light Spark app", "warn");
    const r = await window.LXOscOut.text({ host: m[1], port: Number(m[2]), text: m[3] }).catch(e => ({ error: e.message }));
    return say(r?.error ? `Couldn't send that: ${r.error}` : `Sent “${m[3]}” to ${m[1]}:${m[2]}`, r?.error ? "warn" : "ok");
  }
  // note 60 100 [channel 2] → the bytes, or null.
  function midiBytes(text) {
    const m = String(text).trim().toLowerCase().match(/^(note|cc|control|program|pc)\s+(\d+)(?:\s+(off|\d+))?(?:\s+(?:channel|ch)\s+(\d+))?$/);
    if (!m) return null;
    const a = Number(m[2]), b = m[3] === "off" ? 0 : Number(m[3] ?? 127), ch = Number(m[4] || 1) - 1;
    if (a > 127 || b > 127 || ch < 0 || ch > 15) return null;
    if (/^p/.test(m[1])) return m[3] == null ? [0xc0 | ch, a] : null;
    return m[1] === "note" ? [(b ? 0x90 : 0x80) | ch, a, b] : [0xb0 | ch, a, b];
  }
  async function sendMidi(text) {
    const bytes = midiBytes(text);
    if (!bytes) return say("Try: send midi note 60 100, send midi note 60 off, send midi cc 7 64, or send midi program 5", "warn");
    const port = await window.LXShowControl?.sendRaw(bytes);
    return say(port ? `MIDI sent to ${port}` : "There's no MIDI output. Connect one, or turn on the IAC Driver in Audio MIDI Setup", port ? "ok" : "warn");
  }
  window.LXCommands.use("osc", previous => function (raw) {
    const out = String(raw ?? "").trim().match(/^send (text|midi)(?:\s+(.+))?$/i);
    if (out) { (out[1].toLowerCase() === "text" ? sendText : sendMidi)(out[2] || ""); return true; }
    const m = String(raw ?? "").trim().match(/^osc(?:\s+(.+))?$/i);
    if (!m) return previous.apply(this, arguments);
    if (!m[1]) { window.LXTools?.show("osc"); return true; }
    const message = parse(m[1]);
    if (!message) return say("Try: osc /go, osc /cue/5/start, or osc 192.168.1.20:8000 /scene 3", "warn");
    send(message);
    return true;
  });

  // (A backup or a second screen follows the show, but only the desk in control speaks.)
  const speaks = () => config.announce && window.LXOscOut && (window.LXSession?.inControl?.() ?? true) && !["client", "mirror"].includes(window.LXSession?.role?.());
  window.addEventListener("lx-cue-started", e => {
    const cue = e.detail?.cue;
    if (cue && speaks()) send({ host: config.host, port: config.port, address: "/lightspark/cue/active", args: [window.formatCueNumber(cue.number), String(cue.name || "")] }, true);
  });
  window.addEventListener("lx-cue-complete", e => {
    const cue = S().cues?.[e.detail?.index];
    if (cue && speaks()) send({ host: config.host, port: config.port, address: "/lightspark/cue/done", args: [window.formatCueNumber(cue.number)] }, true);
  });

  function html() {
    const row = (a, b) => `<tr><td><code>${a}</code></td><td>${b}</td></tr>`;
    return `<section class="tl-box"><h4>Light Spark starts QLab</h4><p class="tl-note">If QLab is on this computer, leave these as they are.</p><div class="tl-form"><label>Send to<input class="tl-in" data-osc="host" value="${esc(config.host)}" placeholder="127.0.0.1" style="width:150px"></label><label>Port<input class="tl-in" data-osc="port" type="number" value="${esc(config.port)}" style="width:90px"></label><label class="tick"><input type="checkbox" data-osc="announce"${config.announce ? " checked" : ""}> Tell it about every cue</label></div>
      <div class="tl-row"><button type="button" class="btn-secondary" data-osca="test">Send a test</button><span>${esc(last)}</span></div>
      <p class="tl-note">Then put <code>osc /cue/5/start</code> in a lighting cue's Command on GO. That cue now starts QLab's cue 5.</p></section>
      <section class="tl-box"><h4>QLab starts Light Spark</h4><p class="tl-note">Turn it on in Settings, under QLab Connect. Then send any of these to port 8830, unless you've changed it there:</p>
      <table class="tl-table"><tbody>${row("/lightspark/go", "GO. Also /back, /stop, /blackout, /cue/5/go")}${row("/lightspark/light/5/level 50", "Light 5 to 50%")}${row("/lightspark/light/5/fader 0.5", "The same, for faders that send 0 to 1")}${row("/lightspark/light/5/colour 255 0 0", "Red, green, blue, 0 to 255. Or a name: red")}${row("/lightspark/group/front/level 50", "A group. Write spaces in its name as _")}${row("/lightspark/master 80", "The grand master")}${row("/lightspark/list/2/go", "GO on cue list 2")}${row("/lightspark/macro/1", "Run macro 1")}</tbody></table></section>`;
  }
  document.addEventListener("change", e => {
    const k = e.target.dataset?.osc; if (!k) return;
    if (k === "announce") config.announce = e.target.checked;
    if (k === "host") config.host = /^[a-z0-9][a-z0-9.-]*$/i.test(e.target.value.trim()) ? e.target.value.trim() : config.host;
    if (k === "port") { const p = Number(e.target.value); if (p > 0 && p < 65536) config.port = Math.round(p); }
    save();
  });
  document.addEventListener("click", e => { if (e.target.closest?.("#toolsBody [data-osca='test']")) send({ host: config.host, port: config.port, address: "/lightspark/test", args: [{ i: 1 }] }); });
  window.LXTools?.add("osc", "OSC", html);
  window.LXOsc = Object.freeze({ parse, send, midiBytes, config: () => ({ ...config }), set: next => { config = { ...config, ...next }; save(); } });
})();
