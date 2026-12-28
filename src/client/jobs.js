import idb from "./libs/easy-idb/idb.min.js";
import { getTable, write } from "./database.js";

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
export const deleteJobs = (ids) => write([TABLE, "recipients", "letters", "images", "attachments"], (...tables) => (
    Promise.all(tables.map((table) => idb.RowDel(table, ids)))
));

// Loads one page of the jobs, the newest ones are on the first page
export const loadJobs = async (page) => {
    const table = getTable(TABLE);
    const count = await idb.RowCount(table);
    // The last page can disappear when its jobs are deleted
    const loadedPage = Math.max(0, Math.min(page, Math.ceil(count / PAGE_SIZE) - 1));
    const end = count - loadedPage * PAGE_SIZE;
    const start = Math.max(0, end - PAGE_SIZE);
    const jobs = count === 0 ? [] : await idb.RowValues(table, start, end - start);
    return { "count": count, "page": loadedPage, "jobs": jobs.reverse() };
};
