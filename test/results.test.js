"use strict";
require("fake-indexeddb/auto");
const assert = require("node:assert/strict");
const test = require("node:test");

const RECIPIENTS = { "header": ["Name", "Email"], "emailColumn": 1, "rows": [] };

test.before(async () => {
    const { openDatabase } = await import("../src/client/common/database.js");
    await openDatabase();
});

const save = async (jobId, recipients, rows, reasons) => {
    const { "default": idb } = await import("../src/client/libs/easy-idb/idb.min.js");
    const { write } = await import("../src/client/common/database.js");
    const { createResults } = await import("../src/client/sending/results.js");
    await write(["results"], (table) => idb.RowSet(table, createResults(jobId, recipients, rows, reasons)));
};

const getNames = ({ results }) => results.map(({ cells }) => cells[0]);

test("the successful and the failed recipients of a job have their own lists, the newest ones first", async () => {
    const { PAGE_SIZE, clearResults, loadResults } = await import("../src/client/sending/results.js");
    const rows = Array.from({ "length": PAGE_SIZE + 2 }, (_, index) => [`N${index}`, `n${index}@b.hu`]);
    await save(1, RECIPIENTS, rows, rows.map(() => null));
    await save(1, RECIPIENTS, [["Bad", "bad"], ["Good", "good@b.hu"]], ["error-email", null]);
    await save(2, RECIPIENTS, [["Other", "other@b.hu"]], [null]);

    const newest = await loadResults(1, "sent", 0);
    assert.deepEqual([newest["count"], newest["page"], newest["results"].length], [PAGE_SIZE + 3, 0, PAGE_SIZE]);
    assert.deepEqual(getNames(newest).slice(0, 2), ["Good", `N${PAGE_SIZE + 1}`]);
    assert.deepEqual(getNames(await loadResults(1, "sent", 1)), ["N2", "N1", "N0"]);
    const { count, results } = await loadResults(1, "failed", 0);
    assert.equal(count, 1);
    assert.deepEqual(results, [{ "header": ["Name", "Email"], "emailColumn": 1, "cells": ["Bad", "bad"], "reason": "error-email" }]);

    await clearResults(1, "sent");
    assert.equal((await loadResults(1, "sent", 0))["count"], 0);
    assert.equal((await loadResults(1, "failed", 0))["count"], 1);
    assert.equal((await loadResults(2, "sent", 0))["count"], 1);
});

test("the recipients of a list can wait for the message again", async () => {
    const { loadRecipients, saveRecipients } = await import("../src/client/recipients/recipients.js");
    const { loadResults, retryResults } = await import("../src/client/sending/results.js");
    await save(3, RECIPIENTS, [["Anna", "anna@b.hu"], ["Bea", "bea@b.hu"]], ["550 Unknown user", "result-lost"]);
    await save(3, RECIPIENTS, [["Cili", "cili@b.hu"]], [null]);

    // Everybody got the message or failed, so the list was empty
    await saveRecipients(3, RECIPIENTS);
    await retryResults(3, "failed");
    assert.deepEqual(await loadRecipients(3), { ...RECIPIENTS, "rows": [["Anna", "anna@b.hu"], ["Bea", "bea@b.hu"]] });
    assert.equal((await loadResults(3, "failed", 0))["count"], 0);
    assert.equal((await loadResults(3, "sent", 0))["count"], 1);

    // The user could load another file since then, the columns are found by their names
    await save(3, { "header": null, "emailColumn": 0 }, [["dora@b.hu"]], [null]);
    await saveRecipients(3, { "header": ["Email", "City", "Name"], "emailColumn": 0, "rows": [["elza@b.hu", "Győr", "Elza"]] });
    await retryResults(3, "sent");
    assert.deepEqual(await loadRecipients(3), {
        "header": ["Email", "City", "Name"],
        "emailColumn": 0,
        "rows": [["elza@b.hu", "Győr", "Elza"], ["cili@b.hu", "", "Cili"], ["dora@b.hu", "", ""]]
    });
});

test("the results are deleted together with their job", async () => {
    const { deleteJobs, saveJob } = await import("../src/client/jobs/jobs.js");
    const { loadResults } = await import("../src/client/sending/results.js");
    for (const id of [10, 11]) {
        await saveJob({ "id": id, "name": "Job", "senders": [] });
        await save(id, RECIPIENTS, [["Anna", "anna@b.hu"], ["Bea", "bea"]], [null, "error-email"]);
    }

    await deleteJobs([10]);

    assert.deepEqual([(await loadResults(10, "sent", 0))["count"], (await loadResults(10, "failed", 0))["count"]], [0, 0]);
    assert.deepEqual([(await loadResults(11, "sent", 0))["count"], (await loadResults(11, "failed", 0))["count"]], [1, 1]);
});
