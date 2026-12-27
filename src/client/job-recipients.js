import { decode } from "./csv.js";
import { text, translate } from "./language.js";
import { confirmAction, showError, showMessage } from "./messages.js";
import { setupPager } from "./pager.js";
import { editRecipient } from "./recipient-form.js";
import { setupRecipientsText } from "./recipients-text.js";
import { EMPTY_RECIPIENTS, findDuplicates, findInvalid, isEmail, loadRecipients, readRecipients, saveRecipients } from "./recipients.js";

const PAGE_SIZE = 10;
// So many addresses are listed before they are deleted
const MAX_LISTED = 10;

// The step of a job where its recipients are loaded, returns the function that shows them.
// The other steps get the recipients every time when they change.
export const setupRecipients = (onChange) => {
    const step = document.getElementById("job-recipients");
    const addButton = document.getElementById("recipient-add");
    const file = document.getElementById("recipients-file");
    const emailColumn = document.getElementById("recipients-email");
    const hasHeader = document.getElementById("recipients-header");
    const table = document.getElementById("recipients");
    const template = document.getElementById("recipient-tools");
    const filters = [{
        "button": document.getElementById("recipients-clean"),
        "find": findInvalid,
        "title": "recipients-clean",
        "question": "recipients-clean-question"
    }, {
        "button": document.getElementById("recipients-deduplicate"),
        "find": findDuplicates,
        "title": "recipients-deduplicate",
        "question": "recipients-deduplicate-question"
    }];
    let jobId = null;
    let recipients = EMPTY_RECIPIENTS;
    let page = 0;

    const getColumnNames = ({ header, rows }) => (header ?? rows[0] ?? []).map((cell, column) => (
        header !== null && cell !== "" ? cell : text("recipients-column").replace("%", column + 1)
    ));

    const createRow = (tag, cells) => {
        const row = document.createElement("tr");
        row.append(...cells.map((cell) => {
            const element = document.createElement(tag);
            element.textContent = cell;
            return element;
        }));
        return row;
    };

    const showPage = (wantedPage) => {
        const { rows } = recipients;
        // The last page can disappear when its rows are deleted
        page = Math.max(0, Math.min(wantedPage, Math.ceil(rows.length / PAGE_SIZE) - 1));
        const shown = rows.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
        table.tBodies[0].replaceChildren(...shown.map((cells) => {
            const row = createRow("td", cells);
            row.classList.toggle("error-text", !isEmail(cells[recipients["emailColumn"]]));
            const tools = template.content.cloneNode(true);
            tools.querySelector("[name=edit]").addEventListener("click", () => edit(cells));
            tools.querySelector("[name=delete]").addEventListener("click", () => remove(cells));
            translate(tools);
            row.append(tools);
            return row;
        }));
        showPager(page, PAGE_SIZE, rows.length);
    };
    const showPager = setupPager(document.getElementById("recipients-pages"), showPage);

    const show = () => {
        const names = getColumnNames(recipients);
        step.classList.toggle("empty", names.length === 0);
        emailColumn.replaceChildren(...names.map((name, column) => new Option(name, column)));
        emailColumn.value = recipients["emailColumn"];
        hasHeader.checked = recipients["header"] !== null;
        // The last column has the buttons of the rows
        table.tHead.replaceChildren(createRow("th", [...names, ""]));
        for (const { button, find } of filters) {
            const { length } = find(recipients);
            button.disabled = length === 0;
            button.querySelector(".count").textContent = length === 0 ? "" : `(${length})`;
        }
        showPage(page);
        onChange(recipients);
    };

    const change = async (changes) => {
        recipients = { ...recipients, ...changes };
        show();
        try {
            await saveRecipients(jobId, recipients);
        } catch (error) {
            showError(text("error-save-recipients"), error);
        }
    };

    const edit = async (cells) => {
        const edited = await editRecipient("recipient-edit", getColumnNames(recipients), recipients["emailColumn"], cells);
        if (edited !== null) {
            change({ "rows": recipients["rows"].map((row) => row === cells ? edited : row), "isEdited": true });
        }
    };

    const remove = async (cells) => {
        const name = cells[recipients["emailColumn"]] || cells.filter(Boolean).join(", ");
        if (await confirmAction("recipient-delete", "recipient-delete-question", name)) {
            change({ "rows": recipients["rows"].filter((row) => row !== cells), "isEdited": true });
        }
    };

    // Shows another list, returns whether the user agreed with it.
    // A file can be read again, but a pasted text and what was done by hand would be lost.
    const replace = async (title, name, loaded) => {
        const isAccepted = !recipients["isEdited"] || recipients["rows"].length === 0
            || await confirmAction(title, "recipients-replace-question", name, "replace");
        if (isAccepted) {
            page = 0;
            change(loaded);
        }
        return isAccepted;
    };
    const openText = setupRecipientsText((loaded) => {
        const count = `${loaded["rows"].length} ${text("recipients-count")}`;
        return replace("recipients-text", count, { ...loaded, "isEdited": true });
    });

    addButton.addEventListener("click", async () => {
        // The first recipient of an empty list also gives the columns
        const { header, emailColumn, rows } = getColumnNames(recipients).length > 0 ? recipients : {
            "header": [text("recipient-name"), text("recipient-email")],
            "emailColumn": 1,
            "rows": []
        };
        const names = getColumnNames({ "header": header, "rows": rows });
        const added = await editRecipient("recipient-new", names, emailColumn, names.map(() => ""));
        if (added !== null) {
            // It is at the end of the last page
            page = Infinity;
            change({ "header": header, "emailColumn": emailColumn, "rows": [...rows, added], "isEdited": true });
            table.tBodies[0].lastElementChild.scrollIntoView({ "block": "nearest" });
        }
    });
    document.getElementById("recipients-paste").addEventListener("click", openText);
    file.addEventListener("change", async () => {
        const openedFor = jobId;
        const [opened] = file.files;
        try {
            const loaded = readRecipients(decode(new Uint8Array(await opened.arrayBuffer())));
            if (loaded === null) {
                showMessage(text("error-no-email"));
            } else if (openedFor === jobId) {
                // Another job can be opened while a big file is read
                await replace("recipients-open", opened.name, { ...loaded, "isEdited": false });
            }
        } catch (error) {
            showError(text("error-open-file"), error);
        }
        // The same file can be opened again after it was changed
        file.value = "";
    });
    emailColumn.addEventListener("change", () => change({ "emailColumn": Number(emailColumn.value) }));
    hasHeader.addEventListener("change", () => {
        const { header, rows } = recipients;
        change(hasHeader.checked ? { "header": rows[0], "rows": rows.slice(1) } : { "header": null, "rows": [header, ...rows] });
    });
    for (const { button, find, title, question } of filters) {
        button.addEventListener("click", async () => {
            const found = find(recipients);
            const emails = found.map((row) => row[recipients["emailColumn"]]).filter(Boolean);
            const listed = emails.length > MAX_LISTED ? [...emails.slice(0, MAX_LISTED), "…"] : emails;
            const count = `${found.length} ${text("recipients-count")}`;
            if (await confirmAction(title, question, [count, ...listed].join("\n"))) {
                const removed = new Set(found);
                await change({ "rows": recipients["rows"].filter((row) => !removed.has(row)) });
            }
        });
    }
    // The names of the columns are in the language that can be changed there
    document.getElementById("settings").addEventListener("close", show);

    return async (job) => {
        jobId = job["id"];
        recipients = EMPTY_RECIPIENTS;
        page = 0;
        // A new recipient would replace the list that is not loaded yet
        step.inert = true;
        show();
        try {
            const loaded = await loadRecipients(job["id"]);
            // Another job can be opened while a long list is loaded
            if (jobId === job["id"]) {
                recipients = loaded;
                step.inert = false;
                show();
            }
        } catch (error) {
            showError(text("error-load-recipients"), error);
        }
    };
};
