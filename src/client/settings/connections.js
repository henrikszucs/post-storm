import { setText, text, translate } from "../common/language.js";
import { confirmDelete, showError, showMessage } from "../common/messages.js";
import { getErrorText } from "./connection-errors.js";
import { DEFAULT_BATCH, DEFAULT_SPEED, hasSenderAddress, saveSetting } from "./settings.js";

// What is told about a number of a connection that is not in its range
const RANGE_ERRORS = {
    "port": "error-port",
    "speed": "error-speed",
    "batch": "error-batch"
};

// The page of the settings with the list of the connections, and the window where one of them is added or edited
export const setupConnections = (settings, providerPorts) => {
    const settingsDialog = document.getElementById("settings");
    const page = document.getElementById("settings-connections");
    const list = document.getElementById("connections");
    const template = document.getElementById("connection-row");
    const dialog = document.getElementById("connection");
    const form = dialog.querySelector("form");
    const { host, port, user, password, from, speed, batch } = form.elements;
    const passwordEye = form.querySelector("i");
    // What the form is open for, both are null for a new connection
    let edited = { "connection": null, "row": null };

    const save = async (changed) => {
        await saveSetting("connections", changed);
        settings["connections"] = changed;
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
            showResult(getErrorText(error), "error-text", error["message"]);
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
            speed.value = connection["speed"];
            batch.value = connection["batch"];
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
        if (!await confirmDelete("connection-delete", "connection-delete-question", connection["user"])) {
            return;
        }
        try {
            await save(settings["connections"].filter((item) => item["id"] !== connection["id"]));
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
        row.querySelector(".speed").textContent = connection["speed"];
        row.querySelector(".batch").textContent = connection["batch"];
        row.querySelector("[name=test]").addEventListener("click", () => testConnection(connection, row));
        row.querySelector("[name=edit]").addEventListener("click", () => openForm(connection, row));
        row.querySelector("[name=delete]").addEventListener("click", () => deleteConnection(connection, row));
        translate(row);
        return row;
    };

    speed.defaultValue = DEFAULT_SPEED;
    batch.defaultValue = DEFAULT_BATCH;
    list.append(...settings["connections"].map(createRow));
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
        // The sender already has a message, it is checked below
        if (!target.validity.customError) {
            target.setCustomValidity(text(target.validity.valueMissing ? "error-required" : RANGE_ERRORS[target.name]));
        }
    }, true);
    form.addEventListener("input", ({ target }) => {
        target.setCustomValidity("");
        // A change of the user can also correct the sender
        from.setCustomValidity("");
    });
    form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const { connection, row } = edited;
        // The test of the connection does not notice this, but the server would refuse every message
        if (!hasSenderAddress({ "from": from.value.trim(), "user": user.value.trim() })) {
            from.setCustomValidity(text("error-from"));
            from.reportValidity();
            return;
        }
        // A double click would add a new connection twice
        event.submitter.disabled = true;
        try {
            const changed = {
                "id": connection === null ? crypto.randomUUID() : connection["id"],
                "host": host.value.trim(),
                "port": port.valueAsNumber,
                "user": user.value.trim(),
                "password": password.value === "" ? connection["password"] : await electron.encrypt(password.value),
                "from": from.value.trim(),
                "speed": speed.valueAsNumber,
                "batch": batch.valueAsNumber
            };
            if (connection === null) {
                await save([...settings["connections"], changed]);
                list.append(createRow(changed));
            } else {
                await save(settings["connections"].map((item) => item["id"] === changed["id"] ? changed : item));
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
