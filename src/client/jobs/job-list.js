import { formatDate, text, translate } from "../common/language.js";
import { confirmDelete, showError, showMessage } from "../common/messages.js";
import { setupPager } from "../common/pager.js";
import { PAGE_SIZE, createJob, deleteJobs, loadJobs } from "./jobs.js";

// The list of the jobs, returns the function that shows it
export const setupJobList = (sending, openJob) => {
    const list = document.getElementById("jobs");
    const template = document.getElementById("job-row");
    const selectPage = document.getElementById("jobs-select");
    const deleteButton = document.getElementById("jobs-delete");
    const addButton = document.getElementById("job-add");
    // The names of the selected jobs by their ids, the ones on other pages are also kept
    const selected = new Map();
    let page = 0;

    const showSelection = () => {
        const checkboxes = Array.from(list.querySelectorAll("input"));
        const checked = checkboxes.filter((checkbox) => checkbox.checked).length;
        selectPage.checked = checked > 0 && checked === checkboxes.length;
        selectPage.indeterminate = checked > 0 && checked < checkboxes.length;
        deleteButton.disabled = selected.size === 0;
        deleteButton.querySelector(".count").textContent = selected.size === 0 ? "" : `(${selected.size})`;
    };

    const showState = (row, id) => {
        const state = sending["getState"](id);
        const element = row.querySelector(".sending");
        element.hidden = state === null;
        if (state !== null) {
            const { waiting, isStopping } = state;
            element.textContent = `${text(isStopping ? "sending-stopping" : "sending-running")} ${text("sending-waiting")} ${waiting}`;
        }
    };

    const createRow = (job) => {
        const row = template.content.firstElementChild.cloneNode(true);
        row.dataset["id"] = job["id"];
        const checkbox = row.querySelector("input");
        checkbox.checked = selected.has(job["id"]);
        if (checkbox.checked) {
            // It could be renamed since it was selected
            selected.set(job["id"], job["name"]);
        }
        checkbox.ariaLabel = job["name"];
        checkbox.addEventListener("change", () => {
            if (checkbox.checked) {
                selected.set(job["id"], job["name"]);
            } else {
                selected.delete(job["id"]);
            }
            showSelection();
        });
        row.querySelector(".name").textContent = job["name"];
        row.querySelector(".created").textContent = formatDate(job["id"]);
        showState(row, job["id"]);
        row.querySelector("[name=edit]").addEventListener("click", () => openJob(job));
        translate(row);
        return row;
    };

    const showPage = async (wantedPage) => {
        try {
            const { count, jobs, ...loaded } = await loadJobs(wantedPage);
            page = loaded["page"];
            list.replaceChildren(...jobs.map(createRow));
            showPager(page, PAGE_SIZE, count);
            showSelection();
        } catch (error) {
            showError(text("error-load-jobs"), error);
        }
    };

    const showPager = setupPager(document.getElementById("jobs-pages"), async (wantedPage) => {
        await showPage(wantedPage);
        scrollTo(0, 0);
    });
    selectPage.addEventListener("change", () => {
        // Every click below also changes the state of this one
        const { checked } = selectPage;
        for (const checkbox of list.querySelectorAll("input")) {
            if (checkbox.checked !== checked) {
                checkbox.click();
            }
        }
    });
    deleteButton.addEventListener("click", async () => {
        const [name] = selected.values();
        const names = selected.size === 1 ? name : `${selected.size} ${text("jobs-count")}`;
        if (!await confirmDelete("jobs-delete", "jobs-delete-question", names)) {
            return;
        }
        const ids = Array.from(selected.keys());
        if (ids.some((id) => sending["getState"](id) !== null)) {
            showMessage(text("sending-stopping"));
        }
        try {
            await Promise.all(ids.map(sending["pause"]));
            await deleteJobs(ids);
            selected.clear();
        } catch (error) {
            showError(text("error-delete-jobs"), error);
        }
        await showPage(page);
    });
    addButton.addEventListener("click", async () => {
        // A double click would add two jobs, so it stays disabled until the list is shown again
        addButton.disabled = true;
        try {
            openJob(await createJob(text("job-new")), true);
            page = 0;
        } catch (error) {
            showError(text("error-save-job"), error);
            addButton.disabled = false;
        }
    });
    sending["listen"]((id) => {
        const row = list.querySelector(`[data-id="${id}"]`);
        if (row !== null) {
            showState(row, id);
        }
    });
    // The dates are in the language that can be changed there
    document.getElementById("settings").addEventListener("close", () => showPage(page));

    return async () => {
        await showPage(page);
        addButton.disabled = false;
        ui("#job-list");
        scrollTo(0, 0);
    };
};
