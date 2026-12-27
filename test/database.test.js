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
