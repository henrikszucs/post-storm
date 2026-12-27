"use strict";
require("fake-indexeddb/auto");
const assert = require("node:assert/strict");
const test = require("node:test");

const read = async (text) => {
    const { readRecipients } = await import("../src/client/recipients.js");
    return readRecipients(Buffer.from(text));
};

test("only real email addresses are valid", async () => {
    const { isEmail } = await import("../src/client/recipients.js");

    for (const email of ["a@b.hu", "Kiss.Anna@Example.COM", "o'neil+hirlevel_1@mail.example.co.uk", "info@kávéház.hu", "a@xn--kvhz-7qae.hu", "a@1.museum", `${"a".repeat(64)}@b.hu`]) {
        assert.equal(isEmail(email), true, email);
    }
    for (const text of ["", "kiss", "kiss@", "@b.hu", "kiss@example", "kiss@@b.hu", "kiss@b..hu", "kiss@.hu", "kiss@b.h", "kiss@b.hu.", ".kiss@b.hu", "kiss.@b.hu", "ki..ss@b.hu", "ki ss@b.hu", "kiss@b,hu", "kiss@b.hu, nagy@b.hu", "Kiss <kiss@b.hu>", "mailto:kiss@b.hu", "kovács@b.hu", "kiss@-b.hu", "kiss@b-.hu", "kiss@1.2.3.4", `${"a".repeat(65)}@b.hu`, `a@${"b.".repeat(126)}hu`]) {
        assert.equal(isEmail(text), false, text);
    }
});

test("the separator, the header and the column of the addresses are recognized", async () => {
    const expected = { "header": ["Name", "Email"], "emailColumn": 1, "rows": [["Kiss, Anna", "anna@b.hu"], ["Nagy|Jani", "jani@b.hu"]] };
    assert.deepEqual(await read("Name;Email\nKiss, Anna;anna@b.hu\nNagy|Jani;jani@b.hu"), expected);
    assert.deepEqual(await read("Name,Email\r\n\"Kiss, Anna\",anna@b.hu\r\nNagy|Jani,jani@b.hu\r\n"), expected);
    assert.deepEqual(await read("Name\tEmail\nKiss, Anna\tanna@b.hu\nNagy|Jani\tjani@b.hu"), expected);
    assert.deepEqual(await read("sep=;\r\nName;Email\r\nKiss, Anna;anna@b.hu\r\nNagy|Jani;jani@b.hu"), expected);

    assert.deepEqual(await read("anna@b.hu\njani@b.hu"), { "header": null, "emailColumn": 0, "rows": [["anna@b.hu"], ["jani@b.hu"]] });
    // More of the addresses are in the second column
    assert.equal((await read("x@b.hu;a@b.hu\n;b@b.hu\n;c@b.hu"))["emailColumn"], 1);
});

test("rows are as wide as the widest one, empty columns are left out", async () => {
    assert.deepEqual(await read("Name;;Email;City;\nAnna;;anna@b.hu\nJani;;jani@b.hu;;"), {
        "header": ["Name", "Email", "City"],
        "emailColumn": 1,
        "rows": [["Anna", "anna@b.hu", ""], ["Jani", "jani@b.hu", ""]]
    });
});

test("a file without any email address is refused", async () => {
    for (const text of ["", "\n\n", "Name;Email", "Anna;anna@\nJani;", "PK\u0003\u0004\u0000\u0000binary"]) {
        assert.equal(await read(text), null, text);
    }
});

test("invalid and repeated addresses are found", async () => {
    const { findDuplicates, findInvalid } = await import("../src/client/recipients.js");
    const rows = [["1", "a@b.hu"], ["2", "A@B.hu"], ["3", ""], ["4", "bad"], ["5", ""], ["6", "c@b.hu"], ["7", "a@b.hu"], ["8", "bad"]];
    const getIds = (found) => found.map(([id]) => id).join("");

    assert.equal(getIds(findInvalid({ "emailColumn": 1, "rows": rows })), "3458");
    // An empty address is not a repeated one
    assert.equal(getIds(findDuplicates({ "emailColumn": 1, "rows": rows })), "278");
});

test("recipients are stored for each job and deleted together with it", async () => {
    const { openDatabase } = await import("../src/client/database.js");
    const { createJob, deleteJobs, loadJobs, saveJob } = await import("../src/client/jobs.js");
    const { EMPTY_RECIPIENTS, loadRecipients, saveRecipients } = await import("../src/client/recipients.js");
    await openDatabase();
    const { id } = await createJob("Job");
    await saveJob({ "id": 1, "name": "Other job", "senders": [] });
    assert.deepEqual(await loadRecipients(id), EMPTY_RECIPIENTS);

    const recipients = { "header": ["Email"], "emailColumn": 0, "rows": [["a@b.hu"]] };
    await saveRecipients(id, recipients);
    await saveRecipients(1, { ...recipients, "header": null });
    assert.deepEqual(await loadRecipients(id), recipients);

    await deleteJobs([id]);
    assert.equal((await loadJobs(0))["count"], 1);
    assert.deepEqual(await loadRecipients(id), EMPTY_RECIPIENTS);
    assert.deepEqual(await loadRecipients(1), { ...recipients, "header": null });
});
