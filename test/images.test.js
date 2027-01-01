"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");

const create = (id) => ({ "id": id, "data": new Blob([id], { "type": "image/png" }), "width": 100 });

test("the images of a text are replaced by their names and back", async () => {
    const { isImage, packImages, registerImage, unpackImages } = await import("../src/client/letter/images.js");
    const [logo, photo] = [create("logo"), create("photo")];
    const [logoUrl, photoUrl] = [registerImage(logo), registerImage(photo)];
    assert.equal(registerImage(create("logo")), logoUrl);
    assert.deepEqual([isImage(logoUrl), isImage("https://example.com/logo.png")], [true, false]);

    const html = `<div><img src="${logoUrl}" alt=""> {Name} <img src="${photoUrl}"></div><div><img src="${logoUrl}"></div>`;
    const packed = packImages(html);

    // An image that is there more than once is only sent once
    assert.deepEqual(packed["images"], [logo, photo]);
    assert.equal(packed["html"], `<div><img src="cid:logo" alt=""> {Name} <img src="cid:photo"></div><div><img src="cid:logo"></div>`);
    assert.equal(unpackImages(packed["html"], packed["images"]), html);
});

test("a text only gets the images that are known", async () => {
    const { packImages, registerImage, unpackImages } = await import("../src/client/letter/images.js");
    const logo = create("known");
    const others = `<img src="blob:app://post-storm/1"><img src="https://example.com/2.png"> "cid:3"`;

    assert.deepEqual(packImages(others), { "html": others, "images": [] });
    assert.equal(unpackImages(`<img src="cid:known"><img src="cid:lost">`, [logo]), `<img src="${registerImage(logo)}"><img src="cid:lost">`);
});

test("the images of Word are found in the RTF format of a copied text", async () => {
    const { findRtfImages } = await import("../src/client/letter/images.js");
    const id = "{\\*\\blipuid aa6340ef0be5a1dc7b2cf2e7ba1ad1f4}";
    const png = `{\\*\\shppict{\\pict{\\*\\picprop\\shplid1025{\\sp{\\sn shapeType}{\\sv 75}}}\\picscalex42\\picw8467\\pngblip\\bliptag-1436327953${id}89504e47\r\n0D0A1A0A\r\n}}`;
    // The same image for old programs
    const metafile = `{\\nonshppict{\\pict\\picw8467\\wmetafile8\\bliptag-1436327953${id}010009000003}}`;
    const jpeg = "{\\pict\\picw100\\jpegblip\\bin0 ffd8\r\nffe0}";

    assert.deepEqual(findRtfImages(`{\\rtf1\\ansi ${png}${metafile}\\par text \\par ${jpeg}}`), [
        { "type": "image/png", "bytes": "89504e470D0A1A0A" },
        { "type": "image/jpeg", "bytes": "ffd8ffe0" }
    ]);
    assert.deepEqual(findRtfImages("{\\rtf1\\ansi {\\b text}}"), []);
    assert.deepEqual(findRtfImages(""), []);
});
