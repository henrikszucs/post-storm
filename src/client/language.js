import en from "./languages/en.js";
import hu from "./languages/hu.js";

const LANGUAGES = {
    "en": en,
    "hu": hu
};

const [systemLanguage] = navigator.language.split("-");
const DEFAULT_LANGUAGE = systemLanguage in LANGUAGES ? systemLanguage : "en";

let language = DEFAULT_LANGUAGE;

export const text = (key) => LANGUAGES[language][key];

// Writes the texts of the page in a language, "auto" is the language of the system
export const setLanguage = (setting) => {
    language = setting === "auto" ? DEFAULT_LANGUAGE : setting;
    document.documentElement.lang = language;
    for (const element of document.querySelectorAll("[data-text]")) {
        element.textContent = text(element.dataset["text"]);
    }
    for (const element of document.querySelectorAll("[data-label]")) {
        element.ariaLabel = text(element.dataset["label"]);
    }
};
