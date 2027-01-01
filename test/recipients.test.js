"use strict";
require("fake-indexeddb/auto");
const assert = require("node:assert/strict");
const test = require("node:test");

const read = async (text, hasHeader) => {
    const { readRecipients } = await import("../src/client/recipients/recipients.js");
    return readRecipients(text, hasHeader);
};

test("only real email addresses are valid", async () => {
    const { isEmail } = await import("../src/client/recipients/recipients.js");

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

test("the user can tell whether a CSV has a header", async () => {
    assert.deepEqual(await read("1;a@b.hu\n2;c@b.hu", true), { "header": ["1", "a@b.hu"], "emailColumn": 1, "rows": [["2", "c@b.hu"]] });
    assert.deepEqual(await read("Name;Email\nAnna;a@b.hu", false), { "header": null, "emailColumn": 1, "rows": [["Name", "Email"], ["Anna", "a@b.hu"]] });
    // The addresses of the header are not recipients
    assert.equal((await read("x@b.hu;y@b.hu;z\n;;a@b.hu", true))["emailColumn"], 2);
    assert.equal(await read("a@b.hu", true), null);
});

test("a text that starts with an email address has no header", async () => {
    const { startsWithHeader } = await import("../src/client/recipients/recipients.js");

    for (const text of ["", "Name;Email\nAnna;a@b.hu", "\n\nEmail\na@b.hu", "sep=;\nName;Email", "Name\tE-mail\na\ta@b.hu", "Name;a@", "@"]) {
        assert.equal(startsWithHeader(text), true, text);
    }
    for (const text of ["a@b.hu", "\r\n \n a@b.hu", "Anna;a@b.hu\nName;Email", "\ta@b.hu", "sep=,\r\na@b.hu,Anna", "Anna <a@b.hu>, Jani <j@b.hu>", "\"Kiss, Anna\",\"a@b.hu\""]) {
        assert.equal(startsWithHeader(text), false, text);
    }
});

test("only the email addresses of a text are read when it has no header", async () => {
    const { readEmails } = await import("../src/client/recipients/recipients.js");
    const getEmails = (text) => {
        const { header, emailColumn, rows } = readEmails(text, "Email");
        assert.deepEqual([header, emailColumn], [["Email"], 0]);
        return rows.map(([email]) => email);
    };

    const expected = ["a@b.hu", "c@b.hu", "d@b.hu"];
    for (const text of ["a@b.hu\nc@b.hu\nd@b.hu", "\r\na@b.hu \r\n\r\n c@b.hu\r\nd@b.hu\r\n", "a@b.hu, c@b.hu; d@b.hu", "a@b.hu c@b.hu\td@b.hu|", "Anna;a@b.hu;Pécs\n;;;\nCili;c@b.hu\nDani;d@b.hu;", "\"Kiss, Anna\" <a@b.hu>, Cili (c@b.hu), <mailto:d@b.hu>", "sep=;\na@b.hu;c@b.hu\nd@b.hu", "\u202Aa@b.hu\u202C\nc@b.hu\u200B\n\uFEFFd@b.hu"]) {
        assert.deepEqual(getEmails(text), expected, text);
    }
    // What is wrong stays in the list, so it can be corrected
    assert.deepEqual(getEmails("a@b.hu\nKiss Anna; Pécs \njani@\nc@@b.hu;d@b.hu"), ["a@b.hu", "Kiss Anna; Pécs", "jani@", "c@@b.hu", "d@b.hu"]);

    for (const text of ["", " \n;;\n", "Name;Email", "Anna;anna@\nJani"]) {
        assert.equal(readEmails(text, "Email"), null, text);
    }
});

test("a text without any email address is refused", async () => {
    for (const text of ["", "\n\n", "Name;Email", "Anna;anna@\nJani;", "PK\u0003\u0004\u0000\u0000binary"]) {
        assert.equal(await read(text), null, text);
    }
});

test("another list can be added to the current one", async () => {
    const { addRecipients } = await import("../src/client/recipients/recipients.js");
    const list = (header, emailColumn, ...rows) => ({ "header": header, "emailColumn": emailColumn, "rows": rows });
    const named = list(["Name", "Email", "City"], 1, ["Anna", "a@b.hu", "Pécs"]);
    const unnamed = list(null, 1, ["Anna", "a@b.hu"]);
    const [anna] = named["rows"];

    // The columns are found by their names, in any order
    assert.deepEqual(addRecipients(named, list(["CITY", "email", "Name"], 1, ["Győr", "c@b.hu", "Cili"])), list(["Name", "Email", "City"], 1, anna, ["Cili", "c@b.hu", "Győr"]));
    // The addresses belong together with another name too, a column that is only in one of the lists is empty in the other
    assert.deepEqual(addRecipients(named, list(["E-mail", "Phone", "Name"], 0, ["c@b.hu", "1", "Cili"])), list(["Name", "Email", "City", "Phone"], 1, [...anna, ""], ["Cili", "c@b.hu", "", "1"]));
    assert.deepEqual(addRecipients(named, list(["Email"], 0, ["c@b.hu"], ["d@b.hu"])), list(["Name", "Email", "City"], 1, anna, ["", "c@b.hu", ""], ["", "d@b.hu", ""]));
    // The user chose the address for the current list, the same column is used from the other one
    assert.deepEqual(addRecipients(list(["Email", "Other"], 1, ["a@b.hu", "x@b.hu"]), list(["Email", "Other"], 0, ["c@b.hu", "y@b.hu"])), list(["Email", "Other"], 1, ["a@b.hu", "x@b.hu"], ["c@b.hu", "y@b.hu"]));
    // Nothing is lost when a name is there more than once
    assert.deepEqual(addRecipients(list(["Tel", "Email", "Tel"], 1, ["1", "a@b.hu", "2"]), list(["Tel", "Tel", "Tel", "Email"], 3, ["3", "4", "5", "c@b.hu"])), list(["Tel", "Email", "Tel", "Tel"], 1, ["1", "a@b.hu", "2", ""], ["3", "c@b.hu", "4", "5"]));
    assert.deepEqual(addRecipients(list(["", "Email"], 1, ["1", "a@b.hu"]), list(["", "Email"], 1, ["2", "c@b.hu"])), list(["", "Email"], 1, ["1", "a@b.hu"], ["2", "c@b.hu"]));

    // Without names the order is the same when the addresses are at the same place
    assert.deepEqual(addRecipients(unnamed, list(null, 1, ["Cili", "c@b.hu", "x"])), list(null, 1, ["Anna", "a@b.hu", ""], ["Cili", "c@b.hu", "x"]));
    assert.deepEqual(addRecipients(named, list(null, 1, ["Cili", "c@b.hu"])), list(["Name", "Email", "City"], 1, anna, ["Cili", "c@b.hu", ""]));
    assert.deepEqual(addRecipients(unnamed, list(["Name", "Email", "City"], 1, ["Cili", "c@b.hu", "Győr"])), list(["Name", "Email", "City"], 1, ["Anna", "a@b.hu", ""], ["Cili", "c@b.hu", "Győr"]));
    // Otherwise it is not known what the columns are, so they are not mixed
    assert.deepEqual(addRecipients(named, list(null, 0, ["c@b.hu", "Cili"])), list(["Name", "Email", "City", ""], 1, [...anna, ""], ["", "c@b.hu", "", "Cili"]));
    assert.deepEqual(addRecipients(unnamed, list(["Email", "Name"], 0, ["c@b.hu", "Cili"])), list(["", "Email", "Name"], 1, ["Anna", "a@b.hu", ""], ["", "c@b.hu", "Cili"]));

    // An empty list has no columns to keep, for example when everybody already got the message
    assert.deepEqual(addRecipients(list(null, 0), named), named);
    assert.deepEqual(addRecipients(list(["Email"], 0), unnamed), unnamed);

    // The lists themselves do not change
    assert.deepEqual([named["header"], named["rows"], unnamed["rows"]], [["Name", "Email", "City"], [["Anna", "a@b.hu", "Pécs"]], [["Anna", "a@b.hu"]]]);
});

test("invalid and repeated addresses are found", async () => {
    const { findDuplicates, findInvalid } = await import("../src/client/recipients/recipients.js");
    const rows = [["1", "a@b.hu"], ["2", "A@B.hu"], ["3", ""], ["4", "bad"], ["5", ""], ["6", "c@b.hu"], ["7", "a@b.hu"], ["8", "bad"]];
    const getIds = (found) => found.map(([id]) => id).join("");

    assert.equal(getIds(findInvalid({ "emailColumn": 1, "rows": rows })), "3458");
    // An empty address is not a repeated one
    assert.equal(getIds(findDuplicates({ "emailColumn": 1, "rows": rows })), "278");
});

test("recipients are stored for each job and deleted together with it", async () => {
    const { openDatabase } = await import("../src/client/common/database.js");
    const { createJob, deleteJobs, loadJobs, saveJob } = await import("../src/client/jobs/jobs.js");
    const { EMPTY_RECIPIENTS, loadRecipients, saveRecipients } = await import("../src/client/recipients/recipients.js");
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
