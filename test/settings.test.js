"use strict";
require("fake-indexeddb/auto");
const assert = require("node:assert/strict");
const test = require("node:test");

test("settings have defaults until they are saved, then keep their values", async () => {
    const { DEFAULT_SETTINGS, loadSettings, saveSetting } = await import("../src/client/settings.js");
    assert.deepEqual(await loadSettings(), DEFAULT_SETTINGS);

    const connection = { ...DEFAULT_SETTINGS["connection"], "host": "smtp.example.com" };
    await saveSetting("mode", "dark");
    await saveSetting("connection", connection);

    assert.deepEqual(await loadSettings(), { ...DEFAULT_SETTINGS, "mode": "dark", "connection": connection });
});

test("a failed write is reported", async (t) => {
    const { loadSettings, saveSetting } = await import("../src/client/settings.js");
    await loadSettings();
    const put = IDBObjectStore.prototype.put;
    t.mock.method(IDBObjectStore.prototype, "put", function(...args) {
        const request = put.apply(this, args);
        this.transaction.abort();
        return request;
    });

    await assert.rejects(saveSetting("mode", "light"));
});
