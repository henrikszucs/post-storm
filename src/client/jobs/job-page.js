import { text, translate } from "../common/language.js";
import { showError } from "../common/messages.js";
import { setupAttachments } from "../letter/job-attachments.js";
import { setupLetter } from "../letter/job-letter.js";
import { setupRecipients } from "../recipients/job-recipients.js";
import { setupStatus } from "../sending/job-status.js";
import { saveJob } from "./jobs.js";

// The page where the user goes through the steps of a job, returns the function that opens one
export const setupJobPage = (settings, sending, showJobs) => {
    const settingsDialog = document.getElementById("settings");
    const name = document.getElementById("job-name");
    const senders = document.getElementById("senders");
    const template = document.getElementById("sender-row");
    const backButton = document.getElementById("job-back");
    const links = Array.from(document.querySelectorAll("#job nav.left a"));
    const steps = links.map((link) => link.dataset["ui"]);
    const { showAttachments, hasPlace, setImages } = setupAttachments();
    const { showLetter, setRecipients } = setupLetter({ hasPlace, setImages });
    const showRecipients = setupRecipients(setRecipients);
    const showStatus = setupStatus(settings, sending, () => showRecipients(job));
    let job = { "senders": [] };
    let oldName = "";
    let isLocked = false;

    const save = async (changes) => {
        Object.assign(job, changes);
        try {
            await saveJob(job);
        } catch (error) {
            showError(text("error-save-job"), error);
        }
    };

    const showSenders = () => {
        senders.replaceChildren(...settings["connections"].map((connection) => {
            const row = template.content.firstElementChild.cloneNode(true);
            const checkbox = row.querySelector("input");
            checkbox.value = connection["id"];
            checkbox.checked = job["senders"].includes(connection["id"]);
            checkbox.ariaLabel = connection["user"];
            row.querySelector(".user").textContent = connection["user"];
            row.querySelector(".server").textContent = [connection["host"], connection["from"]].filter(Boolean).join(" – ");
            row.querySelector(".speed").textContent = connection["speed"];
            row.querySelector(".batch").textContent = connection["batch"];
            translate(row);
            return row;
        }));
    };

    // Only the last step can be used while the job is being sent
    const lock = () => {
        const wasLocked = isLocked;
        isLocked = sending["getState"](job["id"]) !== null;
        for (const link of links.slice(0, -1)) {
            link.inert = isLocked;
        }
        backButton.hidden = isLocked;
        if (wasLocked && !isLocked) {
            // Who got the message is not in the list any more
            showRecipients(job);
        }
    };

    const showStep = (step) => {
        ui(step);
        scrollTo(0, 0);
    };

    // There is nothing before the first step and after the last one, so those lead back to the list
    const move = (offset) => {
        const current = steps.findIndex((step) => document.querySelector(step).classList.contains("active"));
        const step = steps[current + offset];
        if (step === undefined) {
            showJobs();
        } else {
            showStep(step);
        }
    };

    // The window can be closed before the field loses the focus, so it is saved while typing.
    // A job without a name could not be recognized in the list, so an empty field means the old one.
    name.addEventListener("input", () => save({ "name": name.value.trim() || oldName }));
    name.addEventListener("change", () => {
        oldName = job["name"];
        name.value = oldName;
    });
    senders.addEventListener("change", () => save({
        "senders": Array.from(senders.querySelectorAll(":checked"), (checkbox) => checkbox.value)
    }));
    document.getElementById("job-close").addEventListener("click", showJobs);
    backButton.addEventListener("click", () => move(-1));
    document.getElementById("job-next").addEventListener("click", () => move(1));
    document.getElementById("job-connections").addEventListener("click", () => {
        ui("#settings-connections");
        settingsDialog.showModal();
    });
    // The connections could be changed there
    settingsDialog.addEventListener("close", showSenders);
    sending["listen"]((id) => {
        if (id === job["id"]) {
            lock();
        }
    });

    return (openedJob, isNew = false) => {
        job = openedJob;
        oldName = job["name"];
        name.value = oldName;
        showSenders();
        showRecipients(job);
        showLetter(job);
        showAttachments(job);
        showStatus(job);
        isLocked = false;
        lock();
        showStep(steps.at(isLocked ? -1 : 0));
        ui("#job");
        if (isNew) {
            // The name can only get the focus when the page is already shown
            requestAnimationFrame(() => name.select());
        }
    };
};
