// Of a text with the normal size
const LINE_HEIGHT = 24;

export const getElement = (node) => node instanceof Text ? node.parentElement : node;

const getCursorPlace = (editor) => {
    const range = editor.getSelection();
    if (range.getClientRects().length > 0) {
        return range.getBoundingClientRect();
    }
    // In an empty line and next to an image there is only an element, the cursor is at the bottom of that
    const { startContainer, startOffset } = range;
    const { bottom } = getElement(startContainer.childNodes[Math.max(0, startOffset - 1)] ?? startContainer).getBoundingClientRect();
    return { "top": bottom - LINE_HEIGHT, "bottom": bottom };
};

// The browser scrolls to the cursor when it moves that, but not when the editor does
export const followCursor = (editor) => {
    const { top, bottom } = getCursorPlace(editor);
    const { scrollPaddingTop, scrollPaddingBottom } = getComputedStyle(document.documentElement);
    const above = Math.min(0, top - parseFloat(scrollPaddingTop));
    const below = Math.max(0, bottom + parseFloat(scrollPaddingBottom) - innerHeight);
    scrollBy(0, above || below);
};
