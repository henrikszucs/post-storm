import { sendMessage, takeMessage } from "./progress.js";

const HOUR = 60 * 60 * 1000;
// A server that could not be reached is tried again after this time
const RETRY_TIME = 60 * 1000;

// The connections that send the messages of the running jobs, returns the functions that start them and tell about them.
// The given functions tell whether a job has something to send now, tell the page that something happened to a job,
// and end the jobs that have nothing more to send.
export const setupSenders = (settings, running, { canSend, tell, finish }) => {
    // The ids of the connections that have something to send
    const working = new Set();
    const lastTimes = new Map();
    const errors = new Map();
    const sleeping = new Set();

    const getConnection = (id) => settings["connections"].find((connection) => connection["id"] === id);

    // A connection can be deleted in the settings, and a server can lock a user who tries a wrong password many times
    const getSenders = ({ senders }) => senders.filter((id) => getConnection(id) !== undefined && !errors.get(id)?.["isPermanent"]);

    const sleep = (time) => new Promise((resolve) => {
        const wake = () => {
            clearTimeout(timer);
            sleeping.delete(wake);
            resolve();
        };
        const timer = setTimeout(wake, time);
        sleeping.add(wake);
    });

    const sendNext = async (connection, sending) => {
        const connectionId = connection["id"];
        const error = await electron.connect(connection);
        const hadError = errors.delete(connectionId);
        if (error !== null) {
            errors.set(connectionId, { ...error, "time": performance.now() });
        }
        if (error !== null || hadError) {
            for (const { id, senders } of Array.from(running.values())) {
                if (senders.includes(connectionId)) {
                    tell(id);
                }
            }
        }
        // The job could be stopped since then, and another connection could take its last recipients
        if (error !== null || !canSend(sending)) {
            return;
        }

        const { id } = sending;
        const message = takeMessage(sending, connection);
        sending["active"]++;
        lastTimes.set(connectionId, performance.now());
        // The other jobs of the connection are before this one now
        running.delete(id);
        running.set(id, sending);
        try {
            await sendMessage(sending, connection, message);
        } finally {
            sending["active"]--;
        }
        tell(id);
    };

    const findNext = (connectionId) => running.values().find((sending) => (
        canSend(sending) && getSenders(sending).includes(connectionId)
    ));

    // Sends messages with a connection until there is nothing more for it
    const work = async (connectionId) => {
        working.add(connectionId);
        let sending = findNext(connectionId);
        while (sending !== undefined) {
            const connection = getConnection(connectionId);
            const nextTime = Math.max(
                (lastTimes.get(connectionId) ?? -Infinity) + HOUR / connection["speed"],
                (errors.get(connectionId)?.["time"] ?? -Infinity) + RETRY_TIME
            );
            const time = nextTime - performance.now();
            if (time > 0) {
                await sleep(time);
            } else {
                try {
                    await sendNext(connection, sending);
                } catch (error) {
                    // It would only be repeated with the next message
                    sending["error"] = error;
                    sending["isStopping"] = true;
                }
                await finish();
            }
            // Anything could change since then
            sending = findNext(connectionId);
        }
        working.delete(connectionId);
        electron.disconnect(connectionId);
    };

    return {
        "getSenders": getSenders,
        // The connections that wait for the time of their next message look at it again, because anything could change
        "startWorking": () => {
            for (const wake of sleeping) {
                wake();
            }
            for (const connectionId of new Set(Array.from(running.values(), getSenders).flat())) {
                if (!working.has(connectionId)) {
                    work(connectionId);
                }
            }
        },
        // These connections are tried again at once, all of them when it is not told which ones
        "forgetErrors": (ids = errors.keys()) => {
            for (const id of ids) {
                errors.delete(id);
            }
        },
        // Why the senders of a job could not sign in last time
        "getErrors": ({ senders }) => senders.filter((id) => errors.has(id) && getConnection(id) !== undefined).map((id) => ({
            "connection": getConnection(id),
            "error": errors.get(id)
        })),
        // How many recipients of a job get the message in an hour, the jobs share the connections that they both use
        "getSpeed": (job, isPersonal) => getSenders(job).map(getConnection).reduce((sum, { id, speed, batch }) => {
            const others = running.values().filter((sending) => sending["id"] !== job["id"] && sending["senders"].includes(id));
            return sum + speed * (isPersonal ? 1 : batch) / (others.toArray().length + 1);
        }, 0)
    };
};
