import idb from "./libs/easy-idb/idb.min.js";
import { getTable, write } from "./database.js";

const TABLE = "settings";

export const DEFAULT_SETTINGS = {
    "mode": "auto",
    "color": "#4caf50",
    "language": "auto",
    "autostart": false,
    "tray": false,
    "connections": []
};

export const saveSetting = (key, value) => write([TABLE], (table) => idb.RowSet(table, [[key, value]]));

export const loadSettings = async () => {
    const { connection, ...stored } = Object.fromEntries(await idb.RowEntries(getTable(TABLE)));
    // The first versions had one connection instead of a list
    if (connection !== undefined) {
        stored["connections"] = [{ "id": crypto.randomUUID(), ...connection }];
        await write([TABLE], (table) => Promise.all([
            idb.RowSet(table, [["connections", stored["connections"]]]),
            idb.RowDel(table, ["connection"])
        ]));
    }
    return { ...DEFAULT_SETTINGS, ...stored };
};
