"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");

test("a CSV is split into rows and cells", async () => {
    const { parse } = await import("../src/client/recipients/csv.js");

    assert.deepEqual(parse("a;b\r\nc;d\r\n", ";"), [["a", "b"], ["c", "d"]]);
    assert.deepEqual(parse("a,b\nc,d", ","), [["a", "b"], ["c", "d"]]);
    assert.deepEqual(parse("a\tb\rc\td", "\t"), [["a", "b"], ["c", "d"]]);
    assert.deepEqual(parse("a|b;c", "|"), [["a", "b;c"]]);
    assert.deepEqual(parse("a;;b;\n;c", ";"), [["a", "", "b", ""], ["", "c"]]);
    assert.deepEqual(parse("\n a ; b \n\n;;\n   \nc", ";"), [["a", "b"], ["c"]]);
    assert.deepEqual(parse("", ";"), []);
});

test("a cell in quotes can contain anything", async () => {
    const { parse } = await import("../src/client/recipients/csv.js");

    assert.deepEqual(parse("\"a;b\";\"c\r\nd\";\"\"\ne;f;g", ";"), [["a;b", "c\r\nd", ""], ["e", "f", "g"]]);
    assert.deepEqual(parse("\"\"\"Kiss\"\" Bt.\"; \"b\" ;c", ";"), [["\"Kiss\" Bt.", "b", "c"]]);
});

test("a quote without its pair does not hide the rows after it", async () => {
    const { parse } = await import("../src/client/recipients/csv.js");

    assert.deepEqual(parse("\"Kiss;a\nNagy \"Jani\";b\n\"Bor\" Kft.;c", ";"), [["\"Kiss", "a"], ["Nagy \"Jani\"", "b"], ["\"Bor\" Kft.", "c"]]);
    assert.deepEqual(parse("Kiss;5\"\n\"Nagy;6\"", ";"), [["Kiss", "5\""], ["Nagy;6"]]);
});

test("the encoding of a file is recognized", async () => {
    const { decode } = await import("../src/client/recipients/csv.js");
    const text = "Árvíztűrő tükörfúrógép";
    const windows1250 = Buffer.from("C1 72 76 ED 7A 74 FB 72 F5 20 74 FC 6B F6 72 66 FA 72 F3 67 E9 70".replaceAll(" ", ""), "hex");

    assert.equal(decode(Buffer.from(text)), text);
    assert.equal(decode(Buffer.from(`\uFEFF${text}`)), text);
    assert.equal(decode(Buffer.from(`\uFEFF${text}`, "utf16le")), text);
    assert.equal(decode(windows1250), text);
});
