import idb from "./libs/easy-idb/idb.min.js";

const DATABASE = "post-storm";
const TABLE = "settings";

export const DEFAULT_SETTINGS = {
    "mode": "auto",
    "color": "#6750a4",
    "language": "auto",
    "autostart": false,
    "tray": false,
    "connections": []
};

let db = null;

const write = async (change) => {
    const table = idb.TableGet(db, TABLE);
    // The library also resolves when a write fails, only the transaction tells it
    const committed = new Promise((resolve, reject) => {
        table.transaction.oncomplete = resolve;
        table.transaction.onabort = () => reject(table.transaction.error);
    });
    await Promise.all([change(table), committed]);
};

export const saveSetting = (key, value) => write((table) => idb.RowSet(table, [[key, value]]));

export const loadSettings = async () => {
    await idb.TableSet(DATABASE, TABLE);
    db = await idb.DatabaseGet(DATABASE);
    const { connection, ...stored } = Object.fromEntries(await idb.RowEntries(idb.TableGet(db, TABLE)));
    // The first versions had one connection instead of a list
    if (connection !== undefined) {
        stored["connections"] = [{ "id": crypto.randomUUID(), ...connection }];
        await write((table) => Promise.all([
            idb.RowSet(table, [["connections", stored["connections"]]]),
            idb.RowDel(table, ["connection"])
        ]));
    }
    return { ...DEFAULT_SETTINGS, ...stored };
};
