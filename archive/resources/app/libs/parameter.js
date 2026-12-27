"use strict";
let Parameter = null;
{
    const defaultScheme = {
        "start": "{",
        "startEscape": "\\{",
        "end": "}",
        "endEscape": "\\}"
    };
    
    const analyze = function(text, scheme = defaultScheme) {
        const textArr = [];
        const paramArr = [];

        const start = scheme["start"];
        const startEscape = scheme["startEscape"];
        const end = scheme["end"];
        const endEscape = scheme["endEscape"];

        const length = text.length;
        let paramStartIndex = -1;
        let paramEndIndex = 0;
        let j = 0;
        while (j < length) {
            if (paramStartIndex === -1) {
                //search for param start "{"
                //ignore "\{"
                if (text.substring(j, j + startEscape.length) === startEscape) {
                    j += startEscape.length;
                } else if (text.substring(j, j + start.length) === start) {
                    paramStartIndex = j;
                    j += start.length;
                } else {
                    j++;
                }
            } else {
                //search for param start "}"
                //ignore "\}"
                if (text.substring(j, j + endEscape.length) === endEscape) {
                    j += endEscape.length;
                } else if (text.substring(j, j + end.length) === end) {
                    //need cutting !!!

                    textArr.push(text.substring(paramEndIndex, paramStartIndex)); // cut before text
                    paramArr.push(text.substring(paramStartIndex + end.length, j)); // cut param text
                    j += end.length;
                    paramStartIndex = -1;
                    paramEndIndex = j;
                } else {
                    j++;
                }
            }
        }
        textArr.push(text.substring(paramEndIndex)); // cut remaining text
        return [textArr, paramArr];
    };

    const insert = function(text, params = {}, isFillEmpty = true, scheme = defaultScheme) {
        const data = analyze(text);
        text = "";
        let value = "";
        let i = 0;
        for (i = 0, length = data[0].length - 1; i < length; i++) {
            if (typeof params[data[1][i]] !== "undefined") {
                value = params[data[1][i]];
            } else {
                if (isFillEmpty === true) {
                    value = "";
                } else {
                    value = scheme["start"] + data[1][i] + scheme["end"];
                }
            }
            text += data[0][i] + value;
        }
        text += data[0][i];
        return text;
    };
    const insertFromCache = function(cache, params = {}, isFillEmpty = true, scheme = defaultScheme) {
        const data = cache;
        let text = "";
        let value = "";
        let i = 0;
        for (i = 0, length = data[0].length - 1; i < length; i++) {
            if (typeof params[data[1][i]] !== "undefined") {
                value = params[data[1][i]];
            } else {
                if (isFillEmpty === true) {
                    value = "";
                } else {
                    value = scheme["start"] + data[1][i] + scheme["end"];
                }
            }
            text += data[0][i] + value;
        }
        text += data[0][i];
        return text;
    };

    const removeNonExist = function(text, params = [], scheme = defaultScheme) {
        const newParams = {};
        for (const param of params) {
            newParams[param] = scheme["start"] + param + scheme["end"];
        }
        return insert(text, newParams, true, scheme);
    };
    const removeNonExistFromCache = function(cache, params = [], scheme = defaultScheme) {
        const newParams = {};
        for (const param of params) {
            newParams[param] = scheme["start"] + param + scheme["end"];
        }
        return insertFromCache(cache, newParams, true, scheme);
    };
    Parameter = {
        analyze,
        insert,
        insertFromCache,
        removeNonExist,
        removeNonExistFromCache
    }
};