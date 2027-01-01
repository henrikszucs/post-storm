"use strict";
require("fake-indexeddb/auto");
const assert = require("node:assert/strict");
const test = require("node:test");

// So fast that the tests do not have to wait between the messages
const CONNECTION = { "host": "smtp.example.com", "port": 465, "user": "user", "password": "encrypted", "from": "", "speed": 36000000, "batch": 2 };

let lastJob = 0;

test.before(async () => {
    const { openDatabase } = await import("../src/client/common/database.js");
    await openDatabase();
});

// Takes the place of the main process, its answers can be changed by the tests
const createServer = () => {
    const server = {
        "messages": [],
        "isSending": false,
        "connect": () => null,
        "answer": ({ recipients }) => recipients.map(() => null)
    };
    globalThis.electron = {
        "connect": async (connection) => server["connect"](connection),
        "sendMessage": async ({ id }, message) => {
            server["messages"].push({ "connection": id, ...message });
            return server["answer"](message, id);
        },
        "disconnect": async () => {},
        "setSending": async (isSending) => {
            server["isSending"] = isSending;
        }
    };
    return server;
};

const createLetter = (isPersonal, loadFiles) => async () => ({
    "isPersonal": isPersonal,
    "priority": "normal",
    "loadFiles": loadFiles,
    "fill": ([email]) => ({ "subject": isPersonal ? `Hello ${email}` : "Hello" })
});

const setup = async ({ connections = [{ "id": "1", ...CONNECTION }], isPersonal = false, loadFiles = async () => [] } = {}) => {
    const { setupSending } = await import("../src/client/sending/sending.js");
    const settings = { "connections": connections };
    return { "settings": settings, "sending": setupSending(settings, createLetter(isPersonal, loadFiles)) };
};

const createJob = async (emails, senders = ["1"]) => {
    const { saveJob } = await import("../src/client/jobs/jobs.js");
    const { saveRecipients } = await import("../src/client/recipients/recipients.js");
    lastJob++;
    const job = { "id": lastJob, "name": "Job", "senders": senders };
    await saveJob(job);
    await saveRecipients(job["id"], { "header": ["Email"], "emailColumn": 0, "rows": emails.map((email) => [email]) });
    return job;
};

const until = async (isTrue) => {
    while (!isTrue()) {
        await new Promise((resolve) => setTimeout(resolve, 1));
    }
};

const untilEnd = (sending, { id }) => until(() => sending["getState"](id) === null);

// Where the recipients of a job are now, in the order of their times
const load = async ({ id }) => {
    const { getTable } = await import("../src/client/common/database.js");
    const { "default": idb } = await import("../src/client/libs/easy-idb/idb.min.js");
    const { loadRecipients } = await import("../src/client/recipients/recipients.js");
    const { getRange } = await import("../src/client/sending/results.js");
    const [sent, failed] = await Promise.all(["sent", "failed"].map((status) => idb.RowValues(getTable("results"), 0, Infinity, getRange(id, status))));
    return {
        "waiting": (await loadRecipients(id))["rows"].map(([email]) => email),
        "sent": sent.map(({ cells }) => cells[0]),
        "failed": failed.map(({ cells, reason }) => [cells[0], reason])
    };
};

const getRecipients = ({ messages }) => messages.map(({ recipients }) => recipients);

// What changes the recipients can only be stored after this time
const keepBusy = async (time) => {
    const { getTable } = await import("../src/client/common/database.js");
    const table = getTable("recipients");
    const end = performance.now() + time;
    const repeat = () => {
        if (performance.now() < end) {
            table.get(0).onsuccess = repeat;
        }
    };
    repeat();
};

test("a message without placeholders goes to as many recipients at once as the connection allows", async () => {
    const server = createServer();
    const { sending } = await setup();
    const job = await createJob(["a@b.hu", "c@b.hu", "d@b.hu", "e@b.hu", "f@b.hu"]);

    await sending["start"](job);
    assert.equal(server["isSending"], true);
    await untilEnd(sending, job);
    await until(() => !server["isSending"]);

    assert.deepEqual(getRecipients(server), [["a@b.hu", "c@b.hu"], ["d@b.hu", "e@b.hu"], ["f@b.hu"]]);
    assert.ok(server["messages"].every(({ isPersonal }) => !isPersonal));
    assert.deepEqual(await load(job), { "waiting": [], "sent": ["a@b.hu", "c@b.hu", "d@b.hu", "e@b.hu", "f@b.hu"], "failed": [] });
});

test("a message with placeholders is sent separately to everybody", async () => {
    const server = createServer();
    const { sending } = await setup({ "isPersonal": true });
    const job = await createJob(["a@b.hu", "c@b.hu", "a@b.hu"]);

    await sending["start"](job);
    await untilEnd(sending, job);

    assert.deepEqual(server["messages"].map(({ subject, isPersonal, recipients }) => [subject, isPersonal, recipients]), [
        ["Hello a@b.hu", true, ["a@b.hu"]],
        ["Hello c@b.hu", true, ["c@b.hu"]],
        ["Hello a@b.hu", true, ["a@b.hu"]]
    ]);
});

