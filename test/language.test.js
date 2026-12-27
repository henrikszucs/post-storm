"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const CLIENT_PATH = path.join(__dirname, "..", "src", "client");

const findKeys = (code, pattern) => Array.from(code.matchAll(pattern), ([, key]) => key);

for (const name of fs.readdirSync(path.join(CLIENT_PATH, "languages"))) {
    test(`${name} has exactly the texts that the page uses`, async () => {
        const page = fs.readFileSync(path.join(CLIENT_PATH, "index.html"), "utf8");
        const script = fs.readFileSync(path.join(CLIENT_PATH, "index.js"), "utf8");
        const used = new Set([
            ...findKeys(page, /data-(?:text|label)="([^"]+)"/g),
            // One call can choose from more texts
            ...findKeys(script, /\btext\(([^)]+)\)/g).flatMap((code) => findKeys(code, /"([^"]+)"/g))
        ]);
        const { "default": texts } = await import(`../src/client/languages/${name}`);

        assert.deepEqual(new Set(Object.keys(texts)), used);
    });
}
