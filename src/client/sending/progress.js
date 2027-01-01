import { getTable, whenWritten, write } from "../common/database.js";
import idb from "../libs/easy-idb/idb.min.js";
import { isEmail, loadRecipients } from "../recipients/recipients.js";
import { createResults } from "./results.js";

// A job has a row here while it is being sent. It tells how many recipients were already taken from the list,
// and which parts of these have no result yet, because their messages are just being sent.
const TABLE = "sendings";

const saveProgress = (table, { id, taken, pending }) => idb.RowSet(table, [[id, { "taken": taken, "pending": Array.from(pending) }]]);

// The ids of the jobs that were being sent when the program was closed
export const loadUnfinished = () => idb.RowKeys(getTable(TABLE));

// Ends the sending of a job where it was stored last, and returns the recipients who still wait for the message.
// The ones without a result are failed after an error or a power failure, so nobody gets the message twice.
export const settle = async (id) => {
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

// Loads everything that a job needs to be sent and stores that it started, returns its message.
// The recipients without a valid address are failed now.
export const prepareSending = async (sending, prepareLetter) => {
    const { id } = sending;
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
    return letter;
};

// Takes the next recipients of a job from the list, and writes the message that a connection sends to them
export const takeMessage = (sending, connection) => {
    const { recipients, letter, taken, pending } = sending;
    const rows = recipients["rows"].slice(taken, taken + (letter["isPersonal"] ? 1 : connection["batch"]));
    const content = letter["fill"](rows[0]);
    const part = [taken, taken + rows.length];
    sending["taken"] += rows.length;
    pending.add(part);
    return { "rows": rows, "content": content, "part": part };
};

// Sends a message that was taken, and stores who got it
export const sendMessage = async (sending, connection, { rows, content, part }) => {
    const { id, recipients, letter, files, pending } = sending;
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
    }
};
