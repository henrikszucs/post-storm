import { setText } from "./language.js";

let messageTimer = 0;

export const showMessage = (text) => {
    const message = document.getElementById("message");
    message.textContent = text;
    // Only a popover can be above a modal window
    message.showPopover();
    clearTimeout(messageTimer);
    messageTimer = setTimeout(() => message.hidePopover(), 4000);
};

export const showError = (text, error) => {
    console.error(error);
    showMessage(text);
};

// Opens a window and waits until it is closed, returns the value of the button that closed it
export const openDialog = async (dialog) => {
    // It would keep the previous value when it is closed with Escape
    dialog.returnValue = "";
    dialog.showModal();
    await new Promise((resolve) => dialog.addEventListener("close", resolve, { "once": true }));
    return dialog.returnValue;
};

// Asks the user before something is done, the name tells what it is done with
export const confirmAction = async (title, question, name, action) => {
    const dialog = document.getElementById("confirm");
    setText(dialog.querySelector("h5"), title);
    setText(dialog.querySelector("p"), question);
    dialog.querySelector(".name").textContent = name;
    setText(dialog.querySelector("[value=yes]"), action);
    return await openDialog(dialog) === "yes";
};

export const confirmDelete = (title, question, name) => confirmAction(title, question, name, "delete");
