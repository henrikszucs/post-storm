import { text } from "../common/language.js";
import { readEmails, readRecipients, startsWithHeader } from "./recipients.js";

// The window where recipients can be pasted or typed as a text, returns the function that opens it.
// It stays open while the given function does not accept the recipients.
export const setupRecipientsText = (load) => {
    const dialog = document.getElementById("recipients-text");
    const form = dialog.querySelector("form");
    const { content, header } = form.elements;
    // The header is recognized until the user sets it
    let isHeaderSet = false;

    const update = () => {
        if (!isHeaderSet) {
            header.checked = startsWithHeader(content.value);
        }
        // An example of what can be written in the empty field
        content.placeholder = header.checked
            ? `${text("recipient-name")};${text("recipient-email")}\nAnna;anna@example.com\nViktor;viktor@example.com`
            : "anna@example.com\nviktor@example.com";
        content.setCustomValidity("");
    };

    content.addEventListener("input", update);
    header.addEventListener("change", () => {
        isHeaderSet = true;
        update();
    });
    form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const recipients = header.checked
            ? readRecipients(content.value, true)
            : readEmails(content.value, text("recipient-email"));
        if (recipients === null) {
            content.setCustomValidity(text("error-no-email"));
            content.reportValidity();
        } else if (await load(recipients)) {
            dialog.close();
        }
    });

    // Before it opens and also before it closes, the browser would need seconds to close it with a long text
    dialog.addEventListener("beforetoggle", () => {
        form.reset();
        isHeaderSet = false;
        update();
    });

    return () => dialog.showModal();
};
