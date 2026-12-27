import idb from "./libs/easy-idb/idb.min.js";

const DATABASE = "post-storm";
const TABLES = ["settings", "jobs"];

let db = null;

export const openDatabase = async () => {
    await idb.TableSet(DATABASE, TABLES);
    db = await idb.DatabaseGet(DATABASE);
};

export const getTable = (name) => idb.TableGet(db, name);

// Changes a table and resolves when it is stored
export const write = async (name, change) => {
    const table = getTable(name);
    // The library also resolves when a write fails, only the transaction tells it
    const committed = new Promise((resolve, reject) => {
        table.transaction.oncomplete = resolve;
        table.transaction.onabort = () => reject(table.transaction.error);
    });
    await Promise.all([change(table), committed]);
};
