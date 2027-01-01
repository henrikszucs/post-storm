"use strict";
require("fake-indexeddb/auto");
const assert = require("node:assert/strict");
const test = require("node:test");

test("the message is stored for each job and deleted together with it", async () => {
    const { openDatabase } = await import("../src/client/common/database.js");
    const { createJob, deleteJobs } = await import("../src/client/jobs/jobs.js");
    const { EMPTY_LETTER, loadLetter, saveLetter } = await import("../src/client/letter/letters.js");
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

test("the images of a message are stored and deleted together with it", async () => {
    const { "default": idb } = await import("../src/client/libs/easy-idb/idb.min.js");
    const { getTable, openDatabase } = await import("../src/client/common/database.js");
    const { registerImage } = await import("../src/client/letter/images.js");
    const { createJob, deleteJobs } = await import("../src/client/jobs/jobs.js");
    const { EMPTY_LETTER, loadLetter, saveLetter } = await import("../src/client/letter/letters.js");
    await openDatabase();
    const { id } = await createJob("Job");
    const loadStored = async (table) => (await idb.RowGet(getTable(table), [id]))[0];
    const image = { "id": "logo", "data": new Blob(["logo"], { "type": "image/png" }), "width": 100 };
    const letter = { ...EMPTY_LETTER, "html": `<div><img src="${registerImage(image)}"></div>` };

    await saveLetter(id, letter);
    assert.equal((await loadStored("letters"))["html"], `<div><img src="cid:logo"></div>`);
    const [stored] = await loadStored("images");
    assert.deepEqual([stored["id"], stored["width"], await stored["data"].text()], ["logo", 100, "logo"]);
    assert.deepEqual(await loadLetter(id), letter);

    await saveLetter(id, EMPTY_LETTER);
    assert.deepEqual(await loadStored("images"), []);
    // An undo brings it back
    await saveLetter(id, letter);
    assert.equal((await loadStored("images")).length, 1);

    await deleteJobs([id]);
    assert.equal(await loadStored("images"), undefined);
    assert.deepEqual(await loadLetter(id), EMPTY_LETTER);
});