test("who is refused or has no valid address is failed with the reason", async () => {
    const server = createServer();
    server["answer"] = ({ recipients }) => recipients.map((email) => email.startsWith("unknown") ? "550 Unknown user" : null);
    const { sending } = await setup();
    const job = await createJob(["bad", "a@b.hu", "unknown@b.hu", "", "c@b.hu"]);

    await sending["start"](job);
    await untilEnd(sending, job);

    // The invalid ones do not take the place of others in a message
    assert.deepEqual(getRecipients(server), [["a@b.hu", "unknown@b.hu"], ["c@b.hu"]]);
    assert.deepEqual(await load(job), {
        "waiting": [],
        "sent": ["a@b.hu", "c@b.hu"],
        "failed": [["bad", "error-email"], ["", "error-email"], ["unknown@b.hu", "550 Unknown user"]]
    });

    const invalid = await createJob(["bad"]);
    await sending["start"](invalid);
    await untilEnd(sending, invalid);
    assert.equal(server["messages"].length, 2);
    assert.deepEqual((await load(invalid))["failed"], [["bad", "error-email"]]);
});

test("a paused job finishes its last message and continues later with the others", async () => {
    const server = createServer();
    const answer = Promise.withResolvers();
    server["answer"] = () => answer.promise;
    const { sending } = await setup();
    const job = await createJob(["a@b.hu", "c@b.hu", "d@b.hu"]);

    await sending["start"](job);
    await until(() => server["messages"].length === 1);
    assert.deepEqual(sending["getState"](job["id"]), { "waiting": 3, "isPersonal": false, "isStopping": false });
    const paused = sending["pause"](job["id"]);
    assert.equal(sending["getState"](job["id"])["isStopping"], true);
    answer.resolve([null, null]);
    await paused;
    assert.equal(sending["getState"](job["id"]), null);
    assert.deepEqual(await load(job), { "waiting": ["d@b.hu"], "sent": ["a@b.hu", "c@b.hu"], "failed": [] });

    server["answer"] = () => [null];
    await sending["start"](job);
    await untilEnd(sending, job);
    assert.deepEqual(getRecipients(server), [["a@b.hu", "c@b.hu"], ["d@b.hu"]]);
    assert.deepEqual((await load(job))["waiting"], []);
});

test("nothing is left of a job that is deleted while its last message is being sent", async () => {
    const { deleteJobs } = await import("../src/client/jobs/jobs.js");
    const server = createServer();
    const answer = Promise.withResolvers();
    server["answer"] = () => answer.promise;
    const { sending } = await setup();
    const job = await createJob(["a@b.hu", "c@b.hu", "d@b.hu"]);
    await sending["start"](job);
    await until(() => server["messages"].length === 1);

    const paused = sending["pause"](job["id"]);
    await keepBusy(100);
    answer.resolve([null, null]);
    await paused;
    await deleteJobs([job["id"]]);
    // A late change would come back in this time
    await new Promise((resolve) => setTimeout(resolve, 50));

    assert.deepEqual(await load(job), { "waiting": [], "sent": [], "failed": [] });
});

test("more connections send at the same time, and the jobs of a connection take turns", async () => {
    const server = createServer();
    const slow = Promise.withResolvers();
    server["answer"] = async ({ recipients }, connection) => {
        if (connection === "slow") {
            await slow.promise;
        }
        return recipients.map(() => null);
    };
    const connections = ["slow", "fast"].map((id) => ({ "id": id, ...CONNECTION }));
    const { sending } = await setup({ "connections": connections, "isPersonal": true });
    const first = await createJob(["1a@b.hu", "1b@b.hu", "1c@b.hu", "1d@b.hu"], ["slow", "fast"]);
    const second = await createJob(["2a@b.hu", "2b@b.hu"], ["fast"]);

    await Promise.all([sending["start"](first), sending["start"](second)]);
    await untilEnd(sending, second);
    await until(() => sending["getState"](first["id"])["waiting"] === 1);
    slow.resolve();
    await untilEnd(sending, first);

    const sentBy = (id) => server["messages"].filter(({ connection }) => connection === id).flatMap(({ recipients }) => recipients);
    assert.equal(sentBy("slow").length, 1);
    // One after the other from both of them while they both have recipients
    assert.deepEqual(new Set(sentBy("fast").slice(0, 2).map(([job]) => job)), new Set(["1", "2"]));
    assert.deepEqual((await load(first))["sent"].sort(), ["1a@b.hu", "1b@b.hu", "1c@b.hu", "1d@b.hu"]);
    assert.deepEqual((await load(second))["sent"], ["2a@b.hu", "2b@b.hu"]);
});

