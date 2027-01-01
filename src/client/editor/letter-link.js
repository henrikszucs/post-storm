import { text } from "../common/language.js";
import { readLink } from "../letter/placeholders.js";
import { getElement } from "./letter-cursor.js";

// Asks for the address of a link, returns the function that opens it. The given function finds the selected image.
export const setupLink = (editor, findImage) => {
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
