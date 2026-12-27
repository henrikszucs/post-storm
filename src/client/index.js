import { setLanguage, setText, text, translate } from "./language.js";
import { DEFAULT_SETTINGS, loadSettings, saveSetting } from "./settings.js";

// Every other error of a test is test-failed
const TEST_ERRORS = {
    "EAUTH": "test-password",
    "EDNS": "test-unknown-host",
    "ETIMEDOUT": "test-timeout",
    "ETLS": "test-encryption"
};

let messageTimer = 0;
const showMessage = (text) => {
    const message = document.getElementById("message");
    message.textContent = text;
    // Only a popover can be above a modal window
    message.showPopover();
    clearTimeout(messageTimer);
    messageTimer = setTimeout(() => message.hidePopover(), 4000);
};

const showError = (text, error) => {
    console.error(error);
    showMessage(text);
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

const setupConnections = (settings, providerPorts) => {
    const settingsDialog = document.getElementById("settings");
    const page = document.getElementById("settings-connections");
    const list = document.getElementById("connections");
    const template = document.getElementById("connection-row");
    const dialog = document.getElementById("connection");
    const form = dialog.querySelector("form");
    const { host, port, user, password, from } = form.elements;
    const passwordEye = form.querySelector("i");
    const deleteDialog = document.getElementById("connection-delete");
    let connections = settings["connections"];
    // What the form is open for, both are null for a new connection
    let edited = { "connection": null, "row": null };

    const save = async (changed) => {
        await saveSetting("connections", changed);
        connections = changed;
    };

    const testConnection = async (connection, row) => {
        const button = row.querySelector("[name=test]");
        const result = row.querySelector(".result");
        const details = row.querySelector(".details");
        const showResult = (key, color, message) => {
            setText(result, key);
            result.className = `result ${color}`;
            details.textContent = message;
        };

        button.disabled = true;
        showResult("test-running", "", "");
        const error = await electron.testConnection(connection);
        if (error === null) {
            showResult("test-success", "green-text", "");
        } else {
            showResult(TEST_ERRORS[error["code"]] ?? "test-failed", "error-text", error["message"]);
        }
        button.disabled = false;
    };

    const testAll = () => {
        // The button of a running test is disabled, so it is not started again
        for (const button of list.querySelectorAll("[name=test]")) {
            button.click();
        }
    };

    const openForm = (connection, row) => {
        edited = { "connection": connection, "row": row };
        setText(dialog.querySelector("h5"), connection === null ? "connection-new" : "connection-edit");
        form.reset();
        // The next password would also be readable while it is typed
        if (password.type === "text") {
            passwordEye.click();
        }
        if (connection !== null) {
            host.value = connection["host"];
            port.value = connection["port"];
            user.value = connection["user"];
            from.value = connection["from"];
        }
        // The saved password is never shown, an empty field keeps it
        password.required = connection === null;
        document.getElementById("password-saved").hidden = connection === null;
        // The messages of a form that was closed with mistakes would stay
        for (const field of form.elements) {
            field.setCustomValidity("");
        }
        dialog.showModal();
    };

    const deleteConnection = async (connection, row) => {
        deleteDialog.querySelector(".user").textContent = connection["user"];
        // It would keep the previous answer when it is closed with Escape
        deleteDialog.returnValue = "";
        deleteDialog.showModal();
        await new Promise((resolve) => deleteDialog.addEventListener("close", resolve, { "once": true }));
        if (deleteDialog.returnValue !== "delete") {
            return;
        }
        try {
            await save(connections.filter((item) => item["id"] !== connection["id"]));
            row.remove();
        } catch (error) {
            showError(text("error-save"), error);
        }
    };

    const createRow = (connection) => {
        const row = template.content.firstElementChild.cloneNode(true);
        const server = `${connection["host"]}:${connection["port"]}`;
        row.querySelector(".user").textContent = connection["user"];
        row.querySelector(".server").textContent = connection["from"] === "" ? server : `${server} – ${connection["from"]}`;
        row.querySelector("[name=test]").addEventListener("click", () => testConnection(connection, row));
        row.querySelector("[name=edit]").addEventListener("click", () => openForm(connection, row));
        row.querySelector("[name=delete]").addEventListener("click", () => deleteConnection(connection, row));
        translate(row);
        return row;
    };

    list.append(...connections.map(createRow));
    document.getElementById("connection-add").addEventListener("click", () => openForm(null, null));
    document.getElementById("connection-test-all").addEventListener("click", testAll);
    // The list is also tested every time when it is shown, from the menu or by opening the settings on its page
    const observer = new MutationObserver(() => {
        if (settingsDialog.open && page.classList.contains("active")) {
            testAll();
        }
    });
    observer.observe(settingsDialog, { "attributeFilter": ["open"] });
    observer.observe(page, { "attributeFilter": ["class"] });
    host.addEventListener("change", () => {
        const providerPort = providerPorts.get(host.value.trim().toLowerCase());
        if (providerPort !== undefined) {
            port.value = providerPort;
            // It could have a message about its earlier value
            port.setCustomValidity("");
        }
    });
    // The browser would write these in the language of the system
    form.addEventListener("invalid", ({ target }) => {
        target.setCustomValidity(text(target.validity.valueMissing ? "error-required" : "error-port"));
    }, true);
    form.addEventListener("input", ({ target }) => target.setCustomValidity(""));
    form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const { connection, row } = edited;
        // A double click would add a new connection twice
        event.submitter.disabled = true;
        try {
            const changed = {
                "id": connection === null ? crypto.randomUUID() : connection["id"],
                "host": host.value.trim(),
                "port": port.valueAsNumber,
                "user": user.value.trim(),
                "password": password.value === "" ? connection["password"] : await electron.encrypt(password.value),
                "from": from.value.trim()
            };
            if (connection === null) {
                await save([...connections, changed]);
                list.append(createRow(changed));
            } else {
                await save(connections.map((item) => item["id"] === changed["id"] ? changed : item));
                row.replaceWith(createRow(changed));
            }
            dialog.close();
            showMessage(text("connection-saved"));
        } catch (error) {
            showError(text("error-save"), error);
        }
        event.submitter.disabled = false;
    });
};

const start = async () => {
    let settings = DEFAULT_SETTINGS;
    try {
        settings = await loadSettings();
    } catch (error) {
        showError(text("error-load"), error);
    }
    setupConnections(settings, await electron.getProviderPorts());
    await setupAppearance(settings);
    document.getElementById("version").textContent = await electron.getVersion();
};

// The window is hidden until then
start().finally(() => electron.ready());