test("a job waits for its turn until everything of it is ready", async () => {
    const server = createServer();
    let files = [];
    // One message in every 100 ms
    const connections = [{ "id": "1", ...CONNECTION, "speed": 36000, "batch": 1 }];
    const { sending } = await setup({ "connections": connections, "loadFiles": async () => files });
    const first = await createJob(["1a@b.hu", "1b@b.hu", "1c@b.hu"]);
    const second = await createJob(["2a@b.hu", "2b@b.hu"]);
    await sending["start"](first);

    const loading = Promise.withResolvers();
    files = loading.promise;
    const started = sending["start"](second);
    // After this message it is the turn of the second job
    await until(() => sending["getState"](first["id"])["waiting"] === 1);
    // Its start is stored later than the time of the next message
    await keepBusy(200);
    loading.resolve([]);
    await started;
    await Promise.all([untilEnd(sending, first), untilEnd(sending, second)]);

    assert.deepEqual(await load(second), { "waiting": [], "sent": ["2a@b.hu", "2b@b.hu"], "failed": [] });
    assert.deepEqual((await load(first))["sent"], ["1a@b.hu", "1b@b.hu", "1c@b.hu"]);
});

test("a message is not sent sooner than the speed of the connection allows", async () => {
    const server = createServer();
    const times = [];
    server["answer"] = ({ recipients }) => {
        times.push(performance.now());
        return recipients.map(() => null);
    };
    const { sending } = await setup({ "connections": [{ "id": "1", ...CONNECTION, "speed": 36000, "batch": 1 }] });
    const job = await createJob(["a@b.hu", "c@b.hu", "d@b.hu"]);

    await sending["start"](job);
    await untilEnd(sending, job);

    assert.equal(times.length, 3);
    // One in every 100 ms, the clock of the timers can be a bit different
    assert.ok(times[2] - times[0] > 190, `${times[2] - times[0]} ms`);
});

test("nobody is failed when it is not possible to sign in", async () => {
    const server = createServer();
    server["connect"] = () => ({ "code": "ETIMEDOUT", "message": "Timeout", "isPermanent": false });
    const { sending } = await setup();
    const job = await createJob(["a@b.hu"]);
    await sending["start"](job);
    await until(() => sending["getErrors"](job).length === 1);
    // It tries again later, or right after the settings are changed
    assert.equal(sending["getState"](job["id"])["waiting"], 1);

    server["connect"] = () => ({ "code": "EAUTH", "message": "Invalid login", "isPermanent": true });
    await sending["update"]();
    await untilEnd(sending, job);
    // The job has no other sender, so it stops until the user starts it again
    assert.deepEqual(sending["getErrors"](job).map(({ connection, error }) => [connection["id"], error["code"]]), [["1", "EAUTH"]]);
    assert.deepEqual(await load(job), { "waiting": ["a@b.hu"], "sent": [], "failed": [] });

    server["connect"] = () => null;
    await sending["start"](job);
    await untilEnd(sending, job);
    assert.deepEqual(sending["getErrors"](job), []);
    assert.deepEqual((await load(job))["sent"], ["a@b.hu"]);
});

test("the other senders continue without the one that has a wrong password", async () => {
    const server = createServer();
    server["connect"] = ({ id }) => id === "bad" ? { "code": "EAUTH", "message": "Invalid login", "isPermanent": true } : null;
    const { sending } = await setup({ "connections": ["bad", "good"].map((id) => ({ "id": id, ...CONNECTION })) });
    const job = await createJob(["a@b.hu", "c@b.hu", "d@b.hu"], ["bad", "good", "deleted"]);

    await sending["start"](job);
    await untilEnd(sending, job);

    assert.ok(server["messages"].every(({ connection }) => connection === "good"));
    assert.equal((await load(job))["sent"].length, 3);
});

test("a job stops when its last sender is deleted", async () => {
    createServer()["connect"] = () => ({ "code": "EDNS", "message": "Not found", "isPermanent": false });
    const { settings, sending } = await setup();
    const job = await createJob(["a@b.hu"]);
    await sending["start"](job);
    await until(() => sending["getErrors"](job).length === 1);

    settings["connections"] = [];
    await sending["update"]();

    assert.equal(sending["getState"](job["id"]), null);
    assert.deepEqual((await load(job))["waiting"], ["a@b.hu"]);
});

