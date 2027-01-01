import { getTable, write } from "../common/database.js";
import idb from "../libs/easy-idb/idb.min.js";
import { isEmail } from "../recipients/recipients.js";

const TABLE = "settings";

// Messages in an hour, so one in every 5 seconds
export const DEFAULT_SPEED = 720;

// Recipients of one message in blind carbon copy, every server has to accept twice as many
export const DEFAULT_BATCH = 50;

export const DEFAULT_SETTINGS = {
    "mode": "auto",
    "color": "#4caf50",
    "language": "auto",
    "autostart": false,
    "tray": false,
    "connections": []
};

// The sender of a connection can be a name, an address or both of them: Name <name@example.com>
export const hasSenderAddress = ({ from, user }) => {
    const [, address] = /^[^<>]*<([^<>]*)>$/.exec(from) ?? [from, from];
    // A name alone is sent with the address of the user, but the user name of some providers is not an address
    return isEmail(/[@<>]/.test(from) ? address : user);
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
    const settings = { ...DEFAULT_SETTINGS, ...stored };
    // The connections of the earlier versions did not have these
    settings["connections"] = settings["connections"].map((item) => ({ "speed": DEFAULT_SPEED, "batch": DEFAULT_BATCH, ...item }));
    return settings;
};
