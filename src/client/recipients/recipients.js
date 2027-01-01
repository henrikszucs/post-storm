import { getTable, write } from "../common/database.js";
import idb from "../libs/easy-idb/idb.min.js";
import { parse } from "./csv.js";

const TABLE = "recipients";
const SEPARATORS = [";", ",", "\t", "|"];
// Enough to recognize the separator of a big file
const SAMPLE_LENGTH = 100000;

// Only the domain can have accents, most of the servers refuse them before the @
const EMAIL = /^(?=.{1,254}$)(?=.{1,64}@)[\w!#$%&'*+/=?^`{|}~-]+(?:\.[\w!#$%&'*+/=?^`{|}~-]+)*@(?:[\p{L}\p{N}](?:[\p{L}\p{N}-]{0,61}[\p{L}\p{N}])?\.)+\p{L}[\p{L}\p{N}-]{0,61}[\p{L}\p{N}]$/u;

// What is around the addresses in a text, some programs also copy invisible characters with them
const AROUND_EMAILS = /[\s\p{Cf},;|:<>()[\]"]+/u;

// The header has the names of the columns, it is null when the file has none
export const EMPTY_RECIPIENTS = { "header": null, "emailColumn": 0, "rows": [] };

export const isEmail = (text) => EMAIL.test(text);

const indexOfMax = (numbers) => numbers.indexOf(Math.max(...numbers));

// Some programs write the separator for Excel in the first row
const removeSeparatorRow = (text) => text.replace(/^sep=.\r?\n/i, "");

// A list that starts with an email address has no header
export const startsWithHeader = (text) => {
    const [firstLine] = removeSeparatorRow(text).trimStart().split(/[\r\n]/, 1);
    return !firstLine.split(AROUND_EMAILS).some(isEmail);
};

// Reads a CSV, returns null when it has no email address.
// The header is recognized when it is not told whether there is one.
export const readRecipients = (text, hasHeader) => {
    const csv = removeSeparatorRow(text);
    const sample = csv.slice(0, SAMPLE_LENGTH);
    // A wrong separator leaves the addresses together with other texts
    const separator = SEPARATORS[indexOfMax(SEPARATORS.map((item) => parse(sample, item).flat().filter(isEmail).length))];
    const cells = parse(csv, separator);

    const width = cells.reduce((max, row) => Math.max(max, row.length), 0);
    const columns = Array.from({ "length": width }, (_, column) => column).filter((column) => cells.some((row) => row[column]));
    const rows = cells.map((row) => columns.map((column) => row[column] ?? ""));
    const header = (hasHeader ?? !rows[0]?.some(isEmail)) ? rows.shift() : null;

    const counts = columns.map((_, column) => rows.filter((row) => isEmail(row[column])).length);
    const emailColumn = indexOfMax(counts);
    return counts[emailColumn] > 0 ? { "header": header, "emailColumn": emailColumn, "rows": rows } : null;
};

// Reads only the email addresses of a text as a list with one column, returns null when it has none
export const readEmails = (text, columnName) => {
    const emails = removeSeparatorRow(text).split(/[\r\n]+/).flatMap((line) => {
        const parts = line.split(AROUND_EMAILS).filter(Boolean);
        const found = parts.filter((part) => part.includes("@"));
        // A line without an address is kept, so that it can be corrected
        return parts.length > 0 && found.length === 0 ? line.trim() : found;
    });
    return emails.some(isEmail) ? { "header": [columnName], "emailColumn": 0, "rows": emails.map((email) => [email]) } : null;
};

const getHeader = ({ header, rows }) => [...header ?? rows[0].map(() => "")];

const isSameName = (a, b) => a.toLowerCase() === b.toLowerCase();

// Adds the recipients of another list to the end of the current one and returns them together
export const addRecipients = (current, added) => {
    if (current["rows"].length === 0) {
        return added;
    }
    const { emailColumn } = current;
    const header = getHeader(current);
    const names = getHeader(added);
    // The addresses belong together, with the same name or without it
    const sameEmail = names.findIndex((name) => name !== "" && isSameName(name, header[emailColumn]));
    const addedEmail = sameEmail === -1 ? added["emailColumn"] : sameEmail;

    // The other columns also belong together when they have the same name. Without names the same order is
    // expected, but only when the addresses are at the same place. What is left gets a new column.
    const hasSameOrder = (current["header"] === null || added["header"] === null) && addedEmail === emailColumn;
    const free = new Set(header.keys());
    free.delete(emailColumn);
    const places = names.map((name, column) => {
        if (column === addedEmail) {
            return emailColumn;
        }
        const place = hasSameOrder ? column : header.findIndex((item, index) => free.has(index) && isSameName(item, name));
        return free.delete(place) ? place : header.push(name) - 1;
    });

    const merged = header.map((name, place) => name || (names[places.indexOf(place)] ?? ""));
    const extend = (row) => [...row, ...Array(merged.length - row.length).fill("")];
    const move = (row) => merged.map((_, place) => row[places.indexOf(place)] ?? "");
    return {
        "header": merged.some(Boolean) ? merged : null,
        "emailColumn": emailColumn,
        "rows": [...current["rows"].map(extend), ...added["rows"].map(move)]
    };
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
