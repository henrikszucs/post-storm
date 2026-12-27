"use strict";
const { contextBridge, ipcRenderer } = require("electron");

// Everything the client can ask from Electron
contextBridge.exposeInMainWorld("electron", {
    "ready": () => ipcRenderer.invoke("ready"),
    "getVersion": () => ipcRenderer.invoke("get-version"),
    "setMode": (mode) => ipcRenderer.invoke("set-mode", mode),
    "encrypt": (text) => ipcRenderer.invoke("encrypt", text),
    "getProviderPorts": () => ipcRenderer.invoke("get-provider-ports"),
    "testConnection": (connection) => ipcRenderer.invoke("test-connection", connection),
    "setAutostart": (enabled) => ipcRenderer.invoke("set-autostart", enabled),
    "setTray": (texts) => ipcRenderer.invoke("set-tray", texts)
});
