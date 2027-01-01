import { formatSize, text, translate } from "../common/language.js";
import { confirmDelete, openDialog, showError, showMessage } from "../common/messages.js";
import { MAX_SIZE, getSize, hasSameName, isFileName, loadAttachments, mergeAttachments, saveAttachments, splitName } from "./attachments.js";

// The files that are sent with the message of a job, returns the function that shows them,
// and two others because the images in the text of the message share the limit with them
export const setupAttachments = () => {
    const step = document.getElementById("job-letter");
    const file = document.getElementById("attachments-file");
    const size = document.getElementById("attachments-size");
    const list = document.getElementById("attachments");
    const template = document.getElementById("attachment-row");
    const dialog = document.getElementById("attachment");
    const name = dialog.querySelector("input");
    let jobId = null;
    let attachments = [];
    let images = [];
    // The one that is open in the window
    let renamed = null;

    const getOthers = (attachment) => attachments.filter((other) => !hasSameName(other, attachment));

    // The user can only change the name before the extension
    const readName = () => {
        const [, extension] = splitName(renamed["name"]);
        return { ...renamed, "name": name.value.trim() + extension };
    };

    const findError = () => {
        if (name.value.trim() === "") {
            return text("error-required");
        }
        const changed = readName();
        if (!isFileName(changed["name"])) {
            return text("error-file-name");
        }
        return getOthers(renamed).some((other) => hasSameName(other, changed)) ? text("error-file-exists") : "";
    };

    const rename = async (attachment) => {
        renamed = attachment;
        const [start, extension] = splitName(attachment["name"]);
        name.value = start;
        name.setCustomValidity("");
        dialog.querySelector(".extension").textContent = extension;
        const answer = openDialog(dialog);
        name.select();
        if (await answer === "save") {
            change(attachments.map((other) => hasSameName(other, attachment) ? readName() : other));
        }
    };

    const remove = async (attachment) => {
        if (await confirmDelete("attachment-delete", "attachment-delete-question", attachment["name"])) {
            change(getOthers(attachment));
        }
    };

    const createRow = (attachment) => {
        const row = template.content.firstElementChild.cloneNode(true);
        row.querySelector(".name").textContent = attachment["name"];
        row.querySelector(".size").textContent = formatSize(attachment["data"].size);
        row.querySelector("[name=rename]").addEventListener("click", () => rename(attachment));
        row.querySelector("[name=delete]").addEventListener("click", () => remove(attachment));
        translate(row);
        return row;
    };

    const showSize = () => {
        const files = [...attachments, ...images];
        const sizes = `${formatSize(getSize(files))} / ${formatSize(MAX_SIZE)}`;
        size.textContent = files.length === 0 ? "" : [images.length > 0 && text("attachments-images"), sizes].filter(Boolean).join(" ");
    };
    const show = () => {
        list.replaceChildren(...attachments.map(createRow));
        showSize();
    };

    // Tells the user when these are too big together
    const canSend = (files) => {
        const isSmall = getSize(files) <= MAX_SIZE;
        if (!isSmall) {
            showMessage(text("error-attachments-size").replace("%", formatSize(MAX_SIZE)));
        }
        return isSmall;
    };

    const load = async () => {
        const shown = attachments;
        try {
            const loaded = await loadAttachments(jobId);
            // They can be changed and another job can be opened meanwhile
            if (attachments === shown) {
                attachments = loaded;
                file.disabled = false;
                show();
            }
        } catch (error) {
            showError(text("error-load-attachments"), error);
        }
    };

    const change = async (changed) => {
        attachments = changed;
        show();
        try {
            await saveAttachments(jobId, changed);
        } catch (error) {
            showError(text("error-save-attachments"), error);
        }
        // The stored ones do not need the original files, which can be changed or deleted
        await load();
    };

    const add = async (files) => {
        // The new ones would replace those that are not loaded
        if (file.disabled) {
            showMessage(text("error-load-attachments"));
            return;
        }
        const added = Array.from(files, (item) => ({ "name": item.name, "data": item }));
        const changed = mergeAttachments(attachments, added);
        if (canSend([...changed, ...images])) {
            await change(changed);
            list.lastElementChild?.scrollIntoView({ "block": "nearest" });
        }
    };

    name.addEventListener("input", () => name.setCustomValidity(findError()));
    file.addEventListener("change", () => {
        add(file.files);
        // The same file can be attached again after it was changed
        file.value = "";
    });
    // Files can also be dropped anywhere on the step
    step.addEventListener("dragover", (event) => {
        if (event.dataTransfer.types.includes("Files")) {
            event.preventDefault();
            event.dataTransfer.dropEffect = "copy";
        }
    });
    step.addEventListener("drop", (event) => {
        const { files, items } = event.dataTransfer;
        // The editor takes what is dragged from a web page
        if (files.length === 0 || event.defaultPrevented) {
            return;
        }
        event.preventDefault();
        // A folder would look like an empty file
        if (Array.from(items).some((item) => item.webkitGetAsEntry()?.isDirectory)) {
            showMessage(text("error-folder"));
        } else {
            add(files);
        }
    });
    // The sizes are in the language that can be changed there
    document.getElementById("settings").addEventListener("close", show);

    return {
        "showAttachments": (job) => {
            jobId = job["id"];
            attachments = [];
            file.disabled = true;
            show();
            return load();
        },
        "hasPlace": (inserted) => canSend([...attachments, ...inserted]),
        "setImages": (used) => {
            images = used;
            showSize();
        }
    };
};
