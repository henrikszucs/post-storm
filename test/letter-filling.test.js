"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");

test("the text of a message has the lines of the editor", async () => {
    const { toText } = await import("../src/client/letter/letter-filling.js");
    const texts = {
        "<div>Dear <b>Anna</b>!</div><div><br></div><div>Second&nbsp;line<br>third</div>": "Dear Anna!\n\nSecond line\nthird",
        "<div>List:</div><ul><li><div>one</div></li><li>two<ul><li>three</li></ul></li></ul><div>end</div>": "List:\n- one\n- two\n- three\nend",
        "<div>a &lt;b&gt; &amp;lt; \"c\"</div><blockquote>quote</blockquote>": "a <b> &lt; \"c\"\nquote",
        "<div><img src=\"cid:logo\" alt=\"\"></div>": ""
    };
    for (const [html, expected] of Object.entries(texts)) {
        assert.equal(toText(html), expected, html);
    }
});

test("the addresses of the links are also in the text of a message", async () => {
    const { toText } = await import("../src/client/letter/letter-filling.js");
    const texts = {
        "<a href=\"https://example.com/?a=1&amp;b=2\"><b>here</b></a>": "here (https://example.com/?a=1&b=2)",
        // It would be there twice
        "<a href=\"https://example.com/\">example.com</a>": "example.com",
        "<a href=\"mailto:anna@example.com\">anna@example.com</a>": "anna@example.com",
        "<a href=\"mailto:anna@example.com?subject=x%20y\">letter</a>": "letter (anna@example.com)",
        "<a href=\"tel:+3612345678\">call</a>": "call (+3612345678)"
    };
    for (const [html, expected] of Object.entries(texts)) {
        assert.equal(toText(html), expected, html);
    }
});
