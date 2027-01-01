import { whenWritten } from "../common/database.js";
import { formatDuration, setText, text } from "../common/language.js";
import { showError } from "../common/messages.js";
import { prepareLetter } from "../letter/letter-filling.js";
import { loadRecipients } from "../recipients/recipients.js";
import { getErrorText } from "../settings/connection-errors.js";
import { setupResults } from "./job-results.js";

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