test("a job continues after the program is closed", async () => {
    const server = createServer();
    const answer = Promise.withResolvers();
    server["answer"] = () => answer.promise;
    const { sending } = await setup();
    const job = await createJob(["a@b.hu", "c@b.hu", "d@b.hu"]);
    await sending["start"](job);
    await until(() => server["messages"].length === 1);

    const halted = sending["halt"]();
    answer.resolve([null, null]);
    await halted;
    assert.equal(server["isSending"], false);
    assert.equal(server["messages"].length, 1);

    server["answer"] = ({ recipients }) => recipients.map(() => null);
    const { "sending": next } = await setup();
    await next["resume"]();
    await untilEnd(next, job);
    assert.deepEqual(getRecipients(server), [["a@b.hu", "c@b.hu"], ["d@b.hu"]]);
    assert.deepEqual(await load(job), { "waiting": [], "sent": ["a@b.hu", "c@b.hu", "d@b.hu"], "failed": [] });

    // It is finished, so the next start has nothing to do
    const { "sending": last } = await setup();
    await last["resume"]();
    assert.equal(last["getState"](job["id"]), null);
});

test("a paused job does not continue when the program is closed before its last message is finished", async () => {
    const server = createServer();
    const answer = Promise.withResolvers();
    server["answer"] = () => answer.promise;
    const { sending } = await setup();
    const job = await createJob(["a@b.hu", "c@b.hu", "d@b.hu"]);
    await sending["start"](job);
    await until(() => server["messages"].length === 1);

    sending["pause"](job["id"]);
    const halted = sending["halt"]();
    answer.resolve([null, null]);
    await halted;

    const { "sending": next } = await setup();
    await next["resume"]();
    assert.equal(next["getState"](job["id"]), null);
    assert.equal(server["messages"].length, 1);
    assert.deepEqual(await load(job), { "waiting": ["d@b.hu"], "sent": ["a@b.hu", "c@b.hu"], "failed": [] });
});

test("nobody gets the message twice after a power failure", async () => {
    const server = createServer();
    server["answer"] = () => new Promise(() => {});
    const { sending } = await setup();
    const job = await createJob(["a@b.hu", "c@b.hu", "d@b.hu"]);
    await sending["start"](job);
    await until(() => server["messages"].length === 1);

    // The first program never gets an answer
    server["answer"] = ({ recipients }) => recipients.map(() => null);
    const { "sending": next } = await setup();
    await next["resume"]();
    await untilEnd(next, job);

    assert.deepEqual(getRecipients(server), [["a@b.hu", "c@b.hu"], ["d@b.hu"]]);
    assert.deepEqual(await load(job), { "waiting": [], "sent": ["d@b.hu"], "failed": [["a@b.hu", "result-lost"], ["c@b.hu", "result-lost"]] });
});

test("it is told when the connection was lost before the answer", async () => {
    const server = createServer();
    server["answer"] = () => null;
    const { sending } = await setup();
    const job = await createJob(["a@b.hu"]);

    await sending["start"](job);
    await untilEnd(sending, job);

    assert.deepEqual((await load(job))["failed"], [["a@b.hu", "result-lost"]]);
});

test("a job stops when something cannot be stored, and nobody gets the message twice after that", async (t) => {
    const server = createServer();
    const { sending } = await setup();
    const job = await createJob(["a@b.hu", "c@b.hu", "d@b.hu"]);
    const errors = [];
    sending["listen"]((id, error) => errors.push(error));
    const put = IDBObjectStore.prototype.put;
    server["answer"] = () => {
        // The disk is full from now on
        t.mock.method(IDBObjectStore.prototype, "put", function(...args) {
            const request = put.apply(this, args);
            this.transaction.abort();
            return request;
        });
        return [null, null];
    };

    await sending["start"](job);
    await untilEnd(sending, job);
    await until(() => errors.some(Boolean));
    assert.equal(server["messages"].length, 1);
    t.mock.restoreAll();

    server["answer"] = ({ recipients }) => recipients.map(() => null);
    await sending["start"](job);
    await untilEnd(sending, job);
    assert.deepEqual(getRecipients(server), [["a@b.hu", "c@b.hu"], ["d@b.hu"]]);
    assert.deepEqual(await load(job), { "waiting": [], "sent": ["d@b.hu"], "failed": [["a@b.hu", "result-lost"], ["c@b.hu", "result-lost"]] });
});

test("the speed of a job depends on its senders and on the other jobs that use them", async () => {
    const server = createServer();
    server["answer"] = () => new Promise(() => {});
    const { sending } = await setup({ "connections": [{ "id": "1", ...CONNECTION, "speed": 100, "batch": 10 }, { "id": "2", ...CONNECTION, "speed": 60, "batch": 5 }] });
    const job = await createJob(["a@b.hu"], ["1", "2"]);
    assert.equal(sending["getSpeed"](job, true), 160);
    assert.equal(sending["getSpeed"](job, false), 1300);

    await sending["start"](await createJob(["c@b.hu"], ["1"]));

    assert.equal(sending["getSpeed"](job, true), 110);
    assert.equal(sending["getSpeed"]({ ...job, "senders": [] }, true), 0);
});
