"use strict";
const { app, BrowserWindow, ipcMain, nativeTheme, net, protocol, safeStorage, screen } = require("electron");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const CLIENT_PATH = path.join(__dirname, "..", "client");
// The browser stores the settings under this address, so changing it would lose them
const CLIENT_URL = "app://post-storm/";

// Serves the files of the client, and nothing from outside its folder
const serveClient = (request) => {
    const file = path.join(CLIENT_PATH, decodeURIComponent(new URL(request.url).pathname));
    if (!file.startsWith(CLIENT_PATH + path.sep)) {
        return new Response("Not found", { "status": 404 });
    }
    return net.fetch(pathToFileURL(file).toString());
};

const createMainWindow = () => {
    // The size of the screen without the taskbar
    const { width, height } = screen.getPrimaryDisplay().workAreaSize;
    const win = new BrowserWindow({
        "width": Math.round(width * 0.8),
        "height": Math.round(height * 0.8),
        "minWidth": 800,
        "minHeight": 600,
        "show": false,
        "webPreferences": {
            "preload": path.join(__dirname, "preload.js")
        }
    });
    win.setMenu(null);
    // Without a menu only this opens DevTools
    if (!app.isPackaged) {
        win.webContents.on("before-input-event", (event, input) => {
            if (input.type === "keyDown" && input.key === "F12") {
                win.webContents.toggleDevTools();
            }
        });
    }
    win.once("ready-to-show", () => win.show());
    win.loadURL(CLIENT_URL + "index.html");
    return win;
};

const start = () => {
    protocol.handle("app", serveClient);

    ipcMain.handle("get-version", () => app.getVersion());
    ipcMain.handle("set-mode", (event, mode) => {
        nativeTheme.themeSource = mode === "auto" ? "system" : mode;
    });
    ipcMain.handle("encrypt", async (event, text) => {
        const encrypted = await safeStorage.encryptStringAsync(text);
        return encrypted.toString("base64");
    });

    const win = createMainWindow();
    app.on("second-instance", () => {
        if (win.isMinimized()) {
            win.restore();
        }
        win.show();
        win.focus();
    });
};

// Starting the application again only brings the running one forward
if (app.requestSingleInstanceLock()) {
    protocol.registerSchemesAsPrivileged([{
        "scheme": "app",
        "privileges": {
            "standard": true,
            "secure": true,
            "supportFetchAPI": true
        }
    }]);
    app.whenReady().then(start);
} else {
    app.quit();
}
