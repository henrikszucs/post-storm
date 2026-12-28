import { getTable, whenWritten, write } from "./database.js";
import { loadJob } from "./jobs.js";
import idb from "./libs/easy-idb/idb.min.js";
import { EMPTY_RECIPIENTS, isEmail, loadRecipients } from "./recipients.js";
import { createResults } from "./results.js";

// A job has a row here while it is being sent. It tells how many recipients were already taken from the list,
// and which parts of these have no result yet, because their messages are just being sent.
const TABLE = "sendings";

const HOUR = 60 * 60 * 1000;
// A server that could not be reached is tried again after this time
const RETRY_TIME = 60 * 1000;
// Closing the program waits at most this long for the messages that are just being sent
const HALT_TIME = 60 * 1000;

// Waits for something that has no event
const until = async (isTrue) => {
    while (!isTrue()) {
        await new Promise((resolve) => setTimeout(resolve, 20));
    }
};

const saveProgress = (table, { id, taken, pending }) => idb.RowSet(table, [[id, { "taken": taken, "pending": Array.from(pending) }]]);

// Nothing is taken from the list any more while the end of the job is being stored
const hasWaiting = ({ recipients, taken, isFinishing }) => !isFinishing && taken < recipients["rows"].length;

// Ends the sending of a job where it was stored last, and returns the recipients who still wait for the message.
// The ones without a result are failed after an error or a power failure, so nobody gets the message twice.
const settle = async (id) => {
    const [recipients, [progress]] = await Promise.all([loadRecipients(id), idb.RowGet(getTable(TABLE), [id])]);
    if (progress === undefined) {
        return recipients;
    }
    const { rows } = recipients;
    const lost = progress["pending"].flatMap(([start, end]) => rows.slice(start, end));
    const waiting = { ...recipients, "rows": rows.slice(progress["taken"]) };
    await write([TABLE, "recipients", "results"], (table, recipientTable, resultTable) => Promise.all([
        idb.RowDel(table, [id]),
        idb.RowSet(recipientTable, [[id, waiting]]),
        idb.RowSet(resultTable, createResults(id, recipients, lost, lost.map(() => "result-lost")))
    ]));
    return waiting;
};

