import idb from "./libs/easy-idb/idb.min.js";

const DATABASE = "post-storm";
const TABLES = ["settings", "jobs", "recipients", "letters"];

let db = null;

export const openDatabase = async () => {
    await idb.TableSet(DATABASE, TABLES);
    db = await idb.DatabaseGet(DATABASE);
};

export const getTable = (name) => idb.TableGet(db, name);

// Changes tables together and resolves when everything is stored
export const write = async (names, change) => {
    // The library can only change one table at once
    const transaction = db.transaction(names, "readwrite", { "durability": "strict" });
    // It also resolves when a write fails, only the transaction tells it
    const committed = new Promise((resolve, reject) => {
        transaction.oncomplete = resolve;
        transaction.onabort = () => reject(transaction.error);
    });
    await Promise.all([change(...names.map((name) => transaction.objectStore(name))), committed]);
};
