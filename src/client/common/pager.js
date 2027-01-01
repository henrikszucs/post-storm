import { translate } from "./language.js";

// Fills a navigation with the buttons that turn the pages of a list, returns the function that updates them
export const setupPager = (nav, turnTo) => {
    nav.append(document.getElementById("pager").content.cloneNode(true));
    translate(nav);
    const [firstButton, previousButton, nextButton, lastButton] = nav.querySelectorAll("button");
    let page = 0;
    let lastPage = 0;

    firstButton.addEventListener("click", () => turnTo(0));
    previousButton.addEventListener("click", () => turnTo(page - 1));
    nextButton.addEventListener("click", () => turnTo(page + 1));
    lastButton.addEventListener("click", () => turnTo(lastPage));

    return (shownPage, pageSize, count) => {
        page = shownPage;
        lastPage = Math.ceil(count / pageSize) - 1;
        const first = page * pageSize + 1;
        nav.hidden = lastPage < 1;
        nav.querySelector("span").textContent = `${first}–${Math.min(first + pageSize - 1, count)} / ${count}`;
        firstButton.disabled = page === 0;
        previousButton.disabled = page === 0;
        nextButton.disabled = page >= lastPage;
        lastButton.disabled = page >= lastPage;
    };
};
