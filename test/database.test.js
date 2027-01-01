"use strict";
require("fake-indexeddb/auto");
const assert = require("node:assert/strict");
const test = require("node:test");

test("the database of an earlier version keeps its settings and gets the table of the jobs", async () => {
    const { "default": idb } = await import("../src/client/libs/easy-idb/idb.min.js");
    const { getTable, openDatabase } = await import("../src/client/common/database.js");
    await idb.TableSet("post-storm", "settings");
    const db = await idb.DatabaseGet("post-storm");
    await idb.RowSet(idb.TableGet(db, "settings"), [["mode", "dark"]]);
    db.close();

    await openDatabase();

    assert.deepEqual(await idb.RowEntries(getTable("settings")), [["mode", "dark"]]);
    assert.equal(await idb.RowCount(getTable("jobs")), 0);
});

test("a part of a table is loaded page by page, the last rows first", async () => {
    const { "default": idb } = await import("../src/client/libs/easy-idb/idb.min.js");
    const { countRows, loadPage, openDatabase, write } = await import("../src/client/common/database.js");
    await openDatabase();
    const keys = [1, 2, 3, 4, 5].flatMap((number) => [["a", number], ["b", number]]);
    await write(["results"], (table) => idb.RowSet(table, keys.map((key) => [key, key.join("")])));
    const range = IDBKeyRange.bound(["b"], ["b", []]);

    assert.equal(await countRows("results"), 10);
    assert.equal(await countRows("results", range), 5);
    assert.deepEqual(await loadPage("results", 0, 2, range), { "count": 5, "page": 0, "values": ["b5", "b4"] });
    assert.deepEqual(await loadPage("results", 9, 2, range), { "count": 5, "page": 2, "values": ["b1"] });
    assert.deepEqual(await loadPage("results", 0, 2, IDBKeyRange.only("c")), { "count": 0, "page": 0, "values": [] });
});

test("the window can wait until everything is stored", async () => {
    const { "default": idb } = await import("../src/client/libs/easy-idb/idb.min.js");
    const { isWriting, openDatabase, write } = await import("../src/client/common/database.js");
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
