import { parseText } from "./images.js";
import { text, translate } from "./language.js";
import { setupImages } from "./letter-images.js";
import Squire from "./libs/squire/squire.min.js";
import { showMessage } from "./messages.js";
import { readPasted } from "./pasted.js";
import { readLink } from "./placeholders.js";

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

// A message has nothing else, so anything else is left out when it is loaded
const SANITIZER = {
    "elements": [
        "a", "b", "blockquote", "br", "div", "i", "li", "ol", "s", "span", "sub", "sup", "u", "ul",
        { "name": "img", "attributes": ["alt", "src", "width"] }
    ],
    "attributes": ["class", "href", "style"]
};

// Marks what is copied from a message, because that can be pasted without a change
const COPIED = "<!--post-storm-->";

// The own one of the editor would leave out the placeholder from the end of a typed link
const LINK = /\b(?:((?:https?:\/\/|www\.)(?:[^\s<>{}]|\{[^{}\s]+\})*(?:[^\s<>{}()[\]?!.,:;'"]|\{[^{}\s]+\}))|([\w.%+-]{1,64}@(?:[\w-]+\.)+[a-z]{2,}))/i;

// Of a text with the normal size
const LINE_HEIGHT = 24;

const getElement = (node) => node instanceof Text ? node.parentElement : node;

// Asks for the address of a link, returns the function that opens it. The given function finds the selected image.
const setupLink = (editor, findImage) => {
    const dialog = document.getElementById("link");
    const form = dialog.querySelector("form");
    const { address, label, remove } = form.elements;

    remove.addEventListener("click", () => {
        dialog.close();
        editor.removeLink();
    });
    form.addEventListener("input", () => address.setCustomValidity(""));
    form.addEventListener("submit", (event) => {
        event.preventDefault();
        const link = readLink(address.value.trim());
        if (link === null) {
            address.setCustomValidity(text("error-link"));
            address.reportValidity();
            return;
        }
        dialog.close();
        if (label.disabled) {
            editor.makeLink(link);
        } else {
            const element = document.createElement("a");
            element.setAttribute("href", link);
            element.textContent = label.value.trim() || address.value.trim();
            editor.insertHTML(element.outerHTML);
            editor.focus();
        }
    });

    return () => {
        const range = editor.getSelection();
        const link = (findImage() ?? getElement(range.commonAncestorContainer)).closest("a");
        if (link !== null) {
            // The cursor can be anywhere in the link that is changed
            range.selectNodeContents(link);
            editor.setSelection(range);
        }
        form.reset();
        address.setCustomValidity("");
        address.value = link?.getAttribute("href") ?? "";
        remove.hidden = link === null;
        // The selected text becomes the link, so only a new one needs a text
        label.disabled = !range.collapsed;
        label.parentElement.hidden = label.disabled;
        dialog.showModal();
    };
};

// The editor of the message with its toolbar, returns the functions that show, read and extend its text.
// The given functions are called after every change, and to ask whether there is enough place for more images.
export const setupEditor = (onInput, hasPlace) => {
    const step = document.getElementById("job-letter");
    const root = document.getElementById("letter-text");
    const editor = new Squire(root, {
        "sanitizeToDOMFragment": (html) => parseText(html, SANITIZER),
        "willCutCopy": (html) => COPIED + html
    });
    const images = setupImages(editor, root, hasPlace);
    const undo = step.querySelector("[name=undo]");
    const redo = step.querySelector("[name=redo]");
    const clear = step.querySelector("[name=clear]");
    const frame = document.getElementById("letter-frame");

    const toggle = (tag) => {
        if (editor.hasFormat(tag)) {
            editor.changeFormat(null, { "tag": tag });
        } else {
            editor.changeFormat({ "tag": tag });
        }
    };
    const toggleList = (tag) => {
        if (editor.hasFormat(tag)) {
            editor.removeList();
        } else if (tag === "UL") {
            editor.makeUnorderedList();
        } else {
            editor.makeOrderedList();
        }
    };
    // What the buttons do by their names
    const run = {
        "undo": () => editor.undo(),
        "redo": () => editor.redo(),
        "size": (size) => editor.setFontSize(size),
        "format": toggle,
        "color": (color) => editor.setTextColor(color),
        "highlight": (color) => editor.setHighlightColor(color),
        "align": (side) => editor.setTextAlignment(side),
        "list": toggleList,
        "link": setupLink(editor, images["findSelected"]),
        "image": images["choose"],
        "clear": () => editor.removeAllFormatting()
    };

    const showState = () => {
        const range = editor.getSelection();
        const { fontSize, textAlign } = getComputedStyle(getElement(range.startContainer));
        for (const button of step.querySelectorAll("button:is([name=align], [name=format], [name=list], [name=size])")) {
            const { name, value } = button;
            button.ariaPressed = (name === "format" || name === "list") && editor.hasFormat(value)
                || name === "align" && value === (textAlign === "start" ? "" : textAlign)
                || name === "size" && value === (fontSize === "16px" ? "" : fontSize);
        }
        clear.disabled = range.collapsed;
    };

    const getCursorPlace = () => {
        const range = editor.getSelection();
        if (range.getClientRects().length > 0) {
            return range.getBoundingClientRect();
        }
        // In an empty line and next to an image there is only an element, the cursor is at the bottom of that
        const { startContainer, startOffset } = range;
        const { bottom } = getElement(startContainer.childNodes[Math.max(0, startOffset - 1)] ?? startContainer).getBoundingClientRect();
        return { "top": bottom - LINE_HEIGHT, "bottom": bottom };
    };

    // The browser scrolls to the cursor when it moves that, but not when the editor does
    const followCursor = () => {
        const { top, bottom } = getCursorPlace();
        const { scrollPaddingTop, scrollPaddingBottom } = getComputedStyle(document.documentElement);
        const above = Math.min(0, top - parseFloat(scrollPaddingTop));
        const below = Math.max(0, bottom + parseFloat(scrollPaddingBottom) - innerHeight);
        scrollBy(0, above || below);
    };

    const createSwatch = (name, color) => {
        const swatch = document.createElement("button");
        swatch.name = name;
        swatch.value = color;
        swatch.style.backgroundColor = color;
        swatch.ariaLabel = color;
        return swatch;
    };
    const setupColors = (name, property, shade) => {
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
    setupColors("color", "color", 1);
    setupColors("highlight", "backgroundColor", 2);

    const runTool = (tool) => {
        tool.closest("[popover]")?.hidePopover();
        run[tool.name](tool.value);
    };
    // The cursor stays in the text while the buttons and the frame of an image are clicked
    step.addEventListener("mousedown", (event) => {
        if (event.target.closest("button, #letter-frame") !== null) {
            event.preventDefault();
        }
    });
    step.addEventListener("click", ({ target }) => {
        const button = target.closest("button[name]");
        // The attachments also have buttons
        if (button !== null && button.name in run) {
            runTool(button);
        }
    });
    step.addEventListener("change", ({ target }) => {
        if (target.type === "color") {
            runTool(target);
        }
    });

    editor.linkRegExp = LINK;
    // The first two would jump to the start and to the end of the text, the last one would make a program code
    for (const key of ["PageUp", "PageDown", "Ctrl-d"]) {
        editor.setKeyHandler(key, null);
    }
    editor.addEventListener("input", () => {
        // The page stays in its place while the size of an image is changed
        if (!frame.matches(":active")) {
            followCursor();
        }
        onInput();
    });
    // The height of a new image is only known after the text has it
    root.addEventListener("load", () => {
        if (document.activeElement === root) {
            followCursor();
        }
    }, true);
    editor.addEventListener("cursor", showState);
    editor.addEventListener("select", showState);
    editor.addEventListener("undoStateChange", ({ detail }) => {
        undo.disabled = !detail["canUndo"];
        redo.disabled = !detail["canRedo"];
    });
    editor.addEventListener("willPaste", (event) => {
        const { detail } = event;
        const { html } = detail;
        if (!images["hasPlaceFor"](html)) {
            event.preventDefault();
            return;
        }
        if (!html.includes(COPIED)) {
            detail["fragment"] = readPasted(html);
            editor.addDetectedLinks(detail["fragment"], detail["fragment"]);
        }
        if (detail["fragment"].querySelectorAll("img").length < Array.from(html.matchAll(/<img\b/gi)).length) {
            showMessage(text("images-left-out"));
        }
    });

    return {
        "show": (html) => {
            images["forget"]();
            editor.setHTML(html);
            // What was done in another message cannot be undone in this one
            undo.disabled = true;
            redo.disabled = true;
        },
        "read": () => editor.getHTML(),
        "insert": (content) => {
            // The editor only deletes the selected text, because its own way would lose the format of the place
            editor.insertPlainText("");
            editor.focus();
            document.execCommand("insertText", false, content);
        }
    };
};
