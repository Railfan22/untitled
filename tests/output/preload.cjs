"use strict";
// A pretend phone remote, so page/control.js can send what a phone sends.
window.LXRemote = {
  published: null, handler: null,
  publish(json) { this.published = JSON.parse(json); },
  onCommand(fn) { this.handler = fn; },
  onInfo() {},
  getInfo: async () => ({ enabled: false, running: false, clients: 0, addresses: [], port: 0 }),
  setEnabled: async () => ({ enabled: false, running: false, clients: 0, addresses: [], port: 0 }),
  regeneratePin: async () => ({ enabled: false, running: false, clients: 0, addresses: [], port: 0 })
};
// Anything a script throws, from the first line of the page on.
window.testErrors = [];
window.addEventListener("error", e => window.testErrors.push(e.message || `couldn't load ${e.target?.src || e.target?.href}`));
window.addEventListener("unhandledrejection", e => window.testErrors.push(`unhandled: ${e.reason?.message || e.reason}`));
