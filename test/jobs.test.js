"use strict";
require("fake-indexeddb/auto");
const assert = require("node:assert/strict");
const test = require("node:test");

test.before(async () => {
    const { openDatabase } = await import("../src/client/common/database.js");
    await openDatabase();
});

const getIds = ({ jobs }) => jobs.map(({ id }) => id);

test("jobs are loaded page by page, the newest ones first", async () => {
    const { PAGE_SIZE, deleteJobs, loadJobs, saveJob } = await import("../src/client/jobs/jobs.js");
    assert.deepEqual(await loadJobs(0), { "count": 0, "page": 0, "jobs": [] });

    const count = 2 * PAGE_SIZE + 3;
    for (let id = 1; id <= count; id++) {
        await saveJob({ "id": id, "name": `Job ${id}`, "senders": [] });
    }

    const newest = Array.from({ "length": count }, (_, index) => count - index);
    assert.deepEqual(getIds(await loadJobs(0)), newest.slice(0, PAGE_SIZE));
    assert.deepEqual(getIds(await loadJobs(1)), newest.slice(PAGE_SIZE, 2 * PAGE_SIZE));
    assert.deepEqual(getIds(await loadJobs(2)), [3, 2, 1]);

    // Nothing is left on the last page, so the one before it is loaded
    await deleteJobs([1, 2, 3]);
    const last = await loadJobs(2);
    assert.equal(last["count"], 2 * PAGE_SIZE);
    assert.equal(last["page"], 1);
    assert.deepEqual(getIds(last), newest.slice(PAGE_SIZE, 2 * PAGE_SIZE));
});

test("a new job is the first one and keeps its changes", async () => {
    const { createJob, loadJobs, saveJob } = await import("../src/client/jobs/jobs.js");
    const { "count": before } = await loadJobs(0);

    const job = await createJob("New job");
    await saveJob({ ...job, "name": "Christmas", "senders": ["1"] });

    const { count, "jobs": [first] } = await loadJobs(0);
    assert.equal(count, before + 1);
    assert.deepEqual(first, { "id": job["id"], "name": "Christmas", "senders": ["1"] });
});
