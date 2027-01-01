import { getTable, write } from "../common/database.js";
import idb from "../libs/easy-idb/idb.min.js";
import { packImages, unpackImages } from "./images.js";

const TABLES = ["letters", "images"];

// The message of a job, its text is HTML
export const EMPTY_LETTER = { "subject": "", "html": "", "priority": "normal" };

// The names of the images that are already stored for the jobs
const storedImages = new Map();

const getNames = (images) => images.map(({ id }) => id).sort().join();

export const saveLetter = async (jobId, letter) => {
    const { html, images } = packImages(letter["html"]);
    const names = getNames(images);
    // They can be big, so they are not written again while the user is typing
    const hasNewImages = storedImages.get(jobId) !== names;
    await write(TABLES, (letterTable, imageTable) => Promise.all([
        idb.RowSet(letterTable, [[jobId, { ...letter, "html": html }]]),
        hasNewImages && idb.RowSet(imageTable, [[jobId, images]])
    ]));
    storedImages.set(jobId, names);
};

export const loadLetter = async (jobId) => {
    const [[stored], [images = []]] = await Promise.all(TABLES.map((table) => idb.RowGet(getTable(table), [jobId])));
    storedImages.set(jobId, getNames(images));
    // The messages of the earlier versions had no priority
    const letter = { ...EMPTY_LETTER, ...stored };
    return { ...letter, "html": unpackImages(letter["html"], images) };
};
