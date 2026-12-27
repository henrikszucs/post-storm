"use strict";
let CSV = null;
{
    const RegExpEscape = function(str) {
        return str.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, "\\$&");
    };
    const CSVToArray = function(text, sep) {
        const regSep = RegExpEscape(sep);
        const regex = new RegExp("((" + regSep + ")|\\r?\\n|\\r|^)(?:\"([^\"]*(?:\"\"[^\"]*)*)\"|([^(" + regSep + ")\\r\\n]*))", "gi");
        const lines = text.split("\n");
        for (let i = 0, length = lines.length; i < length; i++) {
            const line = lines[i];
            const data = [];
            //first el
            if (line.startsWith(sep)) {
                data.push("");
            }
            //other el
            if (line !== "") {
                let matches;
                while ((matches = regex.exec(line)) !== null) {
                    const result = matches[3] || matches[4];
                    data.push(result.replaceAll("\"\"", "\""));
                }
            }
            lines[i] = data;
        }
        return lines;
    }
    const ArrayToCSV = function(array, sep) {
        let lines = "";
        for (let i = 0, length = array.length; i < length; i++) {
            let line = "";
            for (let j = 0, length = array[i].length; j < length; j++) {
                if (String(array[i][j]).indexOf("\"") === -1) {
                    line += String(array[i][j]) + sep;
                } else {
                    line += "\"" + String(array[i][j]).replaceAll("\"", "\"\"") +"\"" + sep;
                }
            }
            lines += line.substring(0, line.length - 1) + "\n";
        }
        return lines.substring(0, lines.length - 1);
    };
    const ArrayToRectangle = function(array) {
        let maxlength = 0;
        for (const row of array) {
            maxlength = Math.max(maxlength, row.length);
        }
        for (const row of array) {
            const addArr = Array(maxlength - row.length);
            for (let i = 0, length = addArr.length; i < length; i++) {
                addArr[i] = "";
            }
            row.push(...addArr);
        }
        return array;
    };
    CSV = {
        CSVToArray,
        ArrayToCSV,
        ArrayToRectangle
    };
};