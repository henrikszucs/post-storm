import { setText, text, translate } from "../common/language.js";
import { confirmAction, confirmDelete, showError } from "../common/messages.js";
import { setupPager } from "../common/pager.js";
import { PAGE_SIZE, clearResults, loadResults, retryResults } from "./results.js";

// The list of the recipients who got the message or who did not, returns the functions that load and show it.
// The given functions are called after its page or its content changed, and after its recipients wait again.
export const setupResults = (status, title, onChange, onRetry) => {
    const root = document.getElementById(`results-${status}`);
    root.append(document.getElementById("result-list").content.cloneNode(true));
    translate(root);
    setText(root.querySelector(".title"), title);
    const list = root.querySelector("ul");
    const template = document.getElementById("result-row");
    const retryButton = root.querySelector("[name=retry]");
    const clearButton = root.querySelector("[name=clear]");
    let jobId = null;
    let count = 0;
    let page = 0;

    const createRow = ({ emailColumn, cells, reason }) => {
        const row = template.content.firstElementChild.cloneNode(true);
        row.querySelector(".name").textContent = cells[emailColumn];
        row.querySelector(".details").textContent = cells.filter((cell, column) => column !== emailColumn && cell !== "").join(", ");
        // It is either a text of the program or the answer of the server
        row.querySelector(".reason").textContent = reason === null ? "" : text(reason) ?? reason;
        return row;
    };

    const showPager = setupPager(root.querySelector(".pages"), (wantedPage) => {
        page = wantedPage;
        onChange();
    });
    const change = async (question, task) => {
        if (!await question) {
            return;
        }
        try {
            await task(jobId, status);
        } catch (error) {
            showError(text("error-save-results"), error);
        }
        onChange();
    };
    const getName = () => `${text(title)}: ${count} ${text("recipients-count")}`;
    retryButton.addEventListener("click", () => change(
        confirmAction("results-retry", "results-retry-question", getName(), "results-retry"),
        async () => {
            await retryResults(jobId, status);
            onRetry();
        }
    ));
    clearButton.addEventListener("click", () => change(
        confirmDelete("results-clear", "results-clear-question", getName()),
        () => clearResults(jobId, status)
    ));

    return {
        "load": (id) => {
            if (id !== jobId) {
                jobId = id;
                page = 0;
            }
            return loadResults(id, status, page);
        },
        "show": ({ results, ...loaded }, isRunning) => {
            ({ count, page } = loaded);
            root.querySelector(".count").textContent = `(${count})`;
            list.replaceChildren(...results.map(createRow));
            showPager(page, PAGE_SIZE, count);
            // The recipients of a job cannot change while it is being sent
            retryButton.disabled = count === 0 || isRunning;
            clearButton.disabled = count === 0;
        }
    };
};
