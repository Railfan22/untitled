'use strict';
const { contextBridge, ipcRenderer } = require('electron');
// Not "Lock": browsers have one of their own.
contextBridge.exposeInMainWorld('LXCover', {
  state: () => ipcRenderer.invoke('lx-lock-state'),
  open: pin => ipcRenderer.invoke('lx-lock-open', pin)
});
