import { setLanguage, text } from "./language.js";
import { DEFAULT_SETTINGS, loadSettings, saveSetting } from "./settings.js";

let messageTimer = 0;
const showMessage = (text) => {
    const message = document.getElementById("message");
    message.textContent = text;
    // Only a popover can be above the settings, because they are a modal window
    message.showPopover();
    clearTimeout(messageTimer);
    messageTimer = setTimeout(() => message.hidePopover(), 4000);
};

const showError = (text, error) => {
    console.error(error);
    showMessage(text);
};

const setupSettingsWindow = () => {
    const dialog = document.getElementById("settings");
    // Beer CSS does not notice when Escape closes a modal window and would leave it on the screen
    dialog.addEventListener("close", () => {
        if (dialog.classList.contains("active")) {
            ui("#settings");
        }
    });
};

const setupAppearance = async (settings) => {
    const form = document.getElementById("settings-appearance");
    const { mode, color, language, autostart, tray } = form.elements;

    const applyTray = (enabled) => electron.setTray(enabled ? { "open": text("open"), "quit": text("quit") } : null);
    const apply = {
        "mode": (value) => {
            ui("mode", value);
            // The title bar belongs to Electron
            return electron.setMode(value);
        },
        "color": (value) => {
            for (const control of color) {
                if (control.type === "radio") {
                    control.checked = control.value === value;
                } else {
                    control.value = value;
                }
            }
            // The palette is filled when none of the predefined colors is in use
            document.getElementById("custom-color").classList.toggle("border", color.value !== "");
            return ui("theme", value);
        },
        "language": (value) => {
            setLanguage(value);
            // The menu in the tray also has texts
            return applyTray(tray.checked);
        },
        "autostart": (value) => electron.setAutostart(value),
        "tray": applyTray
    };
    const getValue = (control) => control.type === "checkbox" ? control.checked : control.value;

    // The palette sends many inputs while a color is being chosen, but only one change at the end
    form.addEventListener("input", ({ target }) => apply[target.name](getValue(target)));
    form.addEventListener("change", async ({ target }) => {
        try {
            await saveSetting(target.name, getValue(target));
        } catch (error) {
            showError(text("error-save"), error);
        }
    });
    // Follows the system when its theme changes while the application is running
    matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => ui("mode", mode.value));

    mode.value = settings["mode"];
    language.value = settings["language"];
    autostart.checked = settings["autostart"];
    tray.checked = settings["tray"];
    await apply["mode"](settings["mode"]);
    await apply["color"](settings["color"]);
    await apply["language"](settings["language"]);
    if (settings["autostart"]) {
        // The application may have been moved since the last start
        await apply["autostart"](true);
    }
};

const setupConnection = (settings) => {
    const form = document.getElementById("settings-connection");
    const { host, port, user, password, from } = form.elements;
    let connection = settings["connection"];

    const showConnection = () => {
        host.value = connection["host"];
        port.value = connection["port"];
        user.value = connection["user"];
        from.value = connection["from"];
        // The saved password is never shown, an empty field keeps it
        password.value = "";
        password.required = connection["password"] === "";
        document.getElementById("password-saved").hidden = password.required;
    };

    showConnection();
    // The browser would write these in the language of the system
    form.addEventListener("invalid", ({ target }) => {
        target.setCustomValidity(text(target.validity.valueMissing ? "error-required" : "error-port"));
    }, true);
    form.addEventListener("input", ({ target }) => target.setCustomValidity(""));
    form.addEventListener("submit", async (event) => {
        event.preventDefault();
        try {
            const changed = {
                "host": host.value.trim(),
                "port": port.valueAsNumber,
                "user": user.value.trim(),
                "password": password.value === "" ? connection["password"] : await electron.encrypt(password.value),
                "from": from.value.trim()
            };
            await saveSetting("connection", changed);
            connection = changed;
            showConnection();
            showMessage(text("connection-saved"));
        } catch (error) {
            showError(text("error-save"), error);
        }
    });
};

const start = async () => {
    let settings = DEFAULT_SETTINGS;
    try {
        settings = await loadSettings();
    } catch (error) {
        showError(text("error-load"), error);
    }
    setupSettingsWindow();
    setupConnection(settings);
    await setupAppearance(settings);
    document.getElementById("version").textContent = await electron.getVersion();
};

// The window is hidden until then
start().finally(() => electron.ready());
