import { isWriting, openDatabase } from "./common/database.js";
import { setText, text } from "./common/language.js";
import { openDialog, showError } from "./common/messages.js";
import { setupJobList } from "./jobs/job-list.js";
import { setupJobPage } from "./jobs/job-page.js";
import { prepareLetter } from "./letter/letter-filling.js";
import { setupSending } from "./sending/sending.js";
import { setupAppearance } from "./settings/appearance.js";
import { setupConnections } from "./settings/connections.js";
import { DEFAULT_SETTINGS, loadSettings } from "./settings/settings.js";

// Quitting stops the sending, so the user has to agree to it first
const setupQuit = (sending) => {
    const dialog = document.getElementById("quit");
    electron.onQuit(async () => {
        if (dialog.open || await openDialog(dialog) !== "yes") {
            return;
        }
        // A message with big attachments can take long
        setText(dialog.querySelector("p"), "sending-stopping");
        dialog.querySelector("form").hidden = true;
        dialog.showModal();
        await sending["halt"]();
        await electron.quit();
    });
};

const start = async () => {
    let settings = DEFAULT_SETTINGS;
    try {
        await openDatabase();
        settings = await loadSettings();
    } catch (error) {
        showError(text("error-load"), error);
    }
    setupConnections(settings, await electron.getProviderPorts());
    await setupAppearance(settings);
    const sending = setupSending(settings, prepareLetter);
    sending["listen"]((id, error) => {
        if (error !== undefined) {
            showError(text("error-sending"), error);
        }
    });
    document.getElementById("settings").addEventListener("close", sending["update"]);
    setupQuit(sending);
    const openJob = setupJobPage(settings, sending, () => showJobs());
    const showJobs = setupJobList(sending, openJob);
    await showJobs();
    document.getElementById("version").textContent = await electron.getVersion();
    // The window does not have to wait for this
    sending["resume"]();
};

// Closing would stop what is still being written, so the window only closes after that
addEventListener("beforeunload", (event) => {
    if (isWriting()) {
        event.preventDefault();
        setTimeout(() => close(), 50);
    }
});

// The window is hidden until then
start().finally(() => electron.ready());
