import { getTable, write } from "../common/database.js";
import idb from "../libs/easy-idb/idb.min.js";

const TABLE = "attachments";

// For all attachments of a message together. They are a third bigger when they are sent,
// and many servers refuse a message above 20 MB.
export const MAX_SIZE = 15 * 1024 * 1024;

export const getSize = (attachments) => attachments.reduce((sum, { data }) => sum + data.size, 0);

const getKey = ({ name }) => name.toLowerCase();

export const hasSameName = (attachment, other) => getKey(attachment) === getKey(other);

// A new attachment replaces the one with the same name, as a file does in a folder
export const mergeAttachments = (attachments, added) => (
    Array.from(new Map([...attachments, ...added].map((attachment) => [getKey(attachment), attachment])).values())
);

// Windows does not allow these in the name of a file
export const isFileName = (name) => !/[\\/:*?"<>|\u0000-\u001F]/.test(name);

// Cuts the extension from the name, because the file could not be opened without that
export const splitName = (name) => {
    const dot = name.lastIndexOf(".");
    return dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
};

export const saveAttachments = (jobId, attachments) => write([TABLE], (table) => idb.RowSet(table, [[jobId, attachments]]));

export const loadAttachments = async (jobId) => {
    const [attachments = []] = await idb.RowGet(getTable(TABLE), [jobId]);
    return attachments;
};
