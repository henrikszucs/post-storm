"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");

test("a column has its name or its number as a placeholder", async () => {
    const { getNames } = await import("../src/client/letter/placeholders.js");
    const rows = [["Anna", "anna@b.hu", "Pécs"]];

    assert.deepEqual(getNames({ "header": ["Name", "Email", "City"], "rows": rows }), ["Name", "Email", "City"]);
    assert.deepEqual(getNames({ "header": null, "rows": rows }), ["1", "2", "3"]);
    // These names could not be recognized in a text
    assert.deepEqual(getNames({ "header": ["", "{x}", "Name", "name", " Full\n name "], "rows": [] }), ["1", "2", "Name", "4", "Full name"]);
    assert.deepEqual(getNames({ "header": null, "rows": [] }), []);
});

test("placeholders are found in a text, also when they are wrong", async () => {
    const { findPlaceholders } = await import("../src/client/letter/placeholders.js");
    const names = ["Name", "Full name", "3"];

    assert.deepEqual(findPlaceholders("Dear {Name}, {3} {Nme}!", names), [
        { "text": "{Name}", "start": 5, "column": 0 },
        { "text": "{3}", "start": 13, "column": 2 },
        { "text": "{Nme}", "start": 17, "column": -1 }
    ]);
    // Upper and lower case letters and the kind of the spaces do not matter
    assert.deepEqual(findPlaceholders("{NAME}{ full\u00A0name }{Na\u200Bme}", names).map(({ column }) => column), [0, 1, 0]);
    assert.deepEqual(findPlaceholders("{} {{ } {a\nb} { Name", names), []);
});

test("typed addresses become links", async () => {
    const { readLink } = await import("../src/client/letter/placeholders.js");
    const links = {
        "example.com": "https://example.com",
        "www.example.com/a?b=c#d": "https://www.example.com/a?b=c#d",
        "http://example.com": "http://example.com",
        "HTTPS://example.com:8080/": "HTTPS://example.com:8080/",
        "ékszer.hu/akció": "https://ékszer.hu/akció",
        "anna@example.com": "mailto:anna@example.com",
        "mailto:anna@example.com": "mailto:anna@example.com",
        "tel:+3612345678": "tel:+3612345678",
        "example.com/?id={Id}": "https://example.com/?id={Id}",
        "https://{Shop}/": "https://{Shop}/",
        "{Link}": "{Link}"
    };
    for (const [typed, link] of Object.entries(links)) {
        assert.equal(readLink(typed), link, typed);
    }
    for (const typed of ["", "example", "my site.com", "javascript:alert(1)", "https://", "file:///C:/a.txt", "{Link"]) {
        assert.equal(readLink(typed), null, typed);
    }
});

test("the placeholders of a text get the values of a recipient", async () => {
    const { fillText } = await import("../src/client/letter/placeholders.js");
    const names = ["Name", "City"];

    assert.equal(fillText("Dear {name}, {City} {Wrong}!", names, [" Anna ", "Pécs"]), "Dear Anna, Pécs {Wrong}!");
    // A subject has only one line, and a value is not read again
    assert.equal(fillText("{Name}: {City}", names, ["{City}", "$&\r\nPécs"]), "{City}: $& Pécs");
});

test("the placeholders of a link are encoded for their place", async () => {
    const { fillLink } = await import("../src/client/letter/placeholders.js");
    const names = ["Name", "Link", "Név"];
    const fill = (address, value) => fillLink(address, names, [value, value, value]);

    assert.equal(fill("https://example.com/%7Bx%7D?a=b", "x"), "https://example.com/%7Bx%7D?a=b");
    assert.equal(fill("https://example.com/{Name}/?q={Name}", "a b/ő&c"), "https://example.com/a%20b/%C5%91&c/?q=a%20b%2F%C5%91%26c");
    assert.equal(fill("mailto:info@example.com?subject={Name}", "a?b"), "mailto:info@example.com?subject=a%3Fb");
    assert.equal(fill("https://{Name}/a", "shop.example.com"), "https://shop.example.com/a");
    // The whole address can come from a column, but it has to be an address
    assert.equal(fill("{Link}", "example.com/a?b=c"), "https://example.com/a?b=c");
    assert.equal(fill("{Link}", "anna@example.com"), "mailto:anna@example.com");
    assert.equal(fill("{Link}", "javascript:alert(1)"), null);
    assert.equal(fill("{Link}", ""), null);
});

test("the placeholders of a pasted link are found although the browser encoded them", async () => {
    const { fillLink, findInLinks } = await import("../src/client/letter/placeholders.js");
    const names = ["Név", "Full name"];
    const find = (address) => findInLinks({ "querySelectorAll": () => [{ "getAttribute": () => address }] }, names).map(({ text, column }) => [text, column]);
    const pasted = "https://example.com/%7BN%C3%A9v%7D?q={full%20name}";

    assert.deepEqual(find(pasted), [["{Név}", 0], ["{full name}", 1]]);
    assert.equal(fillLink(pasted, names, ["Éva", "Kis Éva"]), "https://example.com/%C3%89va?q=Kis%20%C3%89va");
    assert.deepEqual(find("https://example.com/?q={V%C3%A1ros}"), [["{Város}", -1]]);
    // Other addresses also have such parts
    const guid = "https://example.com/?doc=%7B3F2504E0-4F89-11D3-9A0C-0305E82C3301%7D&x=%7B%22a%22:1%7D&y=%7B%E9%7D";
    assert.deepEqual(find(guid), []);
    assert.equal(fillLink(guid, names, ["Éva", "Kis Éva"]), guid);
});
