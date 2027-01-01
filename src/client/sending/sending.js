import { loadJob } from "../jobs/jobs.js";
import { EMPTY_RECIPIENTS } from "../recipients/recipients.js";
import { loadUnfinished, prepareSending, settle } from "./progress.js";
import { setupSenders } from "./senders.js";

// Closing the program waits at most this long for the messages that are just being sent
const HALT_TIME = 60 * 1000;

// Waits for something that has no event
const until = async (isTrue) => {
    while (!isTrue()) {
        await new Promise((resolve) => setTimeout(resolve, 20));
    }
};

// Nothing is taken from the list any more while the end of the job is being stored
const hasWaiting = ({ recipients, taken, isFinishing }) => !isFinishing && taken < recipients["rows"].length;

// Sends the messages of the jobs. A connection sends one message at once, but more connections work at the same time.
// The given function prepares the message of a job for its recipients.
export const setupSending = (settings, prepareLetter) => {
    // The jobs that are being sent by their ids, in the order of their turns
    const running = new Map();
    const listeners = new Set();
    let isHalted = false;

    const tell = (id, error) => {
        // The program only closes after this is false, see halt
        if (!isHalted) {
            electron.setSending(running.size > 0);
        }
        for (const listener of listeners) {
            listener(id, error);
        }
    };

    // A job gets its recipients a little sooner than its message, and another one can be sent meanwhile
    const canSend = (sending) => !isHalted && !sending["isStopping"] && sending["letter"] !== null && hasWaiting(sending);

    // Ends the jobs that have nothing more to send, but not before their last messages have a result
    const finish = async () => {
        for (const sending of Array.from(running.values())) {
            const { id, letter, active, isStopping, isFinishing } = sending;
            // This is not canSend, because closing the program only interrupts a job and does not end it
            const hasMore = !isStopping && hasWaiting(sending) && getSenders(sending).length > 0;
            // Another connection can also finish the same job
            if (letter === null || hasMore || active > 0 || isFinishing) {
                continue;
            }
            // It counts as running until everything is stored
            sending["isFinishing"] = true;
            let { error } = sending;
            try {
                await settle(id);
            } catch (failure) {
                error ??= failure;
            }
            running.delete(id);
            tell(id, error);
        }
    };

    const { getSenders, startWorking, forgetErrors, getErrors, getSpeed } = setupSenders(settings, running, {
        "canSend": canSend,
        "tell": tell,
        "finish": finish
    });

    const start = async (job) => {
        const { id, senders } = job;
        if (running.has(id)) {
            return;
        }
        const sending = {
            "id": id,
            "senders": senders,
            "recipients": EMPTY_RECIPIENTS,
            // It is null until the job is ready to be sent
            "letter": null,
            "files": [],
            "taken": 0,
            "pending": new Set(),
            "active": 0,
            "isStopping": false,
            "isFinishing": false
        };
        running.set(id, sending);
        try {
            sending["letter"] = await prepareSending(sending, prepareLetter);
        } catch (error) {
            running.delete(id);
            throw error;
        }
        // Nothing can wait between these two, or another connection could end the job because of an old error
        forgetErrors(senders);
        tell(id);
        startWorking();
        await finish();
    };

    return {
        "start": start,
        // Resolves when the last messages of the job are also finished
        "pause": async (id) => {
            const sending = running.get(id);
            if (sending !== undefined) {
                sending["isStopping"] = true;
                tell(id);
                await finish();
                await until(() => running.get(id) !== sending);
            }
        },
        // Continues the jobs that were being sent when the program was closed
        "resume": async () => {
            for (const id of await loadUnfinished()) {
                try {
                    await start(await loadJob(id));
                } catch (error) {
                    tell(id, error);
                }
            }
        },
        // Stops before the program is closed, the jobs continue when it starts again
        "halt": async () => {
            isHalted = true;
            const end = performance.now() + HALT_TIME;
            const isDone = ({ active, isFinishing }) => active === 0 && !isFinishing;
            await until(() => running.values().every(isDone) || performance.now() > end);
            await electron.setSending(false);
        },
        // Has to be called when the settings of the connections change
        "update": async () => {
            forgetErrors();
            startWorking();
            await finish();
        },
        // The function gets the id of a job every time when something happens to it, and an error when that stopped it
        "listen": (listener) => listeners.add(listener),
        // What the page shows about a job while it is being sent, otherwise null
        "getState": (id) => {
            const sending = running.get(id);
            if (sending === undefined) {
                return null;
            }
            const { recipients, taken, pending, letter, isStopping } = sending;
            const sizes = Array.from(pending, ([start, end]) => end - start);
            return {
                "waiting": recipients["rows"].length - taken + sizes.reduce((sum, size) => sum + size, 0),
                "isPersonal": letter?.["isPersonal"] ?? false,
                "isStopping": isStopping
            };
        },
        "getErrors": getErrors,
        "getSpeed": getSpeed
    };
};
