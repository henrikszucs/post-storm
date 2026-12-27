"use strict";
require("fake-indexeddb/auto");
const assert = require("node:assert/strict");
const test = require("node:test");

test("the message is stored for each job and deleted together with it", async () => {
    const { openDatabase } = await import("../src/client/database.js");
    const { createJob, deleteJobs } = await import("../src/client/jobs.js");
    const { EMPTY_LETTER, loadLetter, saveLetter } = await import("../src/client/letters.js");
    await openDatabase();
    const { id } = await createJob("Job");
    assert.deepEqual(await loadLetter(id), EMPTY_LETTER);

    const letter = { "subject": "Hello", "html": "<div>Dear <b>{Name}</b></div>", "priority": "high" };
    await saveLetter(id, letter);
    await saveLetter(1, { ...letter, "subject": "Other" });
    assert.deepEqual(await loadLetter(id), letter);

    const { priority, ...earlier } = letter;
    await saveLetter(id, earlier);
    assert.deepEqual(await loadLetter(id), { ...earlier, "priority": "normal" });

    await deleteJobs([id]);
    assert.deepEqual(await loadLetter(id), EMPTY_LETTER);
    assert.deepEqual(await loadLetter(1), { ...letter, "subject": "Other" });
});
