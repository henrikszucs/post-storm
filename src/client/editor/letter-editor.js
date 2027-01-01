import { text } from "../common/language.js";
import { showMessage } from "../common/messages.js";
import { parseText } from "../letter/images.js";
import Squire from "../libs/squire/squire.min.js";
import { followCursor } from "./letter-cursor.js";
import { setupImages } from "./letter-images.js";
import { setupToolbar } from "./letter-toolbar.js";
import { readPasted } from "./pasted.js";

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

// The editor of the message with its toolbar, returns the functions that show, read and extend its text.
// The given functions are called after every change, and to ask whether there is enough place for more images.
export const setupEditor = (onInput, hasPlace) => {
    const root = document.getElementById("letter-text");
    const frame = document.getElementById("letter-frame");
    const editor = new Squire(root, {
        "sanitizeToDOMFragment": (html) => parseText(html, SANITIZER),
        "willCutCopy": (html) => COPIED + html
    });
    const images = setupImages(editor, root, hasPlace);
    const showUndo = setupToolbar(editor, root, images);

    editor.linkRegExp = LINK;
    // The first two would jump to the start and to the end of the text, the last one would make a program code
    for (const key of ["PageUp", "PageDown", "Ctrl-d"]) {
        editor.setKeyHandler(key, null);
    }
    editor.addEventListener("input", () => {
        // The page stays in its place while the size of an image is changed
        if (!frame.matches(":active")) {
            followCursor(editor);
        }
        onInput();
    });
    // The height of a new image is only known after the text has it
    root.addEventListener("load", () => {
        if (document.activeElement === root) {
            followCursor(editor);
        }
    }, true);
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
            showUndo(false, false);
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
