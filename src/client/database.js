import idb from "./libs/easy-idb/idb.min.js";

const DATABASE = "post-storm";
const TABLES = ["settings", "jobs", "recipients", "letters", "attachments"];

let db = null;

export const openDatabase = async () => {
    await idb.TableSet(DATABASE, TABLES);
    db = await idb.DatabaseGet(DATABASE);
};

export const getTable = (name) => idb.TableGet(db, name);

// Changes tables together and resolves when everything is stored
export const write = (names, change) => new Promise((resolve, reject) => {
    // The library can only change one table at once
    const transaction = db.transaction(names, "readwrite", { "durability": "strict" });
    // The library does not tell when a write fails, only the transaction does
    transaction.oncomplete = resolve;
    transaction.onabort = () => reject(transaction.error);
    change(...names.map((name) => transaction.objectStore(name))).catch(reject);
    // Everything is already requested, so it is stored even if the window is closed right after this
    transaction.commit();
});
