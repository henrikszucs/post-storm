import { createImage, findRtfImages, parseText, readImage, registerImage } from "./images.js";

// These have no text for a message, and some of them would load something
const SANITIZER = { "removeElements": ["audio", "button", "input", "math", "picture", "select", "svg", "textarea", "video"] };

// An image that is in the text itself, or a file of Word
const TAKEN_IMAGE = /<img\b[^>]*\ssrc="?(?:data|file):/i;

// The sizes of the toolbar, everything between small and large is a normal text
const getSize = (pixels) => {
    if (pixels <= 12) {
        return "12px";
    }
    if (pixels < 18) {
        return null;
    }
    return pixels < 24 ? "20px" : "28px";
};

const canvas = new OffscreenCanvas(1, 1).getContext("2d", { "willReadFrequently": true });

// Black, white and grey belong to the page where the text comes from, so only the real colors are kept
const getColor = (color) => {
    for (const layer of ["#fff", color]) {
        canvas.fillStyle = layer;
        canvas.fillRect(0, 0, 1, 1);
    }
    const [red, green, blue] = canvas.getImageData(0, 0, 1, 1).data;
    const isGrey = Math.max(red, green, blue) - Math.min(red, green, blue) < 24;
    return isGrey ? null : `rgb(${red}, ${green}, ${blue})`;
};

// Windows puts what was copied into a whole page, but the spaces around it are not a part of the text
const trimPage = (html) => html.replace(/^.*?<!--StartFragment-->|<!--EndFragment-->.*$/gis, (part) => part.replace(/>\s+/g, ">"));

export const hasTakenImages = (html) => TAKEN_IMAGE.test(html);

const readDataUrl = (url) => {
    const [, type, bytes] = /^data:([^;,]+)[^,]*;base64,(.*)$/s.exec(url);
    return new Blob([Uint8Array.fromBase64(decodeURIComponent(bytes))], { "type": type });
};

// Takes over the images that a copied text has with itself, returns the text with their new addresses.
// The others are only addresses in it, those are left out later.
export const takeImages = async (html, rtf) => {
    const page = Document.parseHTML(trimPage(html), { "sanitizer": SANITIZER });
    // Word only writes the places of its files into this format, but the same images are in the other one
    const places = Array.from(page.images).filter(({ src }) => src.startsWith("file:"));
    const rtfImages = findRtfImages(rtf);
    const getFile = (element) => {
        if (element.src.startsWith("data:")) {
            return readDataUrl(element.src);
        }
        const rtfImage = rtfImages[places.indexOf(element)];
        return rtfImage === undefined || places.length !== rtfImages.length
            ? null
            : new Blob([Uint8Array.fromHex(rtfImage["bytes"])], { "type": rtfImage["type"] });
    };

    await Promise.all(Array.from(page.images, async (element) => {
        try {
            const file = getFile(element);
            const image = file && await readImage(file);
            // A web page can have an empty point until the real image is loaded
            if (image?.["width"] > 1) {
                element.src = registerImage(image);
                if (!element.hasAttribute("width")) {
                    element.width = image["width"];
                }
            }
        } catch (error) {
            // The user is told that it is left out when the text gets into the message
            console.error(error);
        }
    }));
    return page.documentElement.innerHTML;
};

const createSpan = (name, style) => {
    const span = document.createElement("span");
    span.className = name;
    span.style.cssText = style;
    return span;
};

