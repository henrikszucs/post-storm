import { getTable, loadPage, write } from "../common/database.js";
import idb from "../libs/easy-idb/idb.min.js";
import { addRecipients, loadRecipients } from "../recipients/recipients.js";

const TABLE = "results";

export const PAGE_SIZE = 10;

// The results are in the order of their times, so each of them has a different one
let lastTime = 0;

// What has a key that starts with these: every result of a job, or only the ones that are "sent" or "failed"
export const getRange = (...start) => IDBKeyRange.bound(start, [...start, []]);

// Makes the results of some recipients, one without a reason got the message.
// The recipients of a job can be replaced later, so the names of the columns are also kept.
export const createResults = (jobId, { header, emailColumn }, rows, reasons) => rows.map((cells, index) => {
    lastTime = Math.max(lastTime + 1, Date.now());
    return [
        [jobId, reasons[index] === null ? "sent" : "failed", lastTime],
        { "header": header, "emailColumn": emailColumn, "cells": cells, "reason": reasons[index] }
    ];
});

// Loads one page of the results, the newest ones are on the first page
export const loadResults = async (jobId, status, page) => {
    const { values, ...loaded } = await loadPage(TABLE, page, PAGE_SIZE, getRange(jobId, status));
    return { ...loaded, "results": values };
};

export const clearResults = (jobId, status) => write([TABLE], (table) => idb.RowDel(table, [getRange(jobId, status)]));

// Moves the recipients of a list back to the ones who wait for the message
export const retryResults = async (jobId, status) => {
    const range = getRange(jobId, status);
    const [results, waiting] = await Promise.all([
        idb.RowValues(getTable(TABLE), 0, Infinity, range),
        loadRecipients(jobId)
    ]);
    // They can be from more files with other columns
    const files = Map.groupBy(results, ({ header, emailColumn }) => JSON.stringify([header, emailColumn]));
    const recipients = Array.from(files.values(), (file) => ({
        "header": file[0]["header"],
        "emailColumn": file[0]["emailColumn"],
        "rows": file.map(({ cells }) => cells)
    })).reduce(addRecipients, waiting);
    await write([TABLE, "recipients"], (resultTable, recipientTable) => Promise.all([
        idb.RowDel(resultTable, [range]),
        idb.RowSet(recipientTable, [[jobId, recipients]])
    ]));
};
