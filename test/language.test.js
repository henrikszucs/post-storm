"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const CLIENT_PATH = path.join(__dirname, "..", "src", "client");
const LANGUAGES = fs.readdirSync(path.join(CLIENT_PATH, "languages"));
// The languages have every text, so each of them would look used
const OTHER_FOLDERS = ["languages", "libs"];

const findAll = (code, pattern) => Array.from(code.matchAll(pattern), ([, found]) => found);

for (const name of LANGUAGES) {
    test(`${name} has exactly the texts that the page uses`, async () => {
        const page = fs.readFileSync(path.join(CLIENT_PATH, "index.html"), "utf8");
        // Only the script of the languages gets every text from a variable
        const scripts = fs.readdirSync(CLIENT_PATH, { "recursive": true }).filter((file) => (
            file.endsWith(".js") && path.basename(file) !== "language.js" && !OTHER_FOLDERS.includes(file.split(path.sep)[0])
        ));
        const script = scripts.map((file) => fs.readFileSync(path.join(CLIENT_PATH, file), "utf8")).join("\n");
        const languages = await Promise.all(LANGUAGES.map((file) => import(`../src/client/languages/${file}`)));
        const known = new Set(languages.flatMap((language) => Object.keys(language["default"])));
        const used = new Set([
            ...findAll(page, /data-(?:text|label)="([^"]+)"/g),
            // One call can choose from more texts
            ...findAll(script, /\btext\(([^)]+)\)/g).flatMap((code) => findAll(code, /"([^"]+)"/g)),
            // Some calls get their text from a variable, so every string that names a text counts
            ...findAll(script, /"((?:[^"\\\n]|\\.)*)"/g).filter((string) => known.has(string))
        ]);

        assert.deepEqual(new Set(Object.keys(languages[LANGUAGES.indexOf(name)]["default"])), used);
    });
}
