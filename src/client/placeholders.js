import { isEmail } from "./recipients.js";

// The name of a column between braces, for example {Name}
const PLACEHOLDER = /\{(?!\s*\})([^{}\n]+)\}/g;

// The text of the editor can have special spaces and an invisible character
const normalize = (name) => name.replace(/\u200B/g, "").replace(/\s+/g, " ").trim();

const getColumn = (names, name) => {
    const searched = normalize(name).toLowerCase();
    return names.findIndex((item) => item.toLowerCase() === searched);
};

// The names that the placeholders of the columns have, a column without a usable name has its number
export const getNames = ({ header, rows }) => {
    const names = [];
    for (const [column, cell] of (header ?? rows[0] ?? []).entries()) {
        const name = normalize(cell);
        const isUsable = header !== null && name !== "" && !/[{}]/.test(name) && getColumn(names, name) === -1;
        names.push(isUsable ? name : String(column + 1));
    }
    return names;
};

// Finds the placeholders of a text, the column of a wrong one is -1
export const findPlaceholders = (text, names) => Array.from(text.matchAll(PLACEHOLDER), (match) => ({
    "text": match[0],
    "start": match.index,
    "column": getColumn(names, match[1])
}));

// Makes a link from what the user typed, returns null when it cannot be one
export const readLink = (typed) => {
    // The whole address can come from a column
    if (/^(?:\{[^{}\n]+\}|mailto:|tel:)/i.test(typed)) {
        return typed;
    }
    if (isEmail(typed)) {
        return `mailto:${typed}`;
    }
    const link = /^https?:\/\//i.test(typed) ? typed : `https://${typed}`;
    return URL.parse(link.replace(PLACEHOLDER, "x.x"))?.hostname.includes(".") ? link : null;
};
