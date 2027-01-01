"use strict";
require("fake-indexeddb/auto");
const assert = require("node:assert/strict");
const test = require("node:test");

const CONNECTION = { "host": "smtp.example.com", "port": 465, "user": "user", "password": "encrypted", "from": "", "speed": 300, "batch": 20 };

test.before(async () => {
    const { openDatabase } = await import("../src/client/common/database.js");
    await openDatabase();
});

test("settings have defaults until they are saved, then keep their values", async () => {
    const { DEFAULT_SETTINGS, loadSettings, saveSetting } = await import("../src/client/settings/settings.js");
    assert.deepEqual(await loadSettings(), DEFAULT_SETTINGS);

    const connections = [{ "id": "1", ...CONNECTION }, { "id": "2", ...CONNECTION }];
    await saveSetting("mode", "dark");
    await saveSetting("connections", connections);

    assert.deepEqual(await loadSettings(), { ...DEFAULT_SETTINGS, "mode": "dark", "connections": connections });
});

test("the only connection of the first versions becomes the first one in the list", async () => {
    const { loadSettings, saveSetting } = await import("../src/client/settings/settings.js");
    await loadSettings();
    await saveSetting("connection", CONNECTION);

    const { connection, connections } = await loadSettings();
    const [{ id, ...moved }, ...others] = connections;
    assert.equal(connection, undefined);
    assert.match(id, /./);
    assert.deepEqual(moved, CONNECTION);
    assert.deepEqual(others, []);
    // It was really moved, so the next start finds the same list
    assert.deepEqual((await loadSettings())["connections"], connections);
});

test("a connection of an earlier version gets the default speed and batch", async () => {
    const { DEFAULT_BATCH, DEFAULT_SPEED, loadSettings, saveSetting } = await import("../src/client/settings/settings.js");
    const { speed, batch, ...earlier } = CONNECTION;
    await saveSetting("connections", [{ "id": "1", ...earlier }, { "id": "2", ...CONNECTION }]);

    const { connections } = await loadSettings();
    assert.deepEqual(connections.map((connection) => [connection["speed"], connection["batch"]]), [[DEFAULT_SPEED, DEFAULT_BATCH], [speed, batch]]);
});

test("a sender needs a valid address, which can also be the one of the user", async () => {
    const { hasSenderAddress } = await import("../src/client/settings/settings.js");
    const find = (senders, user) => senders.filter((from) => hasSenderAddress({ "from": from, "user": user }));
    const names = ["", "Shop", "Shop, Inc."];
    const addresses = ["info@example.com", "<info@example.com>", "Shop <info@example.com>", "\"Shop\" <info@ékszer.hu>"];
    const wrong = [
        "Shop <info@example.com", "Shop info@example.com>", "Shop info@example.com", "info@example.com (Shop)", "Shop @ Home",
        "Shop <info@example>", "Shop <>", "info@example.com, shop@example.com", "Shop <info@example.com> <shop@example.com>"
    ];
    const all = [...names, ...addresses, ...wrong];
    assert.deepEqual(find(all, "user@example.com"), [...names, ...addresses]);
    assert.deepEqual(find(all, "apikey"), addresses);
});

test("a failed write is reported", async (t) => {
    const { loadSettings, saveSetting } = await import("../src/client/settings/settings.js");
    await loadSettings();
    const put = IDBObjectStore.prototype.put;
    t.mock.method(IDBObjectStore.prototype, "put", function(...args) {
        const request = put.apply(this, args);
        this.transaction.abort();
        return request;
    });

    await assert.rejects(saveSetting("mode", "light"));
});
