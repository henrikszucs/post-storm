"use strict";
const { app, BrowserWindow, ipcMain, Menu, nativeTheme, net, protocol, safeStorage, screen, Tray } = require("electron");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { PROVIDER_PORTS, testConnection } = require("./mail.js");

const CLIENT_PATH = path.join(__dirname, "..", "client");
// The browser stores the settings under this address, so changing it would lose them
const CLIENT_URL = "app://post-storm/";
// Windows starts the application with this argument, see setAutostart
const IS_AUTOSTARTED = process.argv.includes("--hidden");

let tray = null;
let isQuitting = false;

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
    // A file that is dropped on the window would open in a new one
    win.webContents.setWindowOpenHandler(() => ({ "action": "deny" }));
    // Without a menu only this opens DevTools
    if (!app.isPackaged) {
        win.webContents.on("before-input-event", (event, input) => {
            if (input.type === "keyDown" && input.key === "F12") {
                win.webContents.toggleDevTools();
            }
        });
    }

    const showAtStart = () => {
        // After an automatic start in tray mode the icon is enough
        if (!IS_AUTOSTARTED || tray === null) {
            win.show();
        }
    };
    // A page that cannot start is never ready, but its window has to appear to see why
    const timer = setTimeout(showAtStart, 5000);
    // The page is ready when its settings are applied, so it never appears in the wrong colors
    ipcMain.handle("ready", () => {
        clearTimeout(timer);
        showAtStart();
    });

    win.on("close", (event) => {
        if (tray !== null && !isQuitting) {
            event.preventDefault();
            win.hide();
        }
    });
    win.loadURL(CLIENT_URL + "index.html");
    return win;
};

const showWindow = (win) => {
    if (win.isMinimized()) {
        win.restore();
    }
    win.show();
    win.focus();
};

// Tray mode is on while there are texts for the menu of the icon
const setTray = (win, texts) => {
    if (texts === null) {
        tray?.destroy();
        tray = null;
        return;
    }
    if (tray === null) {
        tray = new Tray(path.join(__dirname, "tray.ico"));
        tray.setToolTip(app.name);
        tray.on("click", () => showWindow(win));
    }
    tray.setContextMenu(Menu.buildFromTemplate([
        { "label": texts["open"], "click": () => showWindow(win) },
        { "label": texts["quit"], "click": () => app.quit() }
    ]));
};

const setAutostart = (enabled) => {
    const command = {
        "path": process.execPath,
        // From source Electron also has to know what to run
        "args": app.isPackaged ? ["--hidden"] : [app.getAppPath(), "--hidden"]
    };
    // It can be turned off in the Task Manager too, and must stay off there
    const { launchItems } = app.getLoginItemSettings(command);
    app.setLoginItemSettings({
        ...command,
        // Otherwise the packaged application would not find what was set from source
        "name": app.name,
        "openAtLogin": enabled,
        "enabled": launchItems.every((item) => item.enabled)
    });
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
    ipcMain.handle("get-provider-ports", () => PROVIDER_PORTS);
    ipcMain.handle("test-connection", async (event, connection) => {
        try {
            const { result } = await safeStorage.decryptStringAsync(Buffer.from(connection["password"], "base64"));
            await testConnection({ ...connection, "password": result });
            return null;
        } catch (error) {
            // A thrown error would lose its code on the way to the page
            return { "code": error.code, "message": error.message };
        }
    });
    ipcMain.handle("set-autostart", (event, enabled) => setAutostart(enabled));
    ipcMain.handle("set-tray", (event, texts) => setTray(win, texts));

    const win = createMainWindow();
    app.on("second-instance", () => showWindow(win));
    app.on("before-quit", () => {
        isQuitting = true;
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
