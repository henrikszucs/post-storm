import { getTable, loadPage, write } from "../common/database.js";
import idb from "../libs/easy-idb/idb.min.js";
import { getRange } from "../sending/results.js";

const TABLE = "jobs";

export const PAGE_SIZE = 10;

export const saveJob = (job) => write([TABLE], (table) => idb.RowSet(table, [[job["id"], job]]));

export const createJob = async (name) => {
    const job = {
        // Also the time when it was created, so the table is in this order
        "id": Date.now(),
        "name": name,
        "senders": []
    };
    await saveJob(job);
    return job;
};

// Everything that belongs to the jobs is deleted together with them
export const deleteJobs = (ids) => {
    // A job has many results, their keys only start with its id
    const keys = ids.flatMap((id) => [id, getRange(id)]);
    return write([TABLE, "recipients", "letters", "images", "attachments", "sendings", "results"], (...tables) => (
        Promise.all(tables.map((table) => idb.RowDel(table, keys)))
    ));
};

export const loadJob = async (id) => {
    const [job] = await idb.RowGet(getTable(TABLE), [id]);
    return job;
};

// Loads one page of the jobs, the newest ones are on the first page
export const loadJobs = async (page) => {
    const { values, ...loaded } = await loadPage(TABLE, page, PAGE_SIZE);
    return { ...loaded, "jobs": values };
};
