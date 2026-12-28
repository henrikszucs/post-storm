import { setupAttachments } from "./job-attachments.js";
import { setupLetter } from "./job-letter.js";
import { setupRecipients } from "./job-recipients.js";
import { saveJob } from "./jobs.js";
import { text, translate } from "./language.js";
import { showError } from "./messages.js";

// The page where the user goes through the steps of a job, returns the function that opens one
export const setupJobPage = (settings, showJobs) => {
    const settingsDialog = document.getElementById("settings");
    const name = document.getElementById("job-name");
    const senders = document.getElementById("senders");
    const template = document.getElementById("sender-row");
    const steps = Array.from(document.querySelectorAll("#job nav.left a"), (link) => link.dataset["ui"]);
    const { showAttachments, hasPlace, setImages } = setupAttachments();
    const { showLetter, setRecipients } = setupLetter({ hasPlace, setImages });
    const showRecipients = setupRecipients(setRecipients);
    let job = { "senders": [] };
    let oldName = "";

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
            translate(row);
            return row;
        }));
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
    document.getElementById("job-back").addEventListener("click", () => move(-1));
    document.getElementById("job-next").addEventListener("click", () => move(1));
    document.getElementById("job-connections").addEventListener("click", () => {
        ui("#settings-connections");
        settingsDialog.showModal();
    });
    // The connections could be changed there
    settingsDialog.addEventListener("close", showSenders);

    return (openedJob, isNew = false) => {
        job = openedJob;
        oldName = job["name"];
        name.value = oldName;
        showSenders();
        showRecipients(job);
        showLetter(job);
        showAttachments(job);
        showStep(steps[0]);
        ui("#job");
        if (isNew) {
            // The name can only get the focus when the page is already shown
            requestAnimationFrame(() => name.select());
        }
    };
};
