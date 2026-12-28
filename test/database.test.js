"use strict";
require("fake-indexeddb/auto");
const assert = require("node:assert/strict");
const test = require("node:test");

test("the database of an earlier version keeps its settings and gets the table of the jobs", async () => {
    const { "default": idb } = await import("../src/client/libs/easy-idb/idb.min.js");
    const { getTable, openDatabase } = await import("../src/client/database.js");
    await idb.TableSet("post-storm", "settings");
    const db = await idb.DatabaseGet("post-storm");
    await idb.RowSet(idb.TableGet(db, "settings"), [["mode", "dark"]]);
    db.close();

    await openDatabase();

    assert.deepEqual(await idb.RowEntries(getTable("settings")), [["mode", "dark"]]);
    assert.equal(await idb.RowCount(getTable("jobs")), 0);
});

test("the window can wait until everything is stored", async () => {
    const { "default": idb } = await import("../src/client/libs/easy-idb/idb.min.js");
    const { isWriting, openDatabase, write } = await import("../src/client/database.js");
    await openDatabase();
    assert.equal(isWriting(), false);

    const writes = [1, 2].map((id) => write(["jobs"], (table) => idb.RowSet(table, [[id, { "id": id }]])));
    assert.equal(isWriting(), true);
    await writes[0];
    assert.equal(isWriting(), true);
    await writes[1];
    assert.equal(isWriting(), false);

    // It must not wait forever after an error
    await assert.rejects(write(["jobs"], (table) => idb.RowSet(table, [[3, { "id": () => {} }]])));
    assert.equal(isWriting(), false);
});
