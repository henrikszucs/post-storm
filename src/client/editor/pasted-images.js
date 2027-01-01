import { findRtfImages, readImage, registerImage } from "../letter/images.js";
import { SANITIZER, trimPage } from "./pasted.js";

// An image that is in the text itself, or a file of Word
const TAKEN_IMAGE = /<img\b[^>]*\ssrc="?(?:data|file):/i;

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
