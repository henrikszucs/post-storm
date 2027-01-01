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
export const getColor = (color) => {
    for (const layer of ["#fff", color]) {
        canvas.fillStyle = layer;
        canvas.fillRect(0, 0, 1, 1);
    }
    const [red, green, blue] = canvas.getImageData(0, 0, 1, 1).data;
    const isGrey = Math.max(red, green, blue) - Math.min(red, green, blue) < 24;
    return isGrey ? null : `rgb(${red}, ${green}, ${blue})`;
};

const createSpan = (name, style) => {
    const span = document.createElement("span");
    span.className = name;
    span.style.cssText = style;
    return span;
};

// The formats of the toolbar that a text needs to look the same, each of them is an element in the previous one
export const createFormats = (style, { link, highlight, underline, strikethrough, script }) => {
    const color = link === null ? getColor(style.color) : null;
    const size = getSize(parseFloat(style.fontSize));
    return [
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
};
