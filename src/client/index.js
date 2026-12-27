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

const setupAppearance = (settings) => {
    const form = document.getElementById("settings-appearance");
    const mode = form.elements["mode"];
    const applyMode = () => {
        ui("mode", mode.value);
        // The title bar belongs to Electron
        electron.setMode(mode.value);
    };

    mode.value = settings["mode"];
    applyMode();
    form.addEventListener("change", async () => {
        applyMode();
        try {
            await saveSetting("mode", mode.value);
        } catch (error) {
            showError("Nem sikerült menteni a témát.", error);
        }
    });
    // Follows the system when its theme changes while the application is running
    matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => ui("mode", mode.value));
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
            showMessage("Kapcsolat elmentve.");
        } catch (error) {
            showError("Nem sikerült menteni a kapcsolatot.", error);
        }
    });
};

const start = async () => {
    let settings = DEFAULT_SETTINGS;
    try {
        settings = await loadSettings();
    } catch (error) {
        showError("Nem sikerült betölteni a beállításokat.", error);
    }
    setupSettingsWindow();
    setupAppearance(settings);
    setupConnection(settings);
    document.getElementById("version").textContent = await electron.getVersion();
};

// The page is hidden until now, so it does not flash in the wrong theme
start().finally(() => {
    document.documentElement.hidden = false;
});
