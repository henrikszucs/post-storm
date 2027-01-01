import { isEmail } from "../recipients/recipients.js";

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

// The text of an element in one piece, with the place of its parts
const readParts = (root) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    const parts = [];
    let content = "";
    while (walker.nextNode()) {
        const node = walker.currentNode;
        if (node instanceof Text) {
            parts.push({ "node": node, "start": content.length });
            content += node.data;
        } else if (/^(?:BLOCKQUOTE|BR|DIV|LI|OL|UL)$/.test(node.nodeName)) {
            content += "\n";
        }
    }
    return { "content": content, "parts": parts };
};

// Finds the placeholders in the text of an element, also when only some letters of one are bold
export const findInElement = (root, names) => {
    const { content, parts } = readParts(root);
    // The placeholders are in order, so the parts are only read once
    let index = 0;
    const getPart = (position) => {
        while (parts[index + 1]?.["start"] <= position) {
            index++;
        }
        return parts[index];
    };
    return findPlaceholders(content, names).map((placeholder) => {
        const { start } = placeholder;
        const end = start + placeholder["text"].length;
        const first = getPart(start);
        const last = getPart(end - 1);
        return {
            ...placeholder,
            "range": new StaticRange({
                "startContainer": first["node"],
                "startOffset": start - first["start"],
                "endContainer": last["node"],
                "endOffset": end - last["start"]
            })
        };
    });
};

const decode = (part) => {
    try {
        return decodeURIComponent(part);
    } catch {
        return part;
    }
};

// The browser encodes the placeholders of a link that is pasted. Other addresses can have encoded braces too,
// so these are only placeholders when they have the name of a column.
const decodePlaceholders = (address, names) => address.replace(/(\{|%7B)([^{}\n]+?)(?:\}|%7D)/gi, (part, brace, encoded) => {
    const name = decode(encoded);
    return brace === "{" || getColumn(names, name) !== -1 ? `{${name}}` : part;
});

// The addresses of the links can also have placeholders
export const findInLinks = (root, names) => Array.from(root.querySelectorAll("a[href]"), (link) => (
    findPlaceholders(decodePlaceholders(link.getAttribute("href"), names), names)
)).flat();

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

// Writes the values of a recipient in the place of the placeholders, the given function changes each value before.
// It also gets what is already filled before the value.
const fill = (content, names, cells, change) => {
    let filled = "";
    let end = 0;
    for (const { text, start, column } of findPlaceholders(content, names)) {
        filled += content.slice(end, start);
        filled += column === -1 ? text : change(cells[column].trim(), filled);
        end = start + text.length;
    }
    return filled + content.slice(end);
};

// Fills a text that has only one line
export const fillText = (content, names, cells) => fill(content, names, cells, (value) => value.replace(/\s+/g, " "));

// Fills the address of a link, returns null when it is not an address with these values
export const fillLink = (address, names, cells) => {
    const decoded = decodePlaceholders(address, names);
    if (findPlaceholders(decoded, names).length === 0) {
        return address;
    }
    return readLink(fill(decoded, names, cells, (value, before) => {
        // The whole address or the name of the site is written as it is
        if (/^(?:https?:\/\/[^/?#]*)?$/i.test(before)) {
            return value;
        }
        // These characters would mean something else in an address
        const encode = /[?#]/.test(before) ? encodeURIComponent : encodeURI;
        return encode(value.toWellFormed());
    }));
};
