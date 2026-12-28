import { packImages } from "./images.js";
import { text } from "./language.js";
import { setupEditor } from "./letter-editor.js";
import { EMPTY_LETTER, loadLetter, saveLetter } from "./letters.js";
import { showError } from "./messages.js";
import { findPlaceholders, getNames } from "./placeholders.js";

// The text of the editor in one piece, with the place of its parts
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

// The step of a job where its message is written, returns the functions that show the message and the placeholders.
// The attachments need to know about the images, because there is one limit for all files of a message.
export const setupLetter = ({ hasPlace, setImages }) => {
    const subject = document.getElementById("letter-subject");
    const priority = document.getElementById("letter-priority");
    const root = document.getElementById("letter-text");
    const menu = document.getElementById("placeholders");
    const template = document.getElementById("placeholder-row");
    const wrongInText = document.getElementById("letter-wrong");
    // It cannot be saved until it is loaded, so this is null until then
    let jobId = null;
    let openedId = null;
    let names = [];
    const pending = new Map();
    let isSaving = false;

    const save = async () => {
        if (jobId === null) {
            return;
        }
        // Every change is saved while typing, but only the last one when the earlier ones are not written yet
        pending.set(jobId, { "subject": subject.value, "html": editor.read(), "priority": priority.value });
        if (isSaving) {
            return;
        }
        isSaving = true;
        for (const [id, letter] of pending) {
            pending.delete(id);
            try {
                await saveLetter(id, letter);
            } catch (error) {
                showError(text("error-save-letter"), error);
            }
        }
        isSaving = false;
    };

    // Colors the placeholders of the text without changing it
    const highlights = { "placeholder": new Highlight(), "wrong-placeholder": new Highlight() };
    for (const [name, highlight] of Object.entries(highlights)) {
        CSS.highlights.set(name, highlight);
    }

    const isWrong = ({ column }) => names.length > 0 && column === -1;

    const showWrong = (element, placeholders) => {
        const wrong = new Set(placeholders.filter(isWrong).map((placeholder) => placeholder["text"]));
        element.querySelector(".names").textContent = Array.from(wrong).join(", ");
        return wrong.size > 0;
    };

    const showPlaceholders = () => {
        const { content, parts } = readParts(root);
        const inText = findPlaceholders(content, names);
        for (const highlight of Object.values(highlights)) {
            highlight.clear();
        }
        // The placeholders are in order, so the parts are only read once
        let index = 0;
        const getPart = (position) => {
            while (parts[index + 1]?.["start"] <= position) {
                index++;
            }
            return parts[index];
        };
        for (const placeholder of inText) {
            const { start } = placeholder;
            const end = start + placeholder["text"].length;
            const first = getPart(start);
            const last = getPart(end - 1);
            highlights[isWrong(placeholder) ? "wrong-placeholder" : "placeholder"].add(new StaticRange({
                "startContainer": first["node"],
                "startOffset": start - first["start"],
                "endContainer": last["node"],
                "endOffset": end - last["start"]
            }));
        }
        // The address of a link can also have placeholders
        const inLinks = Array.from(root.querySelectorAll("a"), (link) => findPlaceholders(link.getAttribute("href"), names)).flat();
        wrongInText.hidden = !showWrong(wrongInText, [...inText, ...inLinks]);
        subject.parentElement.classList.toggle("invalid", showWrong(subject.parentElement, findPlaceholders(subject.value, names)));
    };

    const showChanges = () => {
        showPlaceholders();
        setImages(packImages(editor.read())["images"]);
    };
    const change = () => {
        showChanges();
        save();
    };
    const editor = setupEditor(change, hasPlace);
    subject.addEventListener("input", change);
    priority.addEventListener("change", save);

    const show = (letter) => {
        subject.value = letter["subject"];
        priority.value = letter["priority"];
        editor.show(letter["html"]);
        showChanges();
    };

    const insertIntoSubject = (placeholder) => {
        subject.focus();
        // The only way that can be undone
        document.execCommand("insertText", false, placeholder);
    };
    // Both the subject and the text have a button for the same menu
    let insert = editor["insert"];
    menu.addEventListener("beforetoggle", ({ newState, source }) => {
        if (newState === "open") {
            insert = source.closest("#letter-tools") === null ? insertIntoSubject : editor["insert"];
        }
    });
    menu.addEventListener("click", ({ target }) => {
        const button = target.closest("button");
        if (button !== null) {
            menu.hidePopover();
            insert(button.value);
        }
    });

    return {
        "setRecipients": (recipients) => {
            names = getNames(recipients);
            const [first] = recipients["rows"];
            for (const row of menu.querySelectorAll("li")) {
                row.remove();
            }
            menu.append(...names.map((name, column) => {
                const row = template.content.firstElementChild.cloneNode(true);
                const button = row.querySelector("button");
                button.value = `{${name}}`;
                button.querySelector(".max").textContent = button.value;
                button.querySelector(".example").textContent = first?.[column] ?? "";
                return row;
            }));
            showPlaceholders();
        },
        "showLetter": async (job) => {
            openedId = job["id"];
            jobId = null;
            show(EMPTY_LETTER);
            try {
                // The last change can still wait for an earlier one when the same job is opened again
                const letter = pending.get(job["id"]) ?? await loadLetter(job["id"]);
                // Another job can be opened while a long message is loaded
                if (openedId === job["id"]) {
                    show(letter);
                    jobId = job["id"];
                }
            } catch (error) {
                showError(text("error-load-letter"), error);
            }
        }
    };
};
