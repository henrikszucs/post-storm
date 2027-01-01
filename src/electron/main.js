"use strict";
const { app, BrowserWindow, ipcMain, Menu, nativeTheme, net, powerSaveBlocker, protocol, safeStorage, screen, Tray } = require("electron");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { PROVIDER_PORTS, connect, disconnect, sendMessage, testConnection } = require("./mail.js");

const CLIENT_PATH = path.join(__dirname, "..", "client");
// The icon.svg of the client in every size that Windows needs for the window, the taskbar, the tray
// and the built program
const ICON_PATH = path.join(__dirname, "icon.ico");
// The browser stores the settings under this address, so changing it would lose them
const CLIENT_URL = "app://post-storm/";
// Windows starts the application with this argument, see setAutostart
const IS_AUTOSTARTED = process.argv.includes("--hidden");

let tray = null;
let isQuitting = false;
// Keeps the computer awake while messages are being sent, otherwise it is null
let sendingBlocker = null;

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
        // From source the window would have the icon of Electron
        "icon": ICON_PATH,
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
        } else if (sendingBlocker !== null && !win.webContents.isCrashed()) {
            // The page asks the user first, and it quits when the last message is finished
            event.preventDefault();
            isQuitting = false;
            showWindow(win);
            win.webContents.send("quit");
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

// Tray mode is on while there are texts for the icon and its menu
const setTray = (win, texts) => {
    if (texts === null) {
        tray?.destroy();
        tray = null;
        return;
    }
    if (tray === null) {
        tray = new Tray(ICON_PATH);
        tray.on("click", () => showWindow(win));
    }
    tray.setToolTip(texts["name"]);
    tray.setContextMenu(Menu.buildFromTemplate([
        { "label": texts["open"], "click": () => showWindow(win) },
        { "label": texts["quit"], "click": () => app.quit() }
    ]));
};

const setSending = (win, isSending) => {
    // The page sends the messages, but the browser would slow it down while its window is hidden
    win.webContents.setBackgroundThrottling(!isSending);
    if (isSending && sendingBlocker === null) {
        sendingBlocker = powerSaveBlocker.start("prevent-app-suspension");
    } else if (!isSending && sendingBlocker !== null) {
        powerSaveBlocker.stop(sendingBlocker);
        sendingBlocker = null;
    }
};

// The page only knows the encrypted password
const decrypt = async (connection) => {
    const { result } = await safeStorage.decryptStringAsync(Buffer.from(connection["password"], "base64"));
    return { ...connection, "password": result };
};

// Returns the error of a connection or null, because a thrown one would lose its code on the way to the page
const findError = async (task) => {
    try {
        await task();
        return null;
    } catch (error) {
        return {
            "code": error.code,
            "message": error.message,
            // It is the same until the settings of the connection are changed
            "isPermanent": error.permanent ?? error.code === "EAUTH"
        };
    }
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
    ipcMain.handle("test-connection", (event, connection) => findError(async () => testConnection(await decrypt(connection))));
    ipcMain.handle("connect", (event, connection) => findError(async () => connect(await decrypt(connection))));
    ipcMain.handle("send-message", (event, connection, message) => sendMessage(connection, message));
    ipcMain.handle("disconnect", (event, id) => disconnect(id));
    ipcMain.handle("set-sending", (event, isSending) => setSending(win, isSending));
    ipcMain.handle("set-autostart", (event, enabled) => setAutostart(enabled));
    ipcMain.handle("set-tray", (event, texts) => setTray(win, texts));
    ipcMain.handle("quit", () => app.quit());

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
