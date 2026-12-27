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

// Asks the user before something is deleted, the name tells what it is
export const confirmDelete = async (title, question, name) => {
    const dialog = document.getElementById("delete");
    setText(dialog.querySelector("h5"), title);
    setText(dialog.querySelector("p"), question);
    dialog.querySelector(".name").textContent = name;
    // It would keep the previous answer when it is closed with Escape
    dialog.returnValue = "";
    dialog.showModal();
    await new Promise((resolve) => dialog.addEventListener("close", resolve, { "once": true }));
    return dialog.returnValue === "delete";
};
