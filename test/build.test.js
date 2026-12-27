"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const { minifyScripts } = require("../src/build.js");

const writeScript = async (t, code, name = "script.js") => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "post-storm-test-"));
    t.after(() => fs.rm(dir, { "recursive": true }));
    const file = path.join(dir, "libs", name);
    await fs.mkdir(path.dirname(file));
    await fs.writeFile(file, code);
    return { dir, file };
};

test("minified scripts stay strict and keep their shared variables", async (t) => {
    const code = `"use strict";
        // Used by other scripts on the page
        let shared = null;
        {
            const isStrict = (function() { return this === undefined; })();
            shared = { isStrict };
        }`;
    const { dir, file } = await writeScript(t, code);

    await minifyScripts(dir);

    const minified = await fs.readFile(file, "utf8");
    assert.ok(minified.length < code.length);
    assert.equal(vm.runInNewContext(`${minified};shared.isStrict`), true);
});

test("libraries that are already minified are left as they are", async (t) => {
    const code = "const   library = 1;\n";
    const { dir, file } = await writeScript(t, code, "library.min.js");

    await minifyScripts(dir);

    assert.equal(await fs.readFile(file, "utf8"), code);
});

test("a script that cannot be parsed stops the build", async (t) => {
    const { dir } = await writeScript(t, "const = 5;");

    await assert.rejects(minifyScripts(dir), /script\.js:1/);
});
