import { setText, text } from "../common/language.js";
import { openDialog } from "../common/messages.js";
import { isEmail } from "./recipients.js";

// Opens a window with a field for each cell of a recipient, returns the new cells or null when it is not saved
export const editRecipient = async (title, names, emailColumn, cells) => {
    const dialog = document.getElementById("recipient");
    const template = document.getElementById("recipient-field");
    const fields = names.map((name, column) => {
        const field = template.content.firstElementChild.cloneNode(true);
        field.querySelector("span").textContent = name;
        field.querySelector("input").value = cells[column];
        return field;
    });
    const inputs = fields.map((field) => field.querySelector("input"));
    const shown = inputs.map(({ value }) => value);

    const email = inputs[emailColumn];
    const check = () => {
        const typed = email.value.trim();
        const error = typed === "" ? text("error-required") : text("error-email");
        email.setCustomValidity(isEmail(typed) ? "" : error);
    };
    email.addEventListener("input", check);
    check();

    setText(dialog.querySelector("h5"), title);
    dialog.querySelector(".grid").replaceChildren(...fields);
    if (await openDialog(dialog) !== "save") {
        return null;
    }
    // A field shows a cell with more lines in one line, so that only changes when the user changed it
    return inputs.map(({ value }, column) => value === shown[column] ? cells[column] : value.trim());
};
