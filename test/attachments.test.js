"use strict";
require("fake-indexeddb/auto");
const assert = require("node:assert/strict");
const test = require("node:test");

const create = (name, content = name) => ({ "name": name, "data": new Blob([content]) });

test("an attachment replaces the one with the same name", async () => {
    const { getSize, mergeAttachments } = await import("../src/client/letter/attachments.js");
    const attachments = [create("a.pdf"), create("Prices.PDF", "old"), create("b.pdf")];
    const added = [create("prices.pdf", "newer"), create("c.pdf")];

    const merged = mergeAttachments(attachments, added);

    assert.deepEqual(merged, [attachments[0], added[0], attachments[2], added[1]]);
    assert.equal(getSize(merged), 20);
    assert.equal(getSize([]), 0);
});

test("the extension is cut from the name of a file", async () => {
    const { splitName } = await import("../src/client/letter/attachments.js");

    assert.deepEqual(splitName("Prices 2026.12.pdf"), ["Prices 2026.12", ".pdf"]);
    assert.deepEqual(splitName("archive.tar.gz"), ["archive.tar", ".gz"]);
    assert.deepEqual(splitName("README"), ["README", ""]);
    assert.deepEqual(splitName(".profile"), [".profile", ""]);
});

test("a name that Windows does not allow is refused", async () => {
    const { isFileName } = await import("../src/client/letter/attachments.js");

    for (const name of ["Árlista (új) – 2026.pdf", "a&b #1 {Name}.txt"]) {
        assert.equal(isFileName(name), true, name);
    }
    for (const name of ["a/b", "a\\b", "a:b", "a*", "a?", "\"a\"", "<a>", "a|b", "a\nb"]) {
        assert.equal(isFileName(name), false, name);
    }
});

test("attachments are stored for each job and deleted together with it", async () => {
    const { loadAttachments, saveAttachments } = await import("../src/client/letter/attachments.js");
    const { openDatabase } = await import("../src/client/common/database.js");
    const { createJob, deleteJobs } = await import("../src/client/jobs/jobs.js");
    await openDatabase();
    const { id } = await createJob("Job");
    assert.deepEqual(await loadAttachments(id), []);

    await saveAttachments(id, [create("a.txt", "árvíz")]);
    await saveAttachments(1, [create("b.txt")]);
    const [{ name, data }] = await loadAttachments(id);
    assert.equal(name, "a.txt");
    assert.equal(await data.text(), "árvíz");

    await deleteJobs([id]);
    assert.deepEqual(await loadAttachments(id), []);
    assert.equal((await loadAttachments(1)).length, 1);
});