// Sends the messages of the jobs. A connection sends one message at once, but more connections work at the same time.
// The given function prepares the message of a job for its recipients.
export const setupSending = (settings, prepareLetter) => {
    // The jobs that are being sent by their ids, in the order of their turns
    const running = new Map();
    // The ids of the connections that have something to send
    const working = new Set();
    const lastTimes = new Map();
    const errors = new Map();
    const sleeping = new Set();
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

    const getConnection = (id) => settings["connections"].find((connection) => connection["id"] === id);

    // A connection can be deleted in the settings, and a server can lock a user who tries a wrong password many times
    const getSenders = ({ senders }) => senders.filter((id) => getConnection(id) !== undefined && !errors.get(id)?.["isPermanent"]);

    // Ends the jobs that have nothing more to send, but not before their last messages have a result
    const finish = async () => {
        for (const sending of Array.from(running.values())) {
            const { id, letter, active, isStopping, isFinishing } = sending;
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

    const sleep = (time) => new Promise((resolve) => {
        const wake = () => {
            clearTimeout(timer);
            sleeping.delete(wake);
            resolve();
        };
        const timer = setTimeout(wake, time);
        sleeping.add(wake);
    });

    const sendNext = async (connection, sending) => {
        const connectionId = connection["id"];
        const error = await electron.connect(connection);
        const hadError = errors.delete(connectionId);
        if (error !== null) {
            errors.set(connectionId, { ...error, "time": performance.now() });
        }
        if (error !== null || hadError) {
            for (const { id, senders } of Array.from(running.values())) {
                if (senders.includes(connectionId)) {
                    tell(id);
                }
            }
        }
        // The job could be stopped since then, and another connection could take its last recipients
        if (error !== null || sending["isStopping"] || isHalted || !hasWaiting(sending)) {
            return;
        }

        const { id, recipients, letter, files, taken, pending } = sending;
        const rows = recipients["rows"].slice(taken, taken + (letter["isPersonal"] ? 1 : connection["batch"]));
        const content = letter["fill"](rows[0]);
        const part = [taken, taken + rows.length];
        sending["taken"] += rows.length;
        sending["active"]++;
        pending.add(part);
        lastTimes.set(connectionId, performance.now());
        // The other jobs of the connection are before this one now
        running.delete(id);
        running.set(id, sending);
        try {
            // It has to be known after a power failure that these could get the message
            await write([TABLE], (table) => saveProgress(table, sending));
            const answers = await electron.sendMessage(connection, {
                ...content,
                "priority": letter["priority"],
                "files": files,
                "isPersonal": letter["isPersonal"],
                "recipients": rows.map((row) => row[recipients["emailColumn"]])
            }) ?? rows.map(() => "result-lost");
            pending.delete(part);
            await write([TABLE, "results"], (table, resultTable) => Promise.all([
                saveProgress(table, sending),
                idb.RowSet(resultTable, createResults(id, recipients, rows, answers))
            ]));
        } catch (failure) {
            // These still have no result
            pending.add(part);
            throw failure;
        } finally {
            sending["active"]--;
        }
        tell(id);
    };

    const findNext = (connectionId) => running.values().find((sending) => (
        !sending["isStopping"] && hasWaiting(sending) && getSenders(sending).includes(connectionId)
    ));

    // Sends messages with a connection until there is nothing more for it
    const work = async (connectionId) => {
        working.add(connectionId);
        let sending = findNext(connectionId);
        while (sending !== undefined && !isHalted) {
            const connection = getConnection(connectionId);
            const nextTime = Math.max(
                (lastTimes.get(connectionId) ?? -Infinity) + HOUR / connection["speed"],
                (errors.get(connectionId)?.["time"] ?? -Infinity) + RETRY_TIME
            );
            const time = nextTime - performance.now();
            if (time > 0) {
                await sleep(time);
            } else {
                try {
                    await sendNext(connection, sending);
                } catch (error) {
                    // It would only be repeated with the next message
                    sending["error"] = error;
                    sending["isStopping"] = true;
                }
                await finish();
            }
            // Anything could change since then
            sending = findNext(connectionId);
        }
        working.delete(connectionId);
        electron.disconnect(connectionId);
    };

    const startWorking = () => {
        for (const wake of sleeping) {
            wake();
        }
        for (const connectionId of new Set(Array.from(running.values(), getSenders).flat())) {
            if (!working.has(connectionId)) {
                work(connectionId);
            }
        }
    };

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
            await whenWritten();
            const recipients = await settle(id);
            const { emailColumn, rows } = recipients;
            const isValid = (row) => isEmail(row[emailColumn]);
            const invalid = rows.filter((row) => !isValid(row));
            const letter = await prepareLetter(id, recipients);
            sending["files"] = await letter["loadFiles"]();
            sending["recipients"] = { ...recipients, "rows": rows.filter(isValid) };
            await write([TABLE, "recipients", "results"], (table, recipientTable, resultTable) => Promise.all([
                saveProgress(table, sending),
                idb.RowSet(recipientTable, [[id, sending["recipients"]]]),
                idb.RowSet(resultTable, createResults(id, recipients, invalid, invalid.map(() => "error-email")))
            ]));
            sending["letter"] = letter;
        } catch (error) {
            running.delete(id);
            throw error;
        }
        for (const connectionId of senders) {
            errors.delete(connectionId);
        }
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
            for (const id of await idb.RowKeys(getTable(TABLE))) {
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
            errors.clear();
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
        // Why the senders of a job could not sign in last time
        "getErrors": ({ senders }) => senders.filter((id) => errors.has(id) && getConnection(id) !== undefined).map((id) => ({
            "connection": getConnection(id),
            "error": errors.get(id)
        })),
        // How many recipients of a job get the message in an hour, the jobs share the connections that they both use
        "getSpeed": (job, isPersonal) => getSenders(job).map(getConnection).reduce((sum, { id, speed, batch }) => {
            const others = running.values().filter((sending) => sending["id"] !== job["id"] && sending["senders"].includes(id));
            return sum + speed * (isPersonal ? 1 : batch) / (others.toArray().length + 1);
        }, 0)
    };
};
