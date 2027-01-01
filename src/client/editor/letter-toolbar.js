import { setupColors } from "./letter-colors.js";
import { getElement } from "./letter-cursor.js";
import { setupLink } from "./letter-link.js";

// The buttons and the menus that change the text of the message, returns the function that sets whether there is
// something to undo and to redo. The buttons for an image and for a link need the functions of the images.
export const setupToolbar = (editor, root, images) => {
    const step = document.getElementById("job-letter");
    const undo = step.querySelector("[name=undo]");
    const redo = step.querySelector("[name=redo]");
    const clear = step.querySelector("[name=clear]");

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
    const showUndo = (canUndo, canRedo) => {
        undo.disabled = !canUndo;
        redo.disabled = !canRedo;
    };

    const runTool = (tool) => {
        tool.closest("[popover]")?.hidePopover();
        run[tool.name](tool.value);
    };
    setupColors(root);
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
    editor.addEventListener("cursor", showState);
    editor.addEventListener("select", showState);
    editor.addEventListener("undoStateChange", ({ detail }) => showUndo(detail["canUndo"], detail["canRedo"]));

    return showUndo;
};
