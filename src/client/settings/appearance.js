import { setLanguage, text } from "../common/language.js";
import { showError } from "../common/messages.js";
import { saveSetting } from "./settings.js";

// The page of the settings with the look, the language, the automatic start and the tray mode.
// Resolves when the saved ones are in use.
export const setupAppearance = async (settings) => {
    const form = document.getElementById("settings-appearance");
    const { mode, color, language, autostart, tray } = form.elements;

    const applyTray = (enabled) => electron.setTray(enabled ? {
        "name": text("app-name"),
        "open": text("open"),
        "quit": text("quit")
    } : null);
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
            // The icon in the tray also has texts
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
