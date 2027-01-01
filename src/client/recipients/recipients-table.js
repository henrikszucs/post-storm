import { translate } from "../common/language.js";
import { setupPager } from "../common/pager.js";
import { EMPTY_RECIPIENTS, isEmail } from "./recipients.js";

const PAGE_SIZE = 10;

const createRow = (tag, cells) => {
    const row = document.createElement("tr");
    row.append(...cells.map((cell) => {
        const element = document.createElement(tag);
        element.textContent = cell;
        return element;
    }));
    return row;
};

// The table of the recipients with its pages, returns the functions that show it.
// The given functions are called with the cells of a recipient that the user wants to edit or to delete.
export const setupTable = (edit, remove) => {
    const table = document.getElementById("recipients");
    const template = document.getElementById("recipient-tools");
    let recipients = EMPTY_RECIPIENTS;
    let page = 0;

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

    return {
        "showTable": (shown, columnNames) => {
            recipients = shown;
            // The last column has the buttons of the rows
            table.tHead.replaceChildren(createRow("th", [...columnNames, ""]));
            showPage(page);
        },
        // The page with this row is the next one that is shown
        "turnTo": (index) => {
            page = Math.floor(index / PAGE_SIZE);
        },
        // New recipients are at the end of the shown page
        "showEnd": () => table.tBodies[0].lastElementChild.scrollIntoView({ "block": "nearest" })
    };
};
