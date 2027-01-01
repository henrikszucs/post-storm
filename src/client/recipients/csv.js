// Excel only writes UTF-16 or UTF-8 when the user chooses it, otherwise the older encoding of the system
export const decode = (bytes) => {
    if (bytes[0] === 0xFF && bytes[1] === 0xFE) {
        return new TextDecoder("utf-16le").decode(bytes);
    }
    try {
        return new TextDecoder("utf-8", { "fatal": true }).decode(bytes);
    } catch {
        return new TextDecoder("windows-1250").decode(bytes);
    }
};

// Reads the rows and their cells, empty rows are left out
export const parse = (text, separator) => {
    // A cell in quotes can contain separators, line breaks and doubled quotes.
    // A quote without its pair is a normal character, it would hide the rows after it.
    const cells = new RegExp(`(?: *"([^"]*(?:""[^"]*)*)" *|([^\\${separator}\\r\\n]*))(\\${separator}|[\\r\\n]|$)`, "gy");
    const rows = [];
    let row = [];
    for (const [, quoted, plain, end] of text.matchAll(cells)) {
        row.push((quoted?.replaceAll("\"\"", "\"") ?? plain).trim());
        if (end !== separator) {
            if (row.some(Boolean)) {
                rows.push(row);
            }
            row = [];
        }
        if (end === "") {
            break;
        }
    }
    return rows;
};
