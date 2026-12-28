// A usual message is so wide, so a bigger image is not shown wider at first
const SHOWN_WIDTH = 600;
// The double of it is sharp on every screen
const MAX_WIDTH = 2 * SHOWN_WIDTH;
// The browser cannot draw a longer one
const MAX_HEIGHT = 16384;

// Word only writes the places of its own files into a copied text, but the images are also in the RTF format of that
const RTF_IMAGE = /\\(png|jpeg)blip([^{}]*)(?:\{[^{}]*\}([^{}]*))?\}/g;

// The images that were in a message since the program started. The text of the editor has them by their address.
// They stay here after they are deleted, because an undo or the clipboard can bring them back.
const images = new Map();
const urls = new Map();

export const isImage = (url) => images.has(url);

// Returns the address of an image, from now on the text can have it
export const registerImage = (image) => {
    const { id, data } = image;
    if (!urls.has(id)) {
        urls.set(id, URL.createObjectURL(data));
        images.set(urls.get(id), image);
    }
    return urls.get(id);
};

// Cuts the images from a text. It has them by their names then, as it is stored and as an email refers to its own files.
export const packImages = (html) => {
    const used = new Set();
    const packed = html.replace(/"(blob:[^"]+)"/g, (match, url) => {
        const image = images.get(url);
        if (image === undefined) {
            return match;
        }
        used.add(image);
        return `"cid:${image["id"]}"`;
    });
    return { "html": packed, "images": Array.from(used) };
};

// Puts the stored images back into the text
export const unpackImages = (html, stored) => {
    const addresses = new Map(stored.map((image) => [`"cid:${image["id"]}"`, registerImage(image)]));
    return html.replace(/"cid:[^"]+"/g, (match) => addresses.has(match) ? `"${addresses.get(match)}"` : match);
};

// Some mail programs only know one of these widths
export const setImageWidth = (element, width) => {
    element.width = width;
    element.style.width = `${width}px`;
};

export const createImage = (url, width = images.get(url)["width"]) => {
    const element = document.createElement("img");
    element.src = url;
    element.alt = "";
    setImageWidth(element, Math.min(Math.round(width), SHOWN_WIDTH));
    element.style.maxWidth = "100%";
    element.style.height = "auto";
    return element;
};

// Every recipient gets the image, so it should not be bigger than needed and it should have a format that every
// mail program knows. The place where a photo was taken is also lost this way.
const draw = async (element, maxScale) => {
    const { naturalWidth, naturalHeight } = element;
    const scale = Math.min(maxScale, MAX_WIDTH / naturalWidth, MAX_HEIGHT / naturalHeight);
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(naturalWidth * scale)), Math.max(1, Math.round(naturalHeight * scale)));
    const context = canvas.getContext("2d");
    context.imageSmoothingQuality = "high";
    context.drawImage(element, 0, 0, canvas.width, canvas.height);

    const pixels = new Uint32Array(context.getImageData(0, 0, canvas.width, canvas.height).data.buffer);
    const png = await canvas.convertToBlob();
    if (pixels.some((pixel) => pixel < 0xFF000000)) {
        // Only this can be transparent
        return png;
    }
    const jpeg = await canvas.convertToBlob({ "type": "image/jpeg", "quality": .85 });
    // A photo is much smaller this way, but the letters and lines of a drawing would be blurred
    return jpeg.size * 3 < png.size ? jpeg : png;
};

// Reads an image from a file and makes it ready to be sent
export const readImage = async (file) => {
    const isVector = file.type === "image/svg+xml";
    const element = new Image();
    // The browser does not let a drawing with HTML in it be read again when it has the address of a file
    element.src = isVector
        ? `data:${file.type};base64,${new Uint8Array(await file.arrayBuffer()).toBase64()}`
        : URL.createObjectURL(file);
    try {
        await element.decode();
        return {
            "id": crypto.randomUUID(),
            // An animation would stop when it is drawn. The file can be changed later, so only its content is kept.
            "data": file.type === "image/gif"
                ? new Blob([await file.arrayBuffer()], { "type": file.type })
                // A vector image is sharp in every size
                : await draw(element, isVector ? Infinity : 1),
            "width": Math.min(element.naturalWidth, SHOWN_WIDTH)
        };
    } finally {
        URL.revokeObjectURL(element.src);
    }
};

// Finds the images in the RTF format of a text, their bytes are hexadecimal numbers
export const findRtfImages = (rtf) => Array.from(rtf.matchAll(RTF_IMAGE), ([, type, start, end = start]) => ({
    "type": `image/${type}`,
    "bytes": end.replace(/\\[a-z]+-?\d* ?|\s/g, "")
}));

// Reads a text without the images that are not from here, so nothing is loaded from outside
export const parseText = (html, sanitizer) => {
    // Nothing is loaded in a document that is not shown
    const holder = document.implementation.createHTMLDocument().createElement("div");
    holder.setHTML(html, { "sanitizer": sanitizer });
    for (const element of holder.querySelectorAll("img")) {
        if (!isImage(element.src)) {
            element.remove();
        }
    }
    const range = holder.ownerDocument.createRange();
    range.selectNodeContents(holder);
    return document.adoptNode(range.extractContents());
};
