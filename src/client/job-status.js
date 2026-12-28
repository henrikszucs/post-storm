import { getErrorText } from "./connection-errors.js";
import { whenWritten } from "./database.js";
import { formatDuration, setText, text, translate } from "./language.js";
import { prepareLetter } from "./letter-filling.js";
import { confirmAction, confirmDelete, showError } from "./messages.js";
import { setupPager } from "./pager.js";
import { loadRecipients } from "./recipients.js";
import { PAGE_SIZE, clearResults, loadResults, retryResults } from "./results.js";

// The list of the recipients who got the message or who did not, returns the functions that load and show it.
// The given functions are called after its page or its content changed, and after its recipients wait again.
const setupResults = (status, title, onChange, onRetry) => {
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

// What can be told about a job before it is sent
const loadDraft = async (id) => {
    await whenWritten();
    const recipients = await loadRecipients(id);
    const { isEmpty, isPersonal, wrong } = await prepareLetter(id, recipients);
    return { "waiting": recipients["rows"].length, "isEmpty": isEmpty, "isPersonal": isPersonal, "wrong": wrong };
};

// The step of a job where it is sent, returns the function that shows it.
// The given function is called when the recipients of the job changed.
export const setupStatus = (settings, sending, onRecipientsChange) => {
    const step = document.getElementById("job-status");
    const startButton = document.getElementById("sending-start");
    const pauseButton = document.getElementById("sending-pause");
    const progress = document.getElementById("sending-progress");
    const numbers = document.getElementById("sending-numbers");
    const stateText = document.getElementById("sending-state");
    const waitingNumber = document.getElementById("sending-waiting");
    const time = document.getElementById("sending-time");
    const way = document.getElementById("sending-way");
    const problemList = document.getElementById("sending-problems");
    let job = null;
    let isLoading = false;
    let isOutdated = false;

    const findProblems = ({ waiting, isEmpty, wrong }) => [
        !settings["connections"].some(({ id }) => job["senders"].includes(id)) && text("missing-senders"),
        waiting === 0 && text("missing-recipients"),
        isEmpty && text("missing-letter"),
        wrong.length > 0 && `${text("placeholders-wrong")} ${wrong.join(", ")}`
    ].filter(Boolean);

    const getErrors = (isRunning) => {
        const errors = sending["getErrors"](job);
        const isRetried = isRunning && errors.some(({ error }) => !error["isPermanent"]);
        return [
            ...errors.map(({ connection, error }) => [`${connection["user"]}: ${text(getErrorText(error))}`, error["message"]].filter(Boolean).join(" ")),
            isRetried && text("sending-retry")
        ].filter(Boolean);
    };

    const show = ({ draft, results }) => {
        const state = sending["getState"](job["id"]);
        if (state === null && draft === null) {
            // The job has just stopped, so it is already being loaded again
            return;
        }
        const isRunning = state !== null;
        const { waiting, isPersonal } = state ?? draft;
        const done = results.reduce((sum, { count }) => sum + count, 0);
        const isFinished = !isRunning && waiting === 0 && done > 0;
        const problems = isRunning || isFinished ? [] : findProblems(draft);
        const speed = sending["getSpeed"](job, isPersonal);

        startButton.hidden = isRunning;
        startButton.disabled = isFinished || problems.length > 0;
        pauseButton.hidden = !isRunning;
        pauseButton.disabled = isRunning && state["isStopping"];

        progress.hidden = waiting + done === 0;
        progress.max = waiting + done;
        progress.value = done;
        numbers.hidden = progress.hidden;
        stateText.hidden = !isRunning && !isFinished;
        setText(stateText, isFinished ? "sending-finished" : state?.["isStopping"] ? "sending-stopping" : "sending-running");
        waitingNumber.textContent = waiting;
        time.parentElement.hidden = waiting === 0 || speed === 0;
        time.textContent = time.parentElement.hidden ? "" : formatDuration(waiting / speed * 60);
        way.hidden = isFinished || problems.length > 0;
        setText(way, isPersonal ? "sending-personal" : "sending-bcc");

        problemList.replaceChildren(...[...problems, ...getErrors(isRunning)].map((problem) => {
            const row = document.createElement("li");
            row.textContent = problem;
            return row;
        }));
        for (const [index, list] of lists.entries()) {
            list["show"](results[index], isRunning);
        }
    };

    const load = async ({ id }) => {
        const [draft, ...results] = await Promise.all([
            sending["getState"](id) === null ? loadDraft(id) : null,
            ...lists.map((list) => list["load"](id))
        ]);
        return { "draft": draft, "results": results };
    };

    // More messages can be finished while the lists are loaded, so they are loaded once again after that
    const refresh = async () => {
        isOutdated = job !== null;
        if (isLoading) {
            return;
        }
        isLoading = true;
        while (isOutdated) {
            isOutdated = false;
            const loadedJob = job;
            try {
                const loaded = await load(loadedJob);
                // Another job can be opened while a long list is loaded
                if (job === loadedJob) {
                    show(loaded);
                }
            } catch (error) {
                showError(text("error-load-results"), error);
            }
        }
        isLoading = false;
    };

    const lists = [
        setupResults("sent", "results-sent", refresh, onRecipientsChange),
        setupResults("failed", "results-failed", refresh, onRecipientsChange)
    ];
    startButton.addEventListener("click", async () => {
        startButton.disabled = true;
        try {
            await sending["start"](job);
        } catch (error) {
            showError(text("error-sending"), error);
            refresh();
        }
    });
    pauseButton.addEventListener("click", () => sending["pause"](job["id"]));
    sending["listen"]((id) => {
        if (id === job?.["id"]) {
            refresh();
        }
    });
    // The other steps can change what is told here, and the settings too
    const observer = new MutationObserver(() => {
        if (step.classList.contains("active")) {
            refresh();
        }
    });
    observer.observe(step, { "attributeFilter": ["class"] });
    document.getElementById("settings").addEventListener("close", refresh);

    return (openedJob) => {
        job = openedJob;
        refresh();
    };
};
