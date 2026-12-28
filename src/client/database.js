import idb from "./libs/easy-idb/idb.min.js";

const DATABASE = "post-storm";
const TABLES = ["settings", "jobs", "recipients", "letters", "images", "attachments"];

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
