import idb from "./libs/easy-idb/idb.min.js";

const DATABASE = "post-storm";
const TABLE = "settings";

export const DEFAULT_SETTINGS = {
    "mode": "auto",
    "color": "#6750a4",
    "language": "auto",
    "autostart": false,
    "tray": false,
    "connection": {
        "host": "",
        "port": 465,
        "user": "",
        "password": "",
        "from": ""
    }
};

let db = null;

export const loadSettings = async () => {
    await idb.TableSet(DATABASE, TABLE);
    db = await idb.DatabaseGet(DATABASE);
    const stored = await idb.RowEntries(idb.TableGet(db, TABLE));
    return { ...DEFAULT_SETTINGS, ...Object.fromEntries(stored) };
};

export const saveSetting = async (key, value) => {
    const table = idb.TableGet(db, TABLE);
    // RowSet also resolves when the write fails, only the transaction tells it
    const committed = new Promise((resolve, reject) => {
        table.transaction.oncomplete = resolve;
        table.transaction.onabort = () => reject(table.transaction.error);
    });
    await Promise.all([idb.RowSet(table, [[key, value]]), committed]);
};