// Rebuilds a pasted text from the formats of the toolbar, so everything in a message can be changed
// and has none of the things that a mail program would show in another way
export const readPasted = (html) => {
    const result = document.createDocumentFragment();
    // Only the browser knows how the styles look, so the text gets into the page for a moment, but it is not shown
    const host = document.createElement("div");
    host.style.cssText = "all: initial; display: none; font-size: 16px";
    const page = host.attachShadow({ "mode": "open" });
    page.append(parseText(trimPage(html), SANITIZER));
    document.body.append(host);

    // The next text gets into this line, or into a new one when it is null
    let line = null;
    // The last text of the line and its formats
    let last = null;
    let needsBreak = false;
    let hasMargin = false;
    let isAfterImage = false;
    let startsWithSpace = false;

    const endLine = () => {
        line = null;
        last = null;
        needsBreak = false;
    };

    const getLine = (list, style) => {
        if (needsBreak) {
            line.append(document.createElement("br"));
            last = null;
            needsBreak = false;
        }
        if (line === null) {
            if (list === null && hasMargin && result.lastChild?.nodeName === "DIV") {
                const space = document.createElement("div");
                space.append(document.createElement("br"));
                result.append(space);
            }
            line = document.createElement(list === null ? "div" : "li");
            const [align] = style.textAlign.match(/center|right/) ?? [];
            if (align !== undefined) {
                line.className = `align-${align}`;
                line.style.textAlign = align;
            }
            (list ?? result).append(line);
            hasMargin = false;
        }
        return line;
    };

    const addText = (data, style, context) => {
        const { list, link, highlight, underline, strikethrough, script } = context;
        const color = link === null ? getColor(style.color) : null;
        const size = getSize(parseFloat(style.fontSize));
        const formats = [
            link !== null && Object.assign(document.createElement("a"), { "href": link }),
            highlight !== null && createSpan("highlight", `background-color: ${highlight}`),
            color !== null && createSpan("color", `color: ${color}`),
            size !== null && createSpan("size", `font-size: ${size}`),
            Number(style.fontWeight) >= 600 && document.createElement("b"),
            style.fontStyle !== "normal" && document.createElement("i"),
            underline && link === null && document.createElement("u"),
            strikethrough && document.createElement("s"),
            script !== null && document.createElement(script)
        ].filter(Boolean);
        const key = formats.map((format) => format.outerHTML).join("");
        const target = getLine(list, style);
        isAfterImage = false;
        // A text with the same formats continues the last one
        if (last?.["key"] === key) {
            last["text"].appendData(data);
            return;
        }
        last = { "key": key, "text": new Text(data) };
        target.append(formats.reduceRight((content, format) => {
            format.append(content);
            return format;
        }, last["text"]));
    };

    const addImage = (element, style, { list, link }) => {
        // It keeps its size, but a part of a page is not a size in a message
        const image = createImage(element.src, style.width.endsWith("px") ? parseFloat(style.width) : undefined);
        const target = getLine(list, style);
        if (link === null) {
            target.append(image);
        } else {
            const anchor = Object.assign(document.createElement("a"), { "href": link });
            anchor.append(image);
            target.append(anchor);
        }
        last = null;
        isAfterImage = true;
    };

    const addBreak = (style, { list }) => {
        getLine(list, style).append(document.createElement("br"));
        last = null;
    };

    const readText = ({ data }, style, context) => {
        if (style.whiteSpaceCollapse !== "collapse") {
            for (const [index, part] of data.split("\n").entries()) {
                if (index > 0) {
                    addBreak(style, context);
                }
                if (part !== "") {
                    addText(part.replace(/ (?= )/g, "\u00A0"), style, context);
                }
            }
            return;
        }
        const isAfterSpace = line === null || !isAfterImage && / $/.test(line.textContent) || line.lastChild?.nodeName === "BR";
        const text = data.replace(/[ \t\r\n]+/g, " ").replace(/^ /, isAfterSpace ? "" : " ");
        startsWithSpace ||= line === null && /^[ \t\r\n]/.test(data);
        if (text !== "") {
            addText(text, style, context);
        }
    };

    const readElement = (element, context) => {
        const isLink = /^(?:https?|mailto|tel):$/.test(element.protocol);
        if (element.nodeName === "A" && !isLink) {
            // It would also look like a link
            element.removeAttribute("href");
        }
        const style = getComputedStyle(element);
        const { display, textDecorationLine, verticalAlign } = style;
        if (display === "none") {
            return;
        }
        if (element.nodeName === "BR") {
            addBreak(style, context);
            return;
        }
        if (element.nodeName === "IMG") {
            addImage(element, style, context);
            return;
        }
        const isList = element.nodeName === "UL" || element.nodeName === "OL";
        const isCell = display === "table-cell";
        const isBlock = isList || !isCell && !/^(?:inline|contents|ruby)/.test(display);
        const inner = {
            "list": isList ? document.createElement(element.nodeName) : context["list"],
            "link": isLink ? element.href : context["link"],
            // The background of a whole box is not a highlighted text
            "highlight": isBlock || isCell ? null : getColor(style.backgroundColor) ?? context["highlight"],
            "underline": context["underline"] || textDecorationLine.includes("underline"),
            "strikethrough": context["strikethrough"] || textDecorationLine.includes("line-through"),
            // A power would become another number without it
            "script": /^SU[BP]$/.exec(element.nodeName)?.[0] ?? { "sub": "SUB", "super": "SUP" }[verticalAlign] ?? context["script"]
        };
        if (isCell && line !== null) {
            addText(" ", style, context);
        }
        // More paragraphs in an item of a list stay together
        const isInItem = !isList && context["list"] !== null && element.nodeName !== "LI";
        const separate = () => {
            if (isBlock && isInItem) {
                needsBreak = line !== null;
            } else if (isBlock) {
                endLine();
            }
        };
        separate();
        hasMargin ||= isBlock && parseFloat(style.marginBlockStart) > 4;
        if (isList) {
            (context["list"] ?? result).append(inner["list"]);
        }
        readNodes(element, style, inner);
        separate();
        hasMargin ||= isBlock && parseFloat(style.marginBlockEnd) > 4;
        if (isList && !inner["list"].hasChildNodes()) {
            inner["list"].remove();
        }
    };

    const readNodes = (parent, style, context) => {
        for (const node of parent.childNodes) {
            if (node instanceof Text) {
                readText(node, style, context);
            } else if (node instanceof HTMLElement) {
                readElement(node, context);
            }
        }
    };

    readNodes(page, getComputedStyle(host), { "list": null, "link": null, "highlight": null, "underline": false, "strikethrough": false, "script": null });
    host.remove();
    // A few words continue the line where they are pasted
    if (result.childNodes.length === 1 && line === result.firstChild) {
        result.replaceChildren(...(startsWithSpace ? [" "] : []), ...line.childNodes);
    }
    return result;
};
