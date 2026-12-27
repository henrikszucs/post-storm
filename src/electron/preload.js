"use strict";
const { contextBridge, ipcRenderer } = require("electron");

// Everything the client can ask from Electron
contextBridge.exposeInMainWorld("electron", {
    "getVersion": () => ipcRenderer.invoke("get-version"),
    "setMode": (mode) => ipcRenderer.invoke("set-mode", mode),
    "encrypt": (text) => ipcRenderer.invoke("encrypt", text)
});
