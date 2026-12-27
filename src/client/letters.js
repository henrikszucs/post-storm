import { getTable, write } from "./database.js";
import idb from "./libs/easy-idb/idb.min.js";

const TABLE = "letters";

// The message of a job, its text is HTML
export const EMPTY_LETTER = { "subject": "", "html": "" };

export const saveLetter = (jobId, letter) => write([TABLE], (table) => idb.RowSet(table, [[jobId, letter]]));

export const loadLetter = async (jobId) => {
    const [letter = EMPTY_LETTER] = await idb.RowGet(getTable(TABLE), [jobId]);
    return letter;
};
