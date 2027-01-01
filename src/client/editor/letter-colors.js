import { translate } from "../common/language.js";

// The names of the colors with a dark one for the text and a light one for its background
const COLORS = [
    ["color-purple", "#7b1fa2", "#e1bee7"],
    ["color-indigo", "#303f9f", "#c5cae9"],
    ["color-blue", "#1976d2", "#bbdefb"],
    ["color-teal", "#00796b", "#b2dfdb"],
    ["color-green", "#388e3c", "#c8e6c9"],
    ["color-yellow", "#f9a825", "#fff59d"],
    ["color-orange", "#e65100", "#ffe0b2"],
    ["color-red", "#d32f2f", "#ffcdd2"],
    ["color-pink", "#c2185b", "#f8bbd0"]
];

const createSwatch = (name, color) => {
    const swatch = document.createElement("button");
    swatch.name = name;
    swatch.value = color;
    swatch.style.backgroundColor = color;
    swatch.ariaLabel = color;
    return swatch;
};

const setupMenu = (root, name, property, shade) => {
    const menu = document.getElementById(`letter-${name}`);
    const swatches = COLORS.map((color) => {
        const swatch = createSwatch(name, color[shade]);
        swatch.dataset["label"] = color[0];
        return swatch;
    });
    const colors = menu.querySelector(".colors");
    colors.append(...swatches);
    translate(colors);
    menu.addEventListener("beforetoggle", () => {
        // The other colors of the message can also be used again
        const known = swatches.map((swatch) => swatch.style.backgroundColor);
        const used = Array.from(root.querySelectorAll(`.${name}`), (element) => element.style[property]);
        const own = Array.from(new Set(used)).filter((color) => !known.includes(color)).slice(0, COLORS.length);
        colors.replaceChildren(...swatches, ...own.map((color) => createSwatch(name, color)));
    });
};

// Fills the menus with the colors of the text and of its background, the toolbar handles their buttons
export const setupColors = (root) => {
    setupMenu(root, "color", "color", 1);
    setupMenu(root, "highlight", "backgroundColor", 2);
};
