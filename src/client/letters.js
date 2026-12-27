import { getTable, write } from "./database.js";
import idb from "./libs/easy-idb/idb.min.js";

const TABLE = "letters";

// The message of a job, its text is HTML
export const EMPTY_LETTER = { "subject": "", "html": "", "priority": "normal" };

export const saveLetter = (jobId, letter) => write([TABLE], (table) => idb.RowSet(table, [[jobId, letter]]));

export const loadLetter = async (jobId) => {
    const [letter] = await idb.RowGet(getTable(TABLE), [jobId]);
    // The messages of the earlier versions had no priority
    return { ...EMPTY_LETTER, ...letter };
};
