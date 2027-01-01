import { text } from "../common/language.js";
import { showError } from "../common/messages.js";
import { createImage, packImages, readImage, registerImage, setImageWidth } from "../letter/images.js";
import { hasTakenImages, takeImages } from "./pasted-images.js";

// The browser can show these, the other types can only be attached
const IMAGE_TYPE = /^image\/(?:avif|bmp|gif|jpeg|png|svg\+xml|webp)$/;

const MIN_WIDTH = 16;

// The images that are pasted or dropped. The cells of Excel or a part of a web page can also have
// an image of themselves, but then the text is wanted.
const findFiles = (data) => {
    const files = Array.from(data.files);
    const html = data.getData("text/html");
    const content = html === "" ? data.getData("text/plain") : Document.parseHTML(html).body.textContent;
    return content.trim() === "" && files.every(({ type }) => IMAGE_TYPE.test(type)) ? files : [];
};

// Shows a frame around the image that is selected in the text, its corners change the size of that.
// The editor has its own one, but that would be a part of the text and it does not let the user type.
// Returns the function that finds this image.
const setupFrame = (editor, root) => {
    const frame = document.getElementById("letter-frame");
    let image = null;

    const findSelected = () => {
        const range = editor.getSelection();
        if (range.collapsed || range.toString() !== "" || document.activeElement !== root) {
            return null;
        }
        const [selected, ...others] = Array.from(root.querySelectorAll("img")).filter((element) => range.intersectsNode(element));
        return selected === undefined || others.length > 0 ? null : selected;
    };

    const show = () => {
        image = findSelected();
        frame.hidden = image === null;
        if (image !== null) {
            const { offsetLeft, offsetTop, offsetWidth, offsetHeight } = image;
            frame.style.left = `${offsetLeft}px`;
            frame.style.top = `${offsetTop}px`;
            frame.style.width = `${offsetWidth}px`;
            frame.style.height = `${offsetHeight}px`;
        }
    };

    document.addEventListener("selectionchange", show);
    editor.addEventListener("input", show);
    new ResizeObserver(show).observe(root);
    // The browser would only move the cursor next to it
    root.addEventListener("click", (event) => {
        if (event.target.nodeName === "IMG") {
            event.stopPropagation();
            const range = document.createRange();
            range.selectNode(event.target);
            editor.setSelection(range);
        }
    });

    frame.addEventListener("pointerdown", (event) => {
        const { target, clientX, pointerId } = event;
        const { left, width } = frame.getBoundingClientRect();
        // The image grows in both directions when it is in the middle
        const speed = getComputedStyle(image).textAlign === "center" ? 2 : 1;
        const direction = clientX < left + width / 2 ? -speed : speed;
        const resize = (moved) => {
            setImageWidth(image, Math.max(MIN_WIDTH, Math.round(width + (moved.clientX - clientX) * direction)));
            // It is not wider than the text
            setImageWidth(image, image.offsetWidth);
            show();
        };
        // The new size can be undone
        editor.saveUndoState();
        target.setPointerCapture(pointerId);
        target.addEventListener("pointermove", resize);
        target.addEventListener("lostpointercapture", () => target.removeEventListener("pointermove", resize), { "once": true });
    });
    return findSelected;
};

// The images in the text of the message, returns the functions that the editor needs for them.
// The given function tells whether there is enough place for the images in the message.
export const setupImages = (editor, root, hasPlace) => {
    const { parentElement } = root;
    const file = document.getElementById("letter-file");
    // Another message can be opened while an image is read
    let shown = 0;
    const findSelected = setupFrame(editor, root);

    const insertFiles = async (files) => {
        const before = shown;
        const images = [];
        for (const item of files) {
            try {
                images.push(await readImage(item));
            } catch (error) {
                showError(text("error-image").replace("%", item.name), error);
            }
        }
        if (shown === before && images.length > 0 && hasPlace([...packImages(editor.getHTML())["images"], ...images])) {
            editor.insertHTML(images.map((image) => createImage(registerImage(image)).outerHTML).join(" "));
            editor.focus();
        }
    };

    const insertText = async (html, rtf) => {
        const before = shown;
        const taken = await takeImages(html, rtf);
        if (shown === before) {
            editor.insertHTML(taken, true);
        }
    };

    const moveCursor = ({ clientX, clientY }) => {
        const place = document.caretPositionFromPoint(clientX, clientY);
        if (root.contains(place?.offsetNode)) {
            const range = document.createRange();
            range.setStart(place.offsetNode, place.offset);
            editor.setSelection(range);
        }
    };

    file.addEventListener("change", () => {
        insertFiles(Array.from(file.files));
        // The same file can be inserted again
        file.value = "";
    });
    // The editor only knows texts, so the images are taken before it gets the event
    parentElement.addEventListener("paste", (event) => {
        const { clipboardData, target } = event;
        const html = clipboardData.getData("text/html");
        const files = findFiles(clipboardData);
        if (!root.contains(target) || files.length === 0 && !hasTakenImages(html)) {
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        if (files.length > 0) {
            insertFiles(files);
        } else {
            insertText(html, clipboardData.getData("text/rtf"));
        }
    }, true);
    parentElement.addEventListener("drop", (event) => {
        const files = findFiles(event.dataTransfer);
        if (root.contains(event.target) && files.length > 0) {
            event.preventDefault();
            event.stopPropagation();
            moveCursor(event);
            insertFiles(files);
        }
    }, true);
    // A moved image would also be a file, that could be attached
    root.addEventListener("dragstart", ({ target, dataTransfer: { items } }) => {
        for (let index = items.length - 1; target.nodeName === "IMG" && index >= 0; index--) {
            if (items[index].type !== "text/html") {
                items.remove(index);
            }
        }
    });

    return {
        "choose": () => file.click(),
        "findSelected": findSelected,
        "forget": () => {
            shown++;
        },
        "hasPlaceFor": (html) => hasPlace(packImages(editor.getHTML() + html)["images"])
    };
};
