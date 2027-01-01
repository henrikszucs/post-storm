import en from "../languages/en.js";
import hu from "../languages/hu.js";

const LANGUAGES = {
    "en": en,
    "hu": hu
};

const [systemLanguage] = navigator.language.split("-");
const DEFAULT_LANGUAGE = systemLanguage in LANGUAGES ? systemLanguage : "en";

let language = DEFAULT_LANGUAGE;

export const text = (key) => LANGUAGES[language][key];

// Writes the texts of the elements in a part of the page
export const translate = (root) => {
    for (const element of root.querySelectorAll("[data-text]")) {
        element.textContent = text(element.dataset["text"]);
    }
    for (const element of root.querySelectorAll("[data-label]")) {
        element.ariaLabel = text(element.dataset["label"]);
    }
};

export const formatDate = (time) => new Date(time).toLocaleString(language, { "dateStyle": "medium", "timeStyle": "short" });

// The size of files, rounded up so that only an empty one is zero
export const formatSize = (bytes) => {
    const kilobytes = Math.ceil(bytes / 1024);
    const [size, unit] = kilobytes < 1024 ? [kilobytes, "kilobyte"] : [bytes / 1024 / 1024, "megabyte"];
    return new Intl.NumberFormat(language, { "style": "unit", "unit": unit, "maximumFractionDigits": 1 }).format(size);
};

// It is only an estimate, so it is rounded up to minutes
export const formatDuration = (minutes) => {
    const time = Math.ceil(minutes);
    return new Intl.DurationFormat(language, { "style": "long" }).format({
        "days": Math.floor(time / 60 / 24),
        "hours": Math.floor(time / 60) % 24,
        "minutes": time % 60
    });
};

// Changes the text of an element, which also follows the language later
export const setText = (element, key) => {
    element.dataset["text"] = key;
    element.textContent = text(key);
};

// Writes the page in a language, "auto" is the language of the system
export const setLanguage = (setting) => {
    language = setting === "auto" ? DEFAULT_LANGUAGE : setting;
    document.documentElement.lang = language;
    translate(document);
};
