import idb from "../libs/easy-idb/idb.min.js";

const DATABASE = "post-storm";
const TABLES = ["settings", "jobs", "recipients", "letters", "images", "attachments", "sendings", "results"];

let db = null;
let openWrites = 0;

export const openDatabase = async () => {
    await idb.TableSet(DATABASE, TABLES);
    db = await idb.DatabaseGet(DATABASE);
};

export const getTable = (name) => idb.TableGet(db, name);

export const isWriting = () => openWrites > 0;

// Changes tables together and resolves when everything is stored
export const write = async (names, change) => {
    openWrites++;
    try {
        await new Promise((resolve, reject) => {
            // The library can only change one table at once
            const transaction = db.transaction(names, "readwrite", { "durability": "strict" });
            // The library does not tell when a write fails, only the transaction does
            transaction.oncomplete = resolve;
            transaction.onabort = () => reject(transaction.error);
            change(...names.map((name) => transaction.objectStore(name))).catch(reject);
            // Everything is already requested, so it does not have to wait for the answers
            transaction.commit();
        });
    } finally {
        openWrites--;
    }
};

// The last change of the user can still wait for an earlier one
export const whenWritten = async () => {
    while (isWriting()) {
        await new Promise((resolve) => setTimeout(resolve, 10));
    }
};

// The library can only count a whole table
export const countRows = (name, range) => new Promise((resolve, reject) => {
    const request = getTable(name).count(range);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
});

// Loads one page of a table or of a part of it, its last rows are on the first page
export const loadPage = async (name, page, pageSize, range) => {
    const count = await countRows(name, range);
    // The last page can disappear when its rows are deleted
    const loadedPage = Math.max(0, Math.min(page, Math.ceil(count / pageSize) - 1));
    const end = count - loadedPage * pageSize;
    const start = Math.max(0, end - pageSize);
    const values = count === 0 ? [] : await idb.RowValues(getTable(name), start, end - start, range);
    return { "count": count, "page": loadedPage, "values": values.reverse() };
};
