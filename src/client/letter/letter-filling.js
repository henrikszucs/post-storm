import { loadAttachments } from "./attachments.js";
import { packImages } from "./images.js";
import { loadLetter } from "./letters.js";
import { fillLink, fillText, findInElement, findInLinks, findPlaceholders, getNames } from "./placeholders.js";

// The text looks the same as in the editor, a mail program would use its own font
const STYLE = "font-family: Arial, Helvetica, sans-serif; font-size: 16px; line-height: 1.5";

const removeTags = (html) => html.replace(/<[^>]*>/g, "");

// The part of an address that people read
const shorten = (address) => address.replace(/^https?:\/\/|^(?:mailto|tel):([^?]*).*$/i, "$1").replace(/\/$/, "");

const formatLink = (address, label) => {
    const short = shorten(address);
    if (shorten(label) === short) {
        return label;
    }
    return `${label} (${/^https?:/i.test(address) ? address : short})`;
};

// The text of a message for the programs that do not show HTML. The browser wrote the HTML, so it has only one form.
export const toText = (html) => removeTags(html
    .replace(/\s+/g, " ")
    // The line break at the end of a block is not visible, only an empty line needs it
    .replace(/<br>(?=<\/(?:blockquote|div|li)>)/g, "")
    .replace(/<a [^>]*\bhref="([^"]*)"[^>]*>(.*?)<\/a>/g, (link, address, content) => formatLink(address, removeTags(content)))
    .replace(/<li\b[^>]*>(?:<div\b[^>]*>)?/g, "\n- ")
    .replace(/<(?:blockquote|br|div)\b[^>]*>/g, "\n"))
    .replace(/&nbsp;/g, " ")
    .replace(/&quot;/g, "\"")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .trim();

// Puts an element in the place of a placeholder, which gets the value of the column
const mark = ({ column, range }) => {
    const place = new Range();
    place.setStart(range.startContainer, range.startOffset);
    place.setEnd(range.endContainer, range.endOffset);
    place.deleteContents();
    const element = document.createElement("data");
    element.value = column;
    place.insertNode(element);
};

const createLines = (value) => value.trim().split(/\r?\n/).flatMap((line, index) => (
    index === 0 ? [line] : [document.createElement("br"), line]
));

// Loads the message of a job as it is sent to the given recipients
export const prepareLetter = async (jobId, recipients) => {
    const [letter, attachments] = await Promise.all([loadLetter(jobId), loadAttachments(jobId)]);
    const { html, images } = packImages(letter["html"]);
    const { subject, priority } = letter;
    const names = getNames(recipients);
    // Nothing is loaded in a document that is not shown
    const root = document.implementation.createHTMLDocument().createElement("div");
    root.innerHTML = html;
    const hasContent = root.textContent.trim() !== "" || images.length + attachments.length > 0;
    const inText = findInElement(root, names);
    const placeholders = [...findPlaceholders(subject, names), ...inText, ...findInLinks(root, names)];
    const wrong = placeholders.filter(({ column }) => column === -1).map((placeholder) => placeholder["text"]);
    // From the last one, so the places of the others do not change
    for (const placeholder of inText.toReversed()) {
        if (placeholder["column"] !== -1) {
            mark(placeholder);
        }
    }

    return {
        "isEmpty": subject.trim() === "" || !hasContent,
        // Without placeholders everybody gets the same message
        "isPersonal": placeholders.length > 0,
        // Without recipients it is not known which ones are wrong
        "wrong": names.length === 0 ? [] : Array.from(new Set(wrong)),
        "priority": priority,
        "loadFiles": () => Promise.all([...images, ...attachments].map(async ({ id, name, data }) => ({
            // The text refers to an image with this
            "id": id,
            "name": name,
            "type": data.type,
            "content": await data.arrayBuffer()
        }))),
        // Writes the message for a recipient
        "fill": (cells) => {
            const filled = root.cloneNode(true);
            for (const element of filled.querySelectorAll("data")) {
                element.replaceWith(...createLines(cells[element.value]));
            }
            for (const link of filled.querySelectorAll("a[href]")) {
                const address = fillLink(link.getAttribute("href"), names, cells);
                if (address === null) {
                    link.removeAttribute("href");
                } else {
                    link.setAttribute("href", address);
                }
            }
            const content = filled.innerHTML;
            return {
                "subject": fillText(subject, names, cells).trim(),
                "html": `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body><div style="${STYLE}">${content}</div></body></html>`,
                "text": toText(content)
            };
        }
    };
};
