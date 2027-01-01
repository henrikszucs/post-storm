"use strict";
const fs = require("node:fs/promises");
const path = require("node:path");
const { packager } = require("@electron/packager");
const UglifyJS = require("uglify-js");

const ROOT = path.join(__dirname, "..");

// Minifies every script in a folder in place, except libraries that are already minified
const minifyScripts = async (dir) => {
    const files = await fs.readdir(dir, { "recursive": true });
    for (const file of files.filter((name) => name.endsWith(".js") && !name.endsWith(".min.js"))) {
        const filePath = path.join(dir, file);
        const code = await fs.readFile(filePath, "utf8");
        // By default UglifyJS treats input as an ES module: it drops "use strict" and
        // removes top-level variables that other scripts on the page may use
        const result = UglifyJS.minify(code, { "module": false });
        if (result.error) {
            throw new Error(`Cannot minify ${filePath}:${result.error.line}: ${result.error.message}`);
        }
        await fs.writeFile(filePath, result.code);
    }
};

const build = async () => {
    const [appPath] = await packager({
        "dir": ROOT,
        "out": path.join(ROOT, "dist"),
        "overwrite": true,
        "asar": true,
        // Otherwise the program would have the icon of Electron
        "icon": path.join(ROOT, "src", "electron", "icon.ico"),
        // Ship only package.json, the app and its dependencies
        "ignore": [
            /^\/(?!(package\.json|node_modules|src)(\/|$))/,
            /^\/src\/build\.js$/
        ],
        "afterCopy": [
            ({ buildPath }) => minifyScripts(path.join(buildPath, "src"))
        ]
    });
    console.log(`Application built to ${appPath}`);
};

if (require.main === module) {
    build();
}

module.exports = { minifyScripts };
