import { decode, parse } from "./csv.js";
import { getTable, write } from "./database.js";
import idb from "./libs/easy-idb/idb.min.js";

const TABLE = "recipients";
const SEPARATORS = [";", ",", "\t", "|"];
// Enough to recognize the separator of a big file
const SAMPLE_LENGTH = 100000;

// Only the domain can have accents, most of the servers refuse them before the @
const EMAIL = /^(?=.{1,254}$)(?=.{1,64}@)[\w!#$%&'*+/=?^`{|}~-]+(?:\.[\w!#$%&'*+/=?^`{|}~-]+)*@(?:[\p{L}\p{N}](?:[\p{L}\p{N}-]{0,61}[\p{L}\p{N}])?\.)+\p{L}[\p{L}\p{N}-]{0,61}[\p{L}\p{N}]$/u;

// The header has the names of the columns, it is null when the file has none
export const EMPTY_RECIPIENTS = { "header": null, "emailColumn": 0, "rows": [] };

export const isEmail = (text) => EMAIL.test(text);

const indexOfMax = (numbers) => numbers.indexOf(Math.max(...numbers));

// Reads a CSV file, returns null when it has no email address
export const readRecipients = (bytes) => {
    // Some programs write the separator for Excel in the first row
    const text = decode(bytes).replace(/^sep=.\r?\n/i, "");
    const sample = text.slice(0, SAMPLE_LENGTH);
    // A wrong separator leaves the addresses together with other texts
    const separator = SEPARATORS[indexOfMax(SEPARATORS.map((item) => parse(sample, item).flat().filter(isEmail).length))];
    const cells = parse(text, separator);

    const width = cells.reduce((max, row) => Math.max(max, row.length), 0);
    const columns = Array.from({ "length": width }, (_, column) => column).filter((column) => cells.some((row) => row[column]));
    const rows = cells.map((row) => columns.map((column) => row[column] ?? ""));

    const counts = columns.map((_, column) => rows.filter((row) => isEmail(row[column])).length);
    const emailColumn = indexOfMax(counts);
    if (!counts[emailColumn]) {
        return null;
    }
    const header = rows[0].some(isEmail) ? null : rows.shift();
    return { "header": header, "emailColumn": emailColumn, "rows": rows };
};

export const findInvalid = ({ emailColumn, rows }) => rows.filter((row) => !isEmail(row[emailColumn]));

// Every address after its first one, upper and lower case letters are the same
export const findDuplicates = ({ emailColumn, rows }) => {
    const found = new Set([""]);
    return rows.filter((row) => {
        const email = row[emailColumn].toLowerCase();
        const isDuplicate = email !== "" && found.has(email);
        found.add(email);
        return isDuplicate;
    });
};

export const saveRecipients = (jobId, recipients) => write([TABLE], (table) => idb.RowSet(table, [[jobId, recipients]]));

export const loadRecipients = async (jobId) => {
    const [recipients = EMPTY_RECIPIENTS] = await idb.RowGet(getTable(TABLE), [jobId]);
    return recipients;
};
