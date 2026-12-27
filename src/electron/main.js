"use strict";
const { app, BrowserWindow } = require("electron");
const path = require("node:path");

const createMainWindow = () => {
    const win = new BrowserWindow({
        "width": 1000,
        "height": 700
    });
    // The default menu gives reload and DevTools, which are only for development
    if (app.isPackaged) {
        win.setMenu(null);
    }
    win.loadFile(path.join(__dirname, "..", "client", "index.html"));
};

app.whenReady().then(createMainWindow);
