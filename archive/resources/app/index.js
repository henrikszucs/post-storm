"use strict";
const {ipcRenderer} = require("electron");
const path = require("path");
const { readFile } = require("node:fs/promises");

const {type, EOL} = require("os");
const { eventNames } = require("process");
const { escape } = require("querystring");
const { copyFileSync } = require("fs");

const encrypt = async function(str) {
    return await ipcRenderer.invoke("api", "encrypt", str);
};
const decrypt = async function(str) {
    return await ipcRenderer.invoke("api", "decrypt", str);
};

//DOM
const getElementIndex = function(elem) {
    let allChildren = elem.parentElement.children;
    const length = allChildren.length
    let i = 0;
    while (i < length && allChildren[i] !== elem) {
        i++;
    }
    return i;
};
const dateToStr = function(timestamp) {
    const date = new Date(timestamp);
    let str = "";
    str += String(date.getFullYear()) + "-";
    str += String(date.getMonth() + 1).padStart(2, "0") + "-";
    str += String(date.getDate()).padStart(2, "0");
    return str;
};
const RemoveHTML = function(str) {
    return str.replace(/<[^>]*>/ig, "");
};
//ID manage
const genID = function(num = 10) {
    let res = "";
    for (let i = 0; i < num; i++) {
        res += String(Math.floor(Math.random() * (9 - 0 + 1)) + 0);
    }
    return res;
};
const increaseID = function(ID) {
    const x = new Decimal(ID);
    const y = new Decimal("1");
    return x.plus(y).toString();
}

window.addEventListener("load", async function() {
    //
    // Application (libraries, storage access, main variables)
    //
    const pathApp = await ipcRenderer.invoke("api", "path-app");
    const pathExe = await ipcRenderer.invoke("api", "path-exe");
    const AutoLaunch = require(path.join(pathApp, "libs/auto-launch.js"));
    const NodeMailer = require(path.join(pathApp, "libs/nodemailer.js"));

    // Live storage data
    let memory = new Map();
    let settings = new Map();
    let servers = new Map();
    let tasks = new Map();

    // Initialize storage
    const DB_NAME = "emailkuldo";
    const TABLE_SETTINGS = "settings";
    const TABLE_SERVERS = "servers";
    const TABLE_TASKS = "tasks";
    const TABLE_BLOBS = "blobs";
    await IdbHelper.TableSet(DB_NAME, TABLE_SETTINGS);
    await IdbHelper.TableSet(DB_NAME, TABLE_SERVERS);
    await IdbHelper.TableSet(DB_NAME, TABLE_TASKS);
    await IdbHelper.TableSet(DB_NAME, TABLE_BLOBS);

    const db = await IdbHelper.DatabaseGet(DB_NAME);
    {
        //initialize memory
        memory.set("currentTaskUID", "");
        memory.set("serverJobs", new Map());
        memory.set("serverJobsCache", new Map());

        //initialize settings
        const defaultData = await encrypt("");
        const settingsData = await IdbHelper.RowGet(db, TABLE_SETTINGS, [["lastServerUID", defaultData], ["lastTaskUID", defaultData]])
        settings.set("lastServerUID", await decrypt(settingsData[0]));
        settings.set("lastTaskUID", await decrypt(settingsData[1]));

        //initialize servers
        const serversData = await IdbHelper.RowEntries(db, TABLE_SERVERS);
        for (let [UID, data] of serversData) {
            data = await decrypt(data);
            data = JSON.parse(data);
            servers.set(UID, data);
        }

        //initialize tasks
        const tasksData = await IdbHelper.RowEntries(db, TABLE_TASKS);
        for (let [UID, data] of tasksData) {
            data = await decrypt(data);
            data = JSON.parse(data);
            tasks.set(UID, data);
        }
    };

    //UID generation
    const genServerUID = function() {
        let UID = "";
        do {
            UID = genID();
        } while (servers.has(UID));
        return UID;
    };
    const genTaskUID = function() {
        let UID = "";
        do {
            UID = genID();
        } while (tasks.has(UID));
        return UID;
    };
    const genStorageUID = function() {
        let UID = "";
        let isFind;
        do {
            UID = genID();
            isFind = false;
            const iterator = tasks[Symbol.iterator]();
            for (const [key, value] of iterator) {
                if (value["letterUID"] === UID || value["attachmentsUID"] === UID || value["toUID"] === UID || value["toSuccessUID"] === UID || value["toFailedUID"] === UID) {
                    isFind = true;
                    break;
                }
            }
        } while (isFind);
        return UID;
    };

    //settings access
    const setSettings = async function(part, value) {
        if (part === "lastTaskUID" || part === "lastServerUID") {
            settings.set(part, value);
            const data = await encrypt(value);
            await IdbHelper.RowSet(db, TABLE_SETTINGS, [[part, data]]);
        }
    };

    //server access
    const setServer = async function(UID, value) {
        if (servers.has(UID) === false) {
            let isFind = false;
            const iterator = servers[Symbol.iterator]();
            for (const [key, server] of iterator) {
                if (server["host"] === value["host"] && server["user"] === value["user"] && server["from"] === value["from"]) {
                    isFind = true;
                    break;
                }
            }
            if (isFind) {
                return 0;
            }
            UID = genServerUID();
        }
        servers.set(UID, value);
        const data = await encrypt(JSON.stringify(value));
        await IdbHelper.RowSet(db, TABLE_SERVERS, [[UID, data]]);
        return UID;
    };
    const deleteServer = async function(UID) {
        //check running usage
        const iterator = tasks[Symbol.iterator]();
        for (const [key, value] of iterator) {
            const existIdx = value["serverUIDs"].findIndex(function(el) {
                return el === UID;
            });
            if (existIdx !== -1 && value["isRun"] === true) {
                return 0;
            }
        }

        //delete from tasks
        const iterator2 = tasks[Symbol.iterator]();
        for (const [key, value] of iterator2) {
            const existIdx = value["serverUIDs"].findIndex(function(el) {
                return el === UID;
            });
            if (existIdx !== -1) {
                value["serverUIDs"].splice(existIdx, 1);
                await saveTask("task", key);
            }
        }
        servers.delete(UID);
        await IdbHelper.RowDel(db, TABLE_SERVERS, [UID]);
    };

    //task access
    const createTask = async function(name) {
        //check existing name
        if (name.trim() === "") {
            return 0;
        }
        let isFind = false;
        const iterator = tasks[Symbol.iterator]();
        for (const [key, value] of iterator) {
            if (value["name"] === name) {
                isFind = true;
                break;
            }
        }
        if (isFind) {
            return 1;
        }

        const newTask = {};
        const UID = genTaskUID();
        tasks.set(UID, newTask);

        newTask["name"] = name;
        newTask["isRun"] = false;
        newTask["serverUIDs"] = [];

        const letterUID = genStorageUID();
        newTask["letterUID"] = letterUID;
        newTask["letterData"] = {
            "isHeaders": false,
            "emailCol": 0,
            "separator": ",",

            "priority": 1,
            "subject": "",
            "text": "",
            
            "isBatchable": false,
        };

        const attachmentsUID = genStorageUID();
        newTask["attachmentsUID"] = attachmentsUID;
        newTask["attachmentsData"] = new Map();

        const toUID = genStorageUID();
        newTask["toUID"] = toUID;
        newTask["toData"] = [];

        const toSuccessUID = genStorageUID();
        newTask["toSuccessUID"] = toSuccessUID;
        newTask["toSuccessData"] = [];

        const toFailedUID = genStorageUID();
        newTask["toFailedUID"] = toFailedUID;
        newTask["toFailedData"] = [];

        //save to the disk
        await saveTask("task", UID);
        await saveTask("letter", UID);
        return UID;
    };
    const loadTask = async function(taskUID) {
        const task = tasks.get(taskUID);
        if (typeof task === "undefined") {
            return false;
        }

        //load single data
        const data = await IdbHelper.RowGet(db, TABLE_BLOBS, [task["letterUID"]]);
        task["letterData"] = JSON.parse(await decrypt(data[0]));


        //load multiple data
        const UIDs = [
            task["attachmentsUID"],
            task["toUID"],
            task["toSuccessUID"],
            task["toFailedUID"]
        ];
        const keys = [
            "attachmentsData",
            "toData",
            "toSuccessData",
            "toFailedData"
        ];
            
        for (let i = 0, length = UIDs.length; i < length; i++) {
            const UID = UIDs[i];
            const range = IDBKeyRange.bound(UID, increaseID(UID), false, true);
            const data = await IdbHelper.RowEntries(db, TABLE_BLOBS, 0, Infinity, range);
            const waits = [];
            for (const entrie of data) {
                waits.push(decrypt(entrie[1]));
            }
            const values = await Promise.all(waits);
            if (keys[i] === "attachmentsData") {
                task[keys[i]] = new Map();
                for (let j = 0, length = values.length; j < length; j++) {
                    task[keys[i]].set(data[j][0].split("-")[1], JSON.parse(values[j]));
                }
            } else {
                task[keys[i]] = [];
                for (const value of values) {
                    task[keys[i]].push(JSON.parse(value));
                }
            }
            
            
        }
        return true;
    };
    const saveTask = async function(part, UID, isAdd=false, value=undefined) {
        const task = tasks.get(UID);
        if (typeof task === "undefined") {
            return false;
        }
        if (part === "task") {
            const taskCopy = {};
            const copyAttributes = [
                "name",
                "isRun",
                "serverUIDs",
                "letterUID",
                "attachmentsUID",
                "toUID",
                "toSuccessUID",
                "toFailedUID"
            ];
            for (const attr of copyAttributes) {
                taskCopy[attr] = JSON.parse(JSON.stringify(task[attr]));
            }
            const data = await encrypt(JSON.stringify(taskCopy));
            await IdbHelper.RowSet(db, TABLE_TASKS, [[UID, data]]);

        } else if (part === "letter") {
            const data = await encrypt(JSON.stringify(task["letterData"]));
            await IdbHelper.RowSet(db, TABLE_BLOBS, [[task["letterUID"], data]]);

        } else if (part === "attachments") {
            //cache names
            const names = new Map();
            const it = task["attachmentsData"][Symbol.iterator]();
            for (const [key, value] of it) {
                names.set(value["name"], key);
            }
            if (isAdd === true) {
                //set indexes
                let entries = [];
                for (const item of value) {
                    let index = names.get(item["name"]);
                    if (typeof index === "undefined") {
                        index = 0;
                        while (task["attachmentsData"].has(String(index).padStart(10, "0")) === true) {
                            index++; 
                        }
                        index = String(index);
                    }
                    //add to memory
                    task["attachmentsData"].set(index.padStart(10, "0"), item);
                    //add to disk
                    const data = await encrypt(JSON.stringify(item));
                    entries.push([task["attachmentsUID"]+"-"+index.padStart(10, "0"), data]);
                }
                await IdbHelper.RowSet(db, TABLE_BLOBS, entries);
            } else {
                //remove values
                const keys = [];
                for (const index of value) {
                    //remove from memory
                    task["attachmentsData"].delete(index);
                    //remove from disk
                    keys.push(task["attachmentsUID"]+"-"+index);
                }
                await IdbHelper.RowDel(db, TABLE_BLOBS, keys);
            }


        } else if (part === "to" || part === "toSuccess" || part === "toFailed") {
            let UIDProp = "";
            let DataProp = "";
            if (part === "to") {
                UIDProp = "toUID";
                DataProp = "toData";
            } else if (part === "toSuccess") {
                UIDProp = "toSuccessUID";
                DataProp = "toSuccessData";
            } else {
                UIDProp = "toFailedUID";
                DataProp = "toFailedData";
            }
            
            //get size of the stack
            const range = IDBKeyRange.bound(task[UIDProp], increaseID(task[UIDProp]), false, true);
            let length = await IdbHelper.RowCount(db, TABLE_BLOBS, range);
            if (isAdd === true) {
                let entries = [];
                for (const item of value) {
                    //add to memory
                    task[DataProp].push(item);
                    //add to disk
                    const data = await encrypt(JSON.stringify(item));
                    entries.push([task[UIDProp]+"-"+String(length).padStart(10, "0"), data]);
                    length++;
                }
                await IdbHelper.RowSet(db, TABLE_BLOBS, entries);
            } else {
                //remove from memory
                task[DataProp].splice(length-value, value);
                //remove from disk
                let keys = [];
                for (let i = 0; i < value; i++) {
                    length--;
                    keys.push(task[UIDProp]+"-"+String(length).padStart(10, "0"));
                }
                await IdbHelper.RowDel(db, TABLE_BLOBS, keys);
            }

        } else {
            return false;
        }
        return true;
    };
    const freeTask = function() {
        const iterator = tasks[Symbol.iterator]();
        for (const [key, task] of iterator) {
            if (task["isRun"] === false) {
                delete task["letterData"];
                delete task["attachmentsData"];
                delete task["toData"];
                delete task["toSuccessData"];
                delete task["toFailedData"];
            }
        }
    };
    const deleteTask = async function(UID) {
        const task = tasks.get(UID);
        if (typeof task === "undefined") {
            return false;
        }
        //delete blob
        const UIDs = [
            task["letterUID"],
            task["attachmentsUID"],
            task["toUID"],
            task["toSuccessUID"],
            task["toFailedUID"]
        ];
        for (const UID of UIDs) {
            const range = IDBKeyRange.bound(UID, increaseID(UID), false, true);
            const keys = await IdbHelper.RowKeys(db, TABLE_BLOBS, 0, Infinity, range);
            await IdbHelper.RowDel(db, TABLE_BLOBS, keys);
        }

        //delete task
        tasks.delete(UID);
        await IdbHelper.RowDel(db, TABLE_TASKS, [UID]);
    };


    //click handle
    let confirmDelete = 0;
    const confirmDeleteChange = new EventTarget();
    document.getElementsByTagName("html")[0].addEventListener("click", function(event) {
        if (confirmDelete > 0) {
            confirmDelete--;
            if (confirmDelete === 0) {
                confirmDeleteChange.dispatchEvent(new CustomEvent("deleteend", {
                    "detail": this.value
                }));
            }
        }
    });


    //
    // Main
    //
    let switchUIMain = null;
    let updateUIMain = null;
    {
        const launch = new AutoLaunch({
            "name": "Email kuldo",
            "path": pathExe,
            "isHidden": true
        });

        const pageMain = document.getElementById("page-main");
        const message = pageMain.querySelector(".message");
        const jobs = pageMain.querySelector(".jobs");
        const name = pageMain.querySelector(".name");
        const create = pageMain.querySelector(".create");
        const open = pageMain.querySelector(".open");
        const del = pageMain.querySelector(".delete");
        const pageSettings = document.getElementById("page-settings");
        const autostart = pageSettings.querySelector(".autostart");
        const emails = pageSettings.querySelector(".edit-emails");

        switchUIMain = async function() {
            pageMain.style.display = "initial";
            pageSettings.style.display = "initial";
            const isEnabled = await launch.isEnabled();
            autostart.checked = isEnabled;
            freeTask();
            updateUIMain(true);
            memory.set("currentTaskUID", "");
            
            jobs.dispatchEvent(new Event("change"));
        };
        updateUIMain = function(isSetInitial=false) {
            message.innerHTML = "";
            //clear data
            const length = jobs.options.length;
            for (let i = 0; i < length; i++) {
                jobs.remove(0);
            }
            //get job names
            const taskData = [];
            const iterator = tasks[Symbol.iterator]();
            for (const [key, value] of iterator) {
                let name = value["name"];
                if (value["isRun"] === true) {
                    name += " (fut)";
                }

                taskData.push({
                    "name": name,
                    "UID": key
                });
            }
            taskData.sort(function(a, b) {
                return a["name"].localeCompare(b["name"]);
            });
            taskData.unshift({
                "name": "Új feladat...",
                "UID": ""
            });
            //pass names
            for (const task of taskData) {
                jobs.options.add(new Option(task["name"], task["UID"]));
            }
            if (isSetInitial === true) {
                if (tasks.get(settings.get("lastTaskUID"))) {
                    jobs.value = settings.get("lastTaskUID");
                } else {
                    jobs.selectedIndex = 0;
                }
            }
        };
        jobs.addEventListener("change", function(event) {
            if (event.target.selectedIndex === 0) {
                name.value = "";
                name.style.display = "initial";
                create.style.display = "initial";
                open.style.display = "none";
                del.style.display = "none";
            } else {
                name.style.display = "none";
                create.style.display = "none";
                open.style.display = "initial";
                del.style.display = "initial";
            }
        });
        create.addEventListener("click", async function(event) {
            const UID = await createTask(name.value);
            //check errors
            if (UID === 0) {
                message.innerHTML = "<span style=\"color:red;\">Név nem lehet üres.</span>";
                return;
            }
            if (UID === 1) {
                message.innerHTML = "<span style=\"color:red;\">Név már foglalt!</span>";
                return;
            }

            //navigate
            memory.set("currentTaskUID", UID);
            await setSettings("lastTaskUID", UID);

            pageMain.style.display = "none";
            pageSettings.style.display = "none";
            switchUISenders();

        });
        open.addEventListener("click", async function(event) {
            //load
            const UID = jobs.value
            memory.set("currentTaskUID", UID);
            await setSettings("lastTaskUID", UID);

            await loadTask(UID);

            //navigate
            pageMain.style.display = "none";
            pageSettings.style.display = "none";
            if (tasks.get(UID)["isRun"] === false) {
                switchUISenders();
            } else {
                switchUIStatus();
            }
            
        });
        del.addEventListener("click", async function(event) {
            if (confirmDelete === 0) {
                confirmDelete = 2;
                event.target.value = "Biztos törli?";
            } else {
                const UID = jobs.value
                await deleteTask(UID);

                updateUIMain();
                jobs.dispatchEvent(new Event("change"));
            }
        });
        confirmDeleteChange.addEventListener("deleteend", function() {
            del.value = "Törlés";
        });
        autostart.addEventListener("click", function(event) {
            if (event.target.checked) {
                launch.enable();
            } else {
                launch.disable();
            }
        });
        emails.addEventListener("click", function(event) {
            pageMain.style.display = "none";
            pageSettings.style.display = "none";
            switchUIEmails();
        });
        switchUIMain();
    };



    //
    // Emails
    //
    let switchUIEmails = null;
    {
        const pageEmails = document.getElementById("page-emails");
        const message = pageEmails.querySelector(".message");
        const emails = pageEmails.querySelector(".emails");
        const host = pageEmails.querySelector(".host");
        const user = pageEmails.querySelector(".user");
        const pass = pageEmails.querySelector(".pass");
        const from = pageEmails.querySelector(".from");
        const time = pageEmails.querySelector(".time");
        const timeType = pageEmails.querySelector(".time-type");
        const batch = pageEmails.querySelector(".batch");
        const create = pageEmails.querySelector(".create");
        const save = pageEmails.querySelector(".save");
        const del = pageEmails.querySelector(".delete");
        const test = pageEmails.querySelector(".test");
        const testResult = pageEmails.querySelector(".test-result");
        const back = pageEmails.querySelector(".back");

        let isBackToMain = true;
        switchUIEmails = function(isFromMain = true) {
            document.getElementById("page-emails").style.display = "initial";
            isBackToMain = isFromMain;
            updateUIEmails();
            if (servers.get(settings.get("lastServerUID"))) {
                emails.value = settings.get("lastServerUID");
            } else {
                emails.selectedIndex = 0;
            }
            emails.dispatchEvent(new Event("change"));
        };
        const updateUIEmails = function() {
            message.innerHTML = "";
            //clear data
            const length = emails.options.length;
            for (let i = 0; i < length; i++) {
                emails.remove(0);
            }
            //get job names
            const emailData = [];
            const iterator = servers[Symbol.iterator]();
            for (const [key, value] of iterator) {
                let name = value["host"] + " - " + value["user"];
                if (value["from"] !== "") {
                    name += " - " + value["from"];
                }
                emailData.push({
                    "name": name,
                    "UID": key
                });
            }
            emailData.sort(function(a, b) {
                return a["name"].localeCompare(b["name"]);
            });
            emailData.unshift({
                "name": "Új email...",
                "UID": ""
            });

            //pass names
            for (const email of emailData) {
                emails.options.add(new Option(email["name"], email["UID"]));
            }
        };
        emails.addEventListener("change", async function(event) {
            let UID = "";
            if (event.target.selectedIndex === 0) {
                create.style.display = "initial";
                save.style.display = "none";
                del.style.display = "none";
                host.value = "";
                user.value = "";
                pass.value = "";
                from.value = "";
                time.value = Math.floor((parseInt(timeType.value) * 1000) / 5000);
                batch.value = 1;

            } else {
                create.style.display = "none";
                save.style.display = "initial";
                del.style.display = "initial";
                UID = event.target.value;
                const server = servers.get(UID);
                host.value = server["host"];
                user.value = server["user"];
                pass.value = server["pass"];
                from.value = server["from"];
                time.value = Math.floor((parseInt(timeType.value) * 1000) / server["interval"]);
                batch.value = server["batch"];
            }
            await setSettings("lastServerUID", UID);
        });
        timeType.addEventListener("change", function(event) {
            if (event.target.selectedIndex === 0) {
                time.value = Math.floor(time.value / 24);
            } else {
                time.value = time.value * 24;
            }
        });
        create.addEventListener("click", async function() {
            //create server
            const newServer = {
                "host": host.value,
                "user": user.value,
                "pass": pass.value,
                "from": from.value,
                "interval": Math.ceil(parseInt(timeType.value) * 1000 / time.value),
                "batch": batch.value
            };
            const UID = await setServer("", newServer);
            if (UID === 0) {
                message.innerHTML = "<span style=\"color:red;\">Név már foglalt!</span>";
                return;
            }
            await setSettings("lastServerUID", UID);
            
            //modify UI
            updateUIEmails();
            emails.value = UID;
            emails.dispatchEvent(new Event("change"));
        });
        save.addEventListener("click", async function() {
            const UID = emails.value;
            const server = servers.get(UID);
            server["host"] = host.value;
            server["user"] = user.value;
            server["pass"] = pass.value;
            server["from"] = from.value;
            server["interval"] = Math.ceil(parseInt(timeType.value) * 1000 / time.value);
            server["batch"] = batch.value;
            await setServer(UID, server);

            updateUIEmails();
            emails.value = UID;
        });
        del.addEventListener("click", async function(event) {
            if (confirmDelete === 0) {
                confirmDelete = 2;
                event.target.value = "Biztos törli?";
            } else {
                const UID = emails.value;
                const result = await deleteServer(UID);
                if (result === 0) {
                    message.innerHTML = "<span style=\"color:red;\">Nem törölhető az email mert használatban van!</span>";
                    return;
                }

                updateUIEmails();
                emails.dispatchEvent(new Event("change"));
            }
        });
        confirmDeleteChange.addEventListener("deleteend", function() {
            del.value = "Törlés";
        });
        test.addEventListener("click", async function(event) {
            testResult.innerHTML = "Tesztelés folyamatban....";
            const split = host.value.split(":");
            const hostVal = split[0];
            const portVal = parseInt(split.length > 1 ? split[1] : 465);

            const connection = NodeMailer.createTransport({
                "host": hostVal,
                "port": portVal,
                "secure": portVal === 465, // true for 465, false for other ports
                "tls": {
                    "rejectUnauthorized": true
                },
                "requireTLS": true,
                "auth": {
                    "user": user.value,
                    "pass": pass.value
                },
                "pool": false
            });
            let result = false;
            try {
                result = await connection.verify();
            } catch (error) {
                
            }
            
            if (result === true) {
                testResult.innerHTML = "<span style='color:green'>Sikeres csatlakozás.</span>";
            } else {
                testResult.innerHTML = "<span style='color:red'>Nem lehet csatlakozni.</span>";
            }
        });
        back.addEventListener("click", function(event) {
            pageEmails.style.display = "none";
            if (isBackToMain === true) {
                switchUIMain();
            } else {
                switchUISenders();
            }
        });
        
    };



    //
    // Sender
    //
    let switchUISenders = null;
    {
        const pageSenders = document.getElementById("page-senders");
        const editEmails = pageSenders.querySelector(".edit-emails");
        const emailSet = pageSenders.querySelector(".email-set");
        const add = pageSenders.querySelector(".add");
        const remove = pageSenders.querySelector(".remove");
        const emails = pageSenders.querySelector(".emails");
        const back = pageSenders.querySelector(".back");
        const next = pageSenders.querySelector(".next");

        switchUISenders = function() {
            pageSenders.style.display = "initial";

            //clear data
            for (let i = 0, length = emailSet.options.length; i < length; i++) {
                emailSet.remove(0);
            }

            //get job names
            const emailData = [];
            const iterator = servers[Symbol.iterator]();
            for (const [key, value] of iterator) {
                let name = value["host"] + " - " + value["user"];
                if (value["from"] !== "") {
                    name += " - " + value["from"];
                }
                emailData.push({
                    "name": name,
                    "UID": key
                });
            }
            emailData.sort(function(a, b) {
                return a["name"].localeCompare(b["name"]);
            });

            //pass names
            for (const email of emailData) {
                emailSet.options.add(new Option(email["name"], email["UID"]));
            }

            updateEmails();
        };
        const updateEmails = function() {
            //clear data
            for (let i = 0, length = emails.options.length; i < length; i++) {
                emails.remove(0);
            }

            //get attached job names
            const task = tasks.get(memory.get("currentTaskUID"));
            const emailDataTask = [];
            for (let serverUID of task["serverUIDs"]) {
                const server = servers.get(serverUID);
                let name = server["host"] + " - " + server["user"];
                if (server["from"] !== "") {
                    name += " - " + server["from"];
                }
                emailDataTask.push({
                    "name": name,
                    "UID": serverUID
                });
            }
            emailDataTask.sort(function(a, b) {
                return a["name"].localeCompare(b["name"]);
            });

            //pass names
            for (const email of emailDataTask) {
                emails.options.add(new Option(email["name"], email["UID"]));
            }
        };
        editEmails.addEventListener("click", function() {
            pageSenders.style.display = "none";
            switchUIEmails(false);
        });
        add.addEventListener("click", async function() {
            const serverUIDs = tasks.get(memory.get("currentTaskUID"))["serverUIDs"];
            const find = serverUIDs.findIndex(function (el) {
                return el === emailSet.value;
            });
            if (find === -1) {
                serverUIDs.push(emailSet.value);
            }
            updateEmails();
            await saveTask("task", memory.get("currentTaskUID"));
        });
        remove.addEventListener("click", async function() {
            const serverUIDs = tasks.get(memory.get("currentTaskUID"))["serverUIDs"];

            //selections
            const selectedOptions = [];
            for (const option of emails.options) {
                if (option.selected) {
                    selectedOptions.push(option.value);
                }
            }

            //remove selections
            for (const serverUID of selectedOptions) {
                const find = serverUIDs.findIndex(function (el) {
                    return el === serverUID;
                });
                if (find !== -1) {
                    serverUIDs.splice(find, 1);
                }
            }
            updateEmails();
            await saveTask("task", memory.get("currentTaskUID"));
        });
        back.addEventListener("click", function() {
            pageSenders.style.display = "none";
            switchUIMain();
        });
        next.addEventListener("click", function() {
            pageSenders.style.display = "none";
            switchUIRecipients();
        });
    };



    //
    // Recipients
    //
    let switchUIRecipients = null;
    {
        let letterData = {};
        let toData = [];
        const pageRecipients = document.getElementById("page-recipients");
        const open = pageRecipients.querySelector(".open");
        const encoding = pageRecipients.querySelector(".encoding");
        const text = pageRecipients.querySelector(".address-text");
        const table = pageRecipients.querySelector(".address-table table");
        const clean = pageRecipients.querySelector(".clean");
        const simplify = pageRecipients.querySelector(".simplify");
        const separator = pageRecipients.querySelector(".separator");
        const header = pageRecipients.querySelector(".header");
        const emailCol = pageRecipients.querySelector(".email-col");
        const back = pageRecipients.querySelector(".back");
        const next = pageRecipients.querySelector(".next");
        switchUIRecipients = function() {
            pageRecipients.style.display = "initial";
            const task = tasks.get(memory.get("currentTaskUID"));


            //set buttons
            letterData = task["letterData"];
            header.checked = letterData["isHeaders"];
            separator.value = letterData["separator"];

            //copy toData
            const toRef = task["toData"];
            toData = Array(toRef.length);
            for (let i = 0, length = toRef.length; i < length; i++) {
                toData[i] = toRef[i].concat();
            }

            //set text
            text.value = CSV.ArrayToCSV(toData, separator.value);
            text.dispatchEvent(new Event("change"));
        };
        text.addEventListener("keyup", function() {
            text.dispatchEvent(new Event("change"));
        });
        text.addEventListener("change", function(event) {
            toData = CSV.CSVToArray(event.target.value, separator.value);
            CSV.ArrayToRectangle(toData);
            
            //empty
            if (toData.length <= 1 && toData[0].length === 0) {
                table.tHead.querySelector("tr").innerHTML = "";
                table.tBodies[0].innerHTML = "";
                return;
            }

            //setup table
            let row = 0;
            let col = 0;

            //set table header
            if (letterData["isHeaders"] === true) {
                const headEl = table.tHead.querySelector("tr");
                headEl.innerHTML = "";
                col = 0;
                for (const colText of toData[0]) {
                    const colEl = document.createElement("th");
                    colEl.contentEditable = "true";
                    colEl.innerText = colText;
                    const curRow = row;
                    const curCol = col;
                    colEl.addEventListener("input", function(event) {
                        toData[curRow][curCol] = event.target.innerText;
                        //set text
                        text.value = CSV.ArrayToCSV(toData, separator.value);
                        UpdateEmailCol();
                    });
                    headEl.appendChild(colEl);
                    col++;
                }
                //add new col
                const colEl = document.createElement("th");
                colEl.contentEditable = "true";
                colEl.innerText = "";
                const curRow = row;
                colEl.addEventListener("input", function(event) {
                    toData[curRow].push(event.target.innerText);
                    //set text
                    text.value = CSV.ArrayToCSV(toData, separator.value);
                    text.dispatchEvent(new Event("change"));
                });
                headEl.appendChild(colEl);

                row++;
            } else {
                const headEl = table.tHead.querySelector("tr");
                headEl.innerHTML = "";
            }

            //set table body
            table.tBodies[0].innerHTML = "";
            const length = toData.length;
            while (row < length) {
                const rowEl = document.createElement("tr");
                col = 0;
                for (const colText of toData[row]) {
                    const colEl = document.createElement("td");
                    colEl.contentEditable = "true";
                    colEl.innerText = colText;
                    const curRow = row;
                    const curCol = col;
                    colEl.addEventListener("input", function(event) {
                        toData[curRow][curCol] = event.target.innerText;
                        //set text
                        text.value = CSV.ArrayToCSV(toData, separator.value);
                    });
                    rowEl.appendChild(colEl);
                    col++;
                }
                //add new col
                const colEl = document.createElement("td");
                colEl.contentEditable = "true";
                colEl.innerText = "";
                const curRow = row;
                colEl.addEventListener("input", function(event) {
                    toData[curRow].push(event.target.innerText);
                    //set text
                    text.value = CSV.ArrayToCSV(toData, separator.value);
                    text.dispatchEvent(new Event("change"));
                });
                rowEl.appendChild(colEl);

                table.tBodies[0].appendChild(rowEl);
                row++;
            }

            //set empty row line
            const rowEl = document.createElement("tr");
            col = 0;
            for (const colText of toData[0]) {
                const colEl = document.createElement("td");
                colEl.contentEditable = "true";
                colEl.innerText = "";
                const curCol = col;
                const colCount = toData[0].length;
                colEl.addEventListener("input", function(event) {
                    const newLine = [];
                    for (let i = 0; i < colCount; i++) {
                        newLine.push("");
                    }
                    newLine[curCol] = event.target.innerText;
                    toData.push(newLine);
                    //set text
                    text.value = CSV.ArrayToCSV(toData, separator.value);
                    text.dispatchEvent(new Event("change"));
                });
                rowEl.appendChild(colEl);
                col++;
            }
            table.tBodies[0].appendChild(rowEl);

            UpdateEmailCol();
        });

        open.addEventListener("click", async function() {
            let path = await ipcRenderer.invoke("api", "load-to");
            if (typeof path === "undefined") {
                return;
            }
            try {
                const contents = await readFile(path, {
                    "encoding": encoding.value
                });
                text.value = contents;
                text.dispatchEvent(new Event("change"));
            } catch (err) {
                console.error(err.message);
            }
        });
        clean.addEventListener("click", function() {
            //row clean
            toData = toData.filter(function(el) {
                return el.join('') !== "";
            });
            
            //col clean
            if (toData.length > 0) {
                const iLength = toData[0].length;
                const jLength = toData.length;
                for (let i = 0; i < iLength; i++) {
                    let j = 0;
                    while (j < jLength && toData[j][i] === "") {
                        j++;
                    }
                    if (j >= jLength) {
                        for (const row of toData) {
                            row.splice(i, 1);
                        }
                        i--;
                    }
                }
            }
            text.value = CSV.ArrayToCSV(toData, separator.value);
            text.dispatchEvent(new Event("change"));
        });
        simplify.addEventListener("click", function() {
            toData = toData.filter(function(el) {
                return el.join('') !== "";
            });
            const newToData = [];
            for (const el of toData) {
                let i = 0;
                const length = newToData.length;
                while (i < length && el.join("-") !== newToData[i].join("-")) {
                    i++;
                }
                if (i >= length) {
                    newToData.push(el);
                }
            }
            toData = newToData;
            text.value = CSV.ArrayToCSV(toData, separator.value);
            text.dispatchEvent(new Event("change"));
        });

        separator.addEventListener("change", function(event) {
            let sep = event.target.value;
            if (sep === "" || sep === "\"" || sep === "\n") {
                sep = ",";
                event.target.value = sep;
            }
            letterData["separator"] = sep;
            text.dispatchEvent(new Event("change"));
        });
        header.addEventListener("change", function(event) {
            letterData["isHeaders"] = event.target.checked;
            text.dispatchEvent(new Event("change"));
        });
        const UpdateEmailCol = function() {
            //remove old data
            for (let i = 0, length = emailCol.options.length; i < length; i++) {
                emailCol.remove(0);
            }
            //fill with option
            if (letterData["isHeaders"] === true) {
                for (let i = 0, length = toData[0].length; i < length; i++) {
                    const option = document.createElement("option");
                    option.text = toData[0][i];
                    option.value = String(i);
                    emailCol.appendChild(option);
                }
            } else {
                for (let i = 0, length = toData[0].length; i < length; i++) {
                    const option = document.createElement("option");
                    option.text = (i+1) + ". oszlop";
                    option.value = String(i);
                    emailCol.appendChild(option);
                }
            }
            //set old or default value
            let i = 0;
            while(i < emailCol.length && emailCol.options[i].value !== String(letterData["emailCol"])) {
                i++;
            }
            if (i < emailCol.length) {
                emailCol.value = String(letterData["emailCol"]);
            } else {
                emailCol.value = "0";
                letterData["emailCol"] = 0;
            }
        };
        emailCol.addEventListener("change", function(event) {
            letterData["emailCol"] = parseInt(event.target.value);
        });

        const saveRecipients = async function() {
            const taskUID = memory.get("currentTaskUID");
            const task = tasks.get(taskUID);

            //save letter data
            await saveTask("letter", taskUID);

            //delete old data
            await saveTask("to", taskUID, false, task["toData"].length);

            //add new list
            await saveTask("to", taskUID, true, toData);
        };
        back.addEventListener("click", async function() {
            await saveRecipients();
            pageRecipients.style.display = "none";
            switchUISenders();
        });
        next.addEventListener("click", async function() {
            await saveRecipients();
            pageRecipients.style.display = "none";
            switchUIMessage();
        });
    };



    //
    // Message
    //
    let switchUIMessage = null;
    let CSS_DEPEMDENCY = "";
    {
        const MAX_SPACE = 1024*1024*20;

        const pageMessage = document.getElementById("page-message");
        const subject = pageMessage.querySelector(".subject");
        const priority = pageMessage.querySelector(".priority");

        const messageParent = pageMessage.querySelector(".message-parent");
        const message = pageMessage.querySelector(".message");
        
        const attachments = pageMessage.querySelector(".attachments");
        const quota = pageMessage.querySelector(".quota");
        const add = pageMessage.querySelector(".add");
        const del = pageMessage.querySelector(".delete");
        
        const back = pageMessage.querySelector(".back");
        const next = pageMessage.querySelector(".next");

        CSS_DEPEMDENCY = ".ql-clipboard p,blockquote,h1,h2,h3,h4,h5,h6,ol,p,pre,ul{margin:0;padding:0}blockquote,h1,h2,h3,h4,h5,h6,ol,ol li,p,pre,ul{counter-reset:list-1 list-2 list-3 list-4 list-5 list-6 list-7 list-8 list-9}.ql-container{box-sizing:border-box;font-family:Helvetica,Arial,sans-serif;font-size:13px;height:100%;margin:0;position:relative}.ql-container.ql-disabled .ql-tooltip{visibility:hidden}.ql-container.ql-disabled ul[data-checked]>li::before,ul[data-checked=false],ul[data-checked=true]{pointer-events:none}.ql-clipboard{left:-100000px;height:1px;overflow-y:hidden;position:absolute;top:50%}ol,ol li:not(.ql-direction-rtl),ul,ul li:not(.ql-direction-rtl){padding-left:1.5em}ol>li,ul>li{list-style-type:none}ul>li::before{content:'\\2022'}ul[data-checked=false]>li *,ul[data-checked=true]>li *{pointer-events:all}ul[data-checked=false]>li::before,ul[data-checked=true]>li::before{color:#777;cursor:pointer;pointer-events:all}ul[data-checked=true]>li::before{content:'\\2611'}ul[data-checked=false]>li::before{content:'\\2610'}li::before{display:inline-block;white-space:nowrap;width:1.2em}li:not(.ql-direction-rtl)::before{margin-left:-1.5em;margin-right:.3em;text-align:right}li.ql-direction-rtl::before{margin-left:.3em;margin-right:-1.5em}ol li.ql-direction-rtl,ul li.ql-direction-rtl{padding-right:1.5em}ol li{counter-increment:list-0}ol li:before{content:counter(list-0,decimal) '. '}ol li.ql-indent-1{counter-increment:list-1;counter-reset:list-2 list-3 list-4 list-5 list-6 list-7 list-8 list-9}ol li.ql-indent-1:before{content:counter(list-1,lower-alpha) '. '}ol li.ql-indent-2{counter-increment:list-2;counter-reset:list-3 list-4 list-5 list-6 list-7 list-8 list-9}ol li.ql-indent-2:before{content:counter(list-2,lower-roman) '. '}ol li.ql-indent-3{counter-increment:list-3;counter-reset:list-4 list-5 list-6 list-7 list-8 list-9}ol li.ql-indent-3:before{content:counter(list-3,decimal) '. '}ol li.ql-indent-4{counter-increment:list-4;counter-reset:list-5 list-6 list-7 list-8 list-9}ol li.ql-indent-4:before{content:counter(list-4,lower-alpha) '. '}ol li.ql-indent-5{counter-increment:list-5;counter-reset:list-6 list-7 list-8 list-9}ol li.ql-indent-5:before{content:counter(list-5,lower-roman) '. '}ol li.ql-indent-6{counter-increment:list-6;counter-reset:list-7 list-8 list-9}ol li.ql-indent-6:before{content:counter(list-6,decimal) '. '}ol li.ql-indent-7{counter-increment:list-7;counter-reset:list-8 list-9}ol li.ql-indent-7:before{content:counter(list-7,lower-alpha) '. '}ol li.ql-indent-8{counter-increment:list-8;counter-reset:list-9}ol li.ql-indent-8:before{content:counter(list-8,lower-roman) '. '}ol li.ql-indent-9{counter-increment:list-9}ol li.ql-indent-9:before{content:counter(list-9,decimal) '. '}.ql-indent-1:not(.ql-direction-rtl){padding-left:3em}li.ql-indent-1:not(.ql-direction-rtl){padding-left:4.5em}.ql-indent-1.ql-direction-rtl.ql-align-right{padding-right:3em}li.ql-indent-1.ql-direction-rtl.ql-align-right{padding-right:4.5em}.ql-indent-2:not(.ql-direction-rtl){padding-left:6em}li.ql-indent-2:not(.ql-direction-rtl){padding-left:7.5em}.ql-indent-2.ql-direction-rtl.ql-align-right{padding-right:6em}li.ql-indent-2.ql-direction-rtl.ql-align-right{padding-right:7.5em}.ql-indent-3:not(.ql-direction-rtl){padding-left:9em}li.ql-indent-3:not(.ql-direction-rtl){padding-left:10.5em}.ql-indent-3.ql-direction-rtl.ql-align-right{padding-right:9em}li.ql-indent-3.ql-direction-rtl.ql-align-right{padding-right:10.5em}.ql-indent-4:not(.ql-direction-rtl){padding-left:12em}li.ql-indent-4:not(.ql-direction-rtl){padding-left:13.5em}.ql-indent-4.ql-direction-rtl.ql-align-right{padding-right:12em}li.ql-indent-4.ql-direction-rtl.ql-align-right{padding-right:13.5em}.ql-indent-5:not(.ql-direction-rtl){padding-left:15em}li.ql-indent-5:not(.ql-direction-rtl){padding-left:16.5em}.ql-indent-5.ql-direction-rtl.ql-align-right{padding-right:15em}li.ql-indent-5.ql-direction-rtl.ql-align-right{padding-right:16.5em}.ql-indent-6:not(.ql-direction-rtl){padding-left:18em}li.ql-indent-6:not(.ql-direction-rtl){padding-left:19.5em}.ql-indent-6.ql-direction-rtl.ql-align-right{padding-right:18em}li.ql-indent-6.ql-direction-rtl.ql-align-right{padding-right:19.5em}.ql-indent-7:not(.ql-direction-rtl){padding-left:21em}li.ql-indent-7:not(.ql-direction-rtl){padding-left:22.5em}.ql-indent-7.ql-direction-rtl.ql-align-right{padding-right:21em}li.ql-indent-7.ql-direction-rtl.ql-align-right{padding-right:22.5em}.ql-indent-8:not(.ql-direction-rtl){padding-left:24em}li.ql-indent-8:not(.ql-direction-rtl){padding-left:25.5em}.ql-indent-8.ql-direction-rtl.ql-align-right{padding-right:24em}li.ql-indent-8.ql-direction-rtl.ql-align-right{padding-right:25.5em}.ql-indent-9:not(.ql-direction-rtl){padding-left:27em}li.ql-indent-9:not(.ql-direction-rtl){padding-left:28.5em}.ql-indent-9.ql-direction-rtl.ql-align-right{padding-right:27em}li.ql-indent-9.ql-direction-rtl.ql-align-right{padding-right:28.5em}.ql-video{display:block;max-width:100%}.ql-video.ql-align-center{margin:0 auto}.ql-video.ql-align-right{margin:0 0 0 auto}.ql-bg-black{background-color:#000}.ql-bg-red{background-color:#e60000}.ql-bg-orange{background-color:#f90}.ql-bg-yellow{background-color:#ff0}.ql-bg-green{background-color:#008a00}.ql-bg-blue{background-color:#06c}.ql-bg-purple{background-color:#93f}.ql-color-white{color:#fff}.ql-color-red{color:#e60000}.ql-color-orange{color:#f90}.ql-color-yellow{color:#ff0}.ql-color-green{color:#008a00}.ql-color-blue{color:#06c}.ql-color-purple{color:#93f}.ql-font-serif{font-family:Georgia,Times New Roman,serif}.ql-font-monospace{font-family:Monaco,Courier New,monospace}.ql-size-small{font-size:.75em}.ql-size-large{font-size:1.5em}.ql-size-huge{font-size:2.5em}.ql-direction-rtl{direction:rtl;text-align:inherit}.ql-align-center{text-align:center}.ql-align-justify{text-align:justify}.ql-align-right{text-align:right}.ql-blank::before{color:rgba(0,0,0,.6);content:attr(data-placeholder);font-style:italic;left:15px;pointer-events:none;position:absolute;right:15px}";
        const quill = new Quill(message, {
            "modules": {
                "toolbar": [
                    [{
                        "header": [1, 2, 3, 4, 5, 6, false]
                    }], //set size
                    [{
                        "color": []
                    }, {
                        "background": []
                    }], //set color
                    [{
                        "align": []
                    }], //set align
                    ["bold", "italic", "underline", "strike"], //toggled formats
                    ["blockquote", "image", "code-block"], //embed content
                    [{
                        "list": "ordered"
                    }, {
                        "list": "bullet"
                    }], //set list
                    [{
                        "script": "sub"
                    }, {
                        "script": "super"
                    }], // superscript/subscript
                    [{
                        "indent": "-1"
                    }, {
                        "indent": "+1"
                    }], // outdent/indent
                    [{
                        "direction": "rtl"
                    }] // text direction
                ]
            },
            "theme": "snow"
        });
        messageParent.children.item(0).style.textAlign = "left";
        messageParent.children.item(1).style.display = "table-row";
        switchUIMessage = function() {
            pageMessage.style.display = "initial";
            const task = tasks.get(memory.get("currentTaskUID"));
            //set priority
            priority.value = task["letterData"]["priority"];

            //set subject
            subject.value = task["letterData"]["subject"];

            //set text
            quill.root.innerHTML = task["letterData"]["text"];

            //set attachments
            listAttachments();
        };
        const calcSpace = function(ignore=[]) {
            const task = tasks.get(memory.get("currentTaskUID"));
            console.log(task);
            console.log(task["attachmentsData"]);
            let space = 0;
            const it = task["attachmentsData"][Symbol.iterator]();
            for (const [key, value] of it) {
                const existIndex = ignore.findIndex(function(el) {
                    return el === value["name"];
                });
                if (existIndex === -1) {
                    space += value["data"].length;
                }
            }
            return space;
        };
        const listAttachments = function() {
            //clear data
            for (let i = 0, length = attachments.options.length; i < length; i++) {
                attachments.remove(0);
            }
            //fill with data
            const task = tasks.get(memory.get("currentTaskUID"));
            const it = task["attachmentsData"][Symbol.iterator]();
            for (const [index, attachment] of it) {
                const option = document.createElement("option");
                option.text = attachment["name"];
                option.value = index;
                attachments.appendChild(option);
            }
            quota.innerText = Math.floor((calcSpace()/(1024*1024)) * 100) / 100 + "/" + Math.floor((MAX_SPACE/(1024*1024) * 100) / 100);
        };
        add.addEventListener("click", async function() {
            let paths = await ipcRenderer.invoke("api", "load-attachments");
            if (paths.length === 0) {
                return;
            }

            //select attachments
            const addArr = [];
            for (const src of paths) {
                const data = await readFile(src, "base64");
                addArr.push({
                    "name": path.basename(src),
                    "type": mime.getMIMEType(path.extname(src)),
                    "data": data
                });
            }

            //check quota
            let space = 0;
            const ignore = [];
            for (const file of addArr) {
                space += file["data"].length;
                ignore.push(file["name"]);
            }
            space += calcSpace(ignore);
            if (space > MAX_SPACE) {
                quota.innerHTML = Math.floor((calcSpace()/(1024*1024)) * 100) / 100 + "/" + Math.floor((MAX_SPACE/(1024*1024) * 100) / 100) + "<br><span style='color:red'>Túl nagyok a hozzáadandó csatolmányok!!!</span>";
                return;
            }
            
            await saveTask("attachments", memory.get("currentTaskUID"), true, addArr);
            listAttachments();
        });
        del.addEventListener("click", async function() {
            const remove = [];
            for (let i = 0, length = attachments.options.length; i < length; i++) {
                const opt = attachments.options[i];
                if (opt.selected === true) {
                    remove.push(opt.value);
                }
            }
            await saveTask("attachments", memory.get("currentTaskUID"), false, remove);
            listAttachments();
        });
        const saveMessage = async function() {
            const UID = memory.get("currentTaskUID");
            const task = tasks.get(UID);
            //set priority
            task["letterData"]["priority"] = parseInt(priority.value);

            //set subject
            task["letterData"]["subject"] = subject.value;

            //set text
            task["letterData"]["text"] = quill.root.innerHTML;

            //check batchable
            const subjectParams = Parameter.analyze(task["letterData"]["subject"])[1].length;
            const textParams = Parameter.analyze(task["letterData"]["text"])[1].length;
            task["letterData"]["isBatchable"] = (subjectParams === 0 && textParams === 0);

            await saveTask("letter", UID);
        };
        back.addEventListener("click", async function() {
            pageMessage.style.display = "none";
            await saveMessage();
            switchUIRecipients();
        });
        next.addEventListener("click", async function() {
            pageMessage.style.display = "none";
            await saveMessage();
            switchUIStatus();
        });
    }



    //
    // Status
    //
    let switchUIStatus = null;
    let updateStatusProgress = null;
    let updateStatusButtons = null;
    let updateStatusList = null;
    {
        const pageStatus = document.getElementById("page-status");
        const name = pageStatus.querySelector(".name");
        const message = pageStatus.querySelector(".message");
        const success = pageStatus.querySelector(".success");
        const successClear = pageStatus.querySelector(".success-clear");
        const successRetry = pageStatus.querySelector(".success-retry");
        const failed = pageStatus.querySelector(".failed");
        const failedClear = pageStatus.querySelector(".failed-clear");
        const failedRetry = pageStatus.querySelector(".failed-retry");
        const start = pageStatus.querySelector(".start");
        let delType = 0;

        const back = pageStatus.querySelector(".back");
        const next = pageStatus.querySelector(".next");
        switchUIStatus = function() {
            pageStatus.style.display = "initial";
            const task = tasks.get(memory.get("currentTaskUID"));
            console.log(task);
            //set name
            name.value = task["name"];
            
            //set UI
            updateStatusProgress();
            updateStatusButtons();
            updateStatusList();
            
        };

        updateStatusProgress = function() {
            const task = tasks.get(memory.get("currentTaskUID"));

            //list servers turn simultant usage
            const serverList = new Map();
            const it = tasks[Symbol.iterator]();
            for (const [key, value] of it) {
                for (const serverUID of value["serverUIDs"]) {
                    const findIndex = task["serverUIDs"].findIndex(function(el) {
                        return el === serverUID;
                    });
                    if (findIndex !== -1) {
                        const val = serverList.get(serverUID);
                        if (typeof val !== "undefined") {
                            serverList.set(serverUID, val+1);
                        } else {
                            serverList.set(serverUID, 1);
                        }
                    }
                }  
            }

            //multiple by interval time
            const it2 = serverList[Symbol.iterator]();
            for (const [key, value] of it2) {
                serverList.set(key, value * servers.get(key)["interval"]);
            }

            //divided by batch (if support)
            if (task["letterData"]["isBatchable"]) {
                const it3 = serverList[Symbol.iterator]();
                for (const [key, value] of it3) {
                    serverList.set(key, value / servers.get(key)["batch"]);
                }
            }

            //get 1 second sending
            const it4 = serverList[Symbol.iterator]();
            for (const [key, value] of it4) {
                serverList.set(key, 1000 / value);
            }

            //sum all
            let sum = 0;
            const it5 = serverList[Symbol.iterator]();
            for (const [key, value] of it5) {
                sum += value;
            }
            let totalSec = task["toData"].length / sum;

            message.innerHTML = "Hátralévő idő " + Math.ceil(totalSec/60) + " perc";
        };
        updateStatusButtons = function() {
            const task = tasks.get(memory.get("currentTaskUID"));

            //set start
            if (task["isRun"] === false) {
                start.value = "Indítás";
                if (task["serverUIDs"].length === 0 || (task["toData"].length <= 1 && task["toData"]?.[0]?.length === 0)) {
                    start.disabled = true;
                } else {
                    start.disabled = false;
                }
            } else {
                start.value = "Szünet";
            }

            //set back
            if (task["isRun"] === false) {
                back.style.visibility = "initial";
            } else {
                back.style.visibility = "hidden";
            }
            
        };
        updateStatusList = function(addSucces=[], addFailed=[]) {
            const task = tasks.get(memory.get("currentTaskUID"));
            const sep = task["letterData"]["separator"];
            //reload all data
            if (addSucces.length === 0 && addFailed.length === 0) {
                //remove old data
                for (let i = 0, length = success.options.length; i < length; i++) {
                    success.remove(0);
                }
                addSucces = task["toSuccessData"];

                for (let i = 0, length = failed.options.length; i < length; i++) {
                    failed.remove(0);
                }
                addFailed = task["toFailedData"];
            }

            //update data
            for (let i = 0, length = addSucces.length; i < length; i++) {
                const option = document.createElement("option");
                option.text = CSV.ArrayToCSV([addSucces[i]], sep);
                success.insertBefore(option, success.firstChild);
            }
            success.scrollTop = success.scrollHeight;
            for (let i = 0, length = addFailed.length; i < length; i++) {
                const option = document.createElement("option");
                option.text = CSV.ArrayToCSV([addFailed[i]], sep);
                failed.insertBefore(option, failed.firstChild);
            }
        };

        successClear.addEventListener("click", async function(event) {
            if (confirmDelete === 0) {
                delType = 1;
                confirmDelete = 2;
                event.target.value = "Biztos törli?";
            } else if (delType === 1) {
                const task = tasks.get(memory.get("currentTaskUID"));
                await saveTask("toSuccess", memory.get("currentTaskUID"), false, task["toSuccessData"].length);
                updateStatusList();
            }
            
        });
        successRetry.addEventListener("click", async function(event) {
            if (confirmDelete === 0) {
                delType = 2;
                confirmDelete = 2;
                event.target.value = "Biztos újraküldi?";
            } else if (delType === 2) {
                const task = tasks.get(memory.get("currentTaskUID"));
                await saveTask("to", memory.get("currentTaskUID"), true, task["toSuccessData"].reverse());
                await saveTask("toSuccess", memory.get("currentTaskUID"), false, task["toSuccessData"].length);
                updateStatusList();
            }
        });
        failedClear.addEventListener("click", async function(event) {
            if (confirmDelete === 0) {
                delType = 3;
                confirmDelete = 2;
                event.target.value = "Biztos törli?";
            } else if (delType === 3) {
                event.target.value = "Lista törlése";
                const task = tasks.get(memory.get("currentTaskUID"));
                await saveTask("toFailed", memory.get("currentTaskUID"), false, task["toFailedData"].length);
                updateStatusList();
            }
        });
        failedRetry.addEventListener("click", async function(event) {
            if (confirmDelete === 0) {
                delType = 4;
                confirmDelete = 2;
                event.target.value = "Biztos újraküldi?";
            } else if (delType === 4) {
                const task = tasks.get(memory.get("currentTaskUID"));
                await saveTask("to", memory.get("currentTaskUID"), true, task["toFailedData"].reverse());
                await saveTask("toFailed", memory.get("currentTaskUID"), false, task["toFailedData"].length);
                updateStatusList();
            }
        });
        confirmDeleteChange.addEventListener("deleteend", function() {
            successClear.value = "Lista törlése";
            successRetry.value = "Újrapróbál";
            failedClear.value = "Lista törlése";
            failedRetry.value = "Újrapróbál";
        });
        
        start.addEventListener("click", async function() {
            const task = tasks.get(memory.get("currentTaskUID"));
            if (!task["isRun"] === true) {
                startJob(memory.get("currentTaskUID"));
            } else {
                stopJob(memory.get("currentTaskUID"));
            }
            await saveTask("task", memory.get("currentTaskUID"));
        });
        

        name.addEventListener("change", async function(event) {
            const task = tasks.get(memory.get("currentTaskUID"));
            let newName = event.target.value;
            if (newName.trim() === "") {
                return 0;
            }
            let isFind = false;
            const iterator = tasks[Symbol.iterator]();
            for (const [key, value] of iterator) {
                if (value["name"] === newName) {
                    isFind = true;
                    break;
                }
            }
            if (isFind) {
                event.target.value = task["name"];
                return;
            }
            task["name"] = newName;
            await saveTask("task", memory.get("currentTaskUID"));
        });
        back.addEventListener("click", async function() {
            pageStatus.style.display = "none";
            switchUIMessage();
        });
        next.addEventListener("click", async function() {
            pageStatus.style.display = "none";
            switchUIMain();
        });
    };



    //
    // Sending
    //
    let startJob = null;
    let stopJob = null;
    {
        const jobs = memory.get("serverJobs");
        const jobsCache = memory.get("serverJobsCache");

        const createConnection = function(serverUID) {
            const server = servers.get(serverUID);

            const split = server["host"].split(":");
            const host = split[0];
            const port = parseInt(split.length > 1 ? split[1] : 465);

            return NodeMailer.createTransport({
                "host": host,
                "port": port,
                "secure": port === 465, // true for 465, false for other ports
                "tls": {
                    "rejectUnauthorized": true
                },
                "requireTLS": true,
                "auth": {
                    "user": server["user"],
                    "pass": server["pass"]
                },
                "pool": true
            });
        };
        const generateCache = function(task) {
            const cache = {};
            //set header
            cache["headers"] = {};
            if (task["letterData"]["priority"] === 0) {
                cache["headers"]["Priority"] = "Non-Urgent";
            } else if (task["letterData"]["priority"] === 1) {
                cache["headers"]["Priority"] = "Normal";
            } else if (task["letterData"]["priority"] === 2) {
                cache["headers"]["Priority"] = "Urgent";
            }

            //set attachment (from original)
            cache["attachments"] = [];
            const it = task["attachmentsData"][Symbol.iterator]();
            for (const [index, attachment] of it) {
                cache["attachments"].push({
                    "filename": attachment["name"],
                    "contentType": attachment["type"],
                    "encoding": "base64",
                    "content": attachment["data"]
                });
            }

            //set attachment (from message)
            let text = task["letterData"]["text"];
            const attrStr = "src=\"data:";
            const regex = RegExp("(src=\\\"data:+[^\"]+\\\")", "g");
            let id = 1;
            let find;
            while ((find = regex.exec(text)) !== null) {
                //generate unique cid
                let cidPath;
                let cidExist = -1;
                do {
                    id++;
                    cidPath = "attachment" + String(id);
                    cidExist = cache["attachments"].findIndex(function(el) {
                        return el?.["filename"] === cidPath || el?.["cid"] === cidPath
                    });
                } while (cidExist !== -1);
                //add attachment
                const src = text.substring(find.index + attrStr.length, find.index + find[0].length - 1);
                const type = src.split(";")[0];
                const base64 = src.split(";")[1].split(",")[1];
                cache["attachments"].push({
                    "cid": cidPath,
                    "filename": cidPath,
                    "contentType": type,
                    "encoding": "base64",
                    "content": base64
                });
                text = text.substring(0, find.index) + "src=\"cid:" + cidPath + "\"" + text.substring(find.index + find[0].length);
                regex.lastIndex = 0;
            }

            //set message
            const params = {};
            if (task["letterData"]["isHeaders"] === true && task["toData"].length > 0) {
                for (let i = 0, length = task["toData"][0].length; i < length; i++) {
                    params[task["toData"][0][i]] = "{"+String(i)+"}";
                }
            } else if (task["toData"].length > 0) {
                for (let i = 0, length = task["toData"][0].length; i < length; i++) {
                    params[String(i+1)] = "{"+String(i)+"}";
                }
            }
            console.log(params);
            text = Parameter.insert(text, params);
            cache["message"] = Parameter.analyze(text);

            //set subject
            const subject = Parameter.insert(task["letterData"]["subject"], params);
            cache["subject"] = Parameter.analyze(subject);
            
            return cache;
        };
        
        startJob = function(taskUID) {
            const task = tasks.get(taskUID);
            task["isRun"] = true;

            //create cache
            jobsCache.set(taskUID, generateCache(task));
            console.log(jobsCache);

            //start job(s)
            for (const serverUID of task["serverUIDs"]) {
                let existJob = jobs.get(serverUID);
                if (typeof existJob === "undefined") {
                    existJob = {
                        "intervalID": 0,
                        "isNeedStop": false,
                        "connection": createConnection(serverUID),
                        "isLocked": false,
                        "lastRun": 0,
                        "nextIndex": 0,
                        "tasks": []
                    };
                    const currentServerUID = serverUID;
                    existJob["intervalID"] = setInterval(async function() {
                        console.log(currentServerUID);
                        await send(currentServerUID);
                        
                    }, 1000);
                    jobs.set(serverUID, existJob);
                }
                const findIndex = existJob["tasks"].findIndex(function(el) {
                    return el === taskUID;
                });
                if (findIndex === -1) {
                    existJob["tasks"].push(taskUID);
                }
            }

            //update UI
            if (memory.get("currentTaskUID") !== "") {
                updateStatusButtons();
            }
        };
        stopJob = function(taskUID) {
            const task = tasks.get(taskUID);
            task["isRun"] = false;
            //remove task
            const it = jobs[Symbol.iterator]();
            for (const [serverUID, value] of it) {
                const findIndex = value["tasks"].findIndex(function(el) {
                    return el === taskUID;
                });
                if (findIndex !== -1) {
                    value["tasks"].splice(findIndex, 1);
                }
            }
            //remove cache
            jobsCache.delete(taskUID);

            //save state
            saveTask("task", taskUID);

            //update UI
            if (memory.get("currentTaskUID") !== "") {
                updateStatusButtons();
            } else {
                updateUIMain(true);
            }
        }

        //startup
        const it = tasks[Symbol.iterator]();
        for (const [key, value] of it) {
            if (value["isRun"] === true) {
                await loadTask(key);
                startJob(key);
            }
        }
        console.log(jobs);
        
        const send = async function (serverUID) {
            const job = jobs.get(serverUID);
            console.log(job);
            // check empty task
            if (job["tasks"].length === 0) {
                job["connection"].close();
                clearInterval(job["intervalID"]);
                jobs.delete(serverUID);
                return;
            }
            //check next task
            if (job["nextIndex"] >= job["tasks"].length) {
                job["nextIndex"] = 0;
            }
            //check locking
            if (job["isLocked"] === true) {
                return;
            }
            //check closing
            if (job["isNeedStop"] === true) {   
                for (const taskUID of job["tasks"]) {
                    //remove cache
                    let isExistElse = false;
                    const it = jobs[Symbol.iterator]();
                    for (const [key, value] of it) {
                        if (key !== serverUID) {
                            const findIndex = value["tasks"].findIndex(function(el) {
                                return el === taskUID;
                            });
                            if (findIndex !== -1) {
                                isExistElse = true;
                            }
                        }
                    }
                    if (isExistElse === false) {
                        jobsCache.delete(taskUID);
                    }
                }
                clearInterval(job["intervalID"]);
                jobs.delete(serverUID);
                return;
            }
            //check interval
            const serverInterval =  servers.get(serverUID)["interval"];
            if (job["lastRun"] > Date.now() - serverInterval) {
                return;
            }

            //check last sending
            const taskUID = job["tasks"][job["nextIndex"]];
            const task = tasks.get(taskUID);
            if (task["toData"].length === 0 || (task["letterData"]["isHeaders"] === true && task["toData"].length <= 1)) {
                stopJob(taskUID);
                return ;
            }
            //start sending
            job["isLocked"] = true;
            console.log(task);
            //read recipients data
            const letter = jobsCache.get(taskUID);
            const server = servers.get(serverUID);

            let offset = 0;
            let heads = [];
            let to = [];
            
            if (task["letterData"]["isHeaders"] === true) {
                offset = 1;
                heads = task["toData"][0];
            } else {
                for (let i = 1, length = task["toData"][0].length; i < length; i++) {
                    heads.push(String(i));
                }
            }
            
            let length = 1;
            if (task["letterData"]["isBatchable"] === true) {
                length = server["batch"];
            }
            let i = task["toData"].length - 1;
            while (i >= offset && to.length < length) {
                if (task["toData"][i].join("") !== "") {
                    to.push(task["toData"][i].concat());
                }
                i--;
            }
            await saveTask("to", taskUID, false, Math.abs(i - (task["toData"].length - 1))); //read row and delete row
            if (to.length === 0) {
                return;
            }

            //send letter
            console.log(letter);
           
            const message = {};
            message["from"] = (server["from"] !== "" ? server["from"] : server["user"]);
            const emailCol = task["letterData"]["emailCol"];
            if (task["letterData"]["priority"] === 0) {
                message["priority"] = "low";
            } else if (task["letterData"]["priority"] === 1) {
                message["priority"] = "normal";
            } else {
                message["priority"] = "high";
            }
            message["headers"] = letter["headers"];
            message["attachments"] = letter["attachments"];


            if (task["letterData"]["isBatchable"] === true) {
                message["bcc"] = [];
                for (const address of to) {
                    message["bcc"].push({
                        "address": address[emailCol]
                    });
                }
                message["subject"] = Parameter.insertFromCache(letter["subject"]);
                message["html"] = Parameter.insertFromCache(letter["message"]);
                message["text"] = RemoveHTML(Parameter.insertFromCache(letter["message"]));
            } else {
                message["to"] = [];
                for (const address of to) {
                    message["to"].push({
                        "address": address[emailCol]
                    });
                }
                let params = {};
                for (let i = 0, length = letter["subject"][1].length; i < length; i++) {
                    params[letter["subject"][1][i]] = to[0][parseInt(letter["subject"][1][i])];
                }
                message["subject"] = Parameter.insertFromCache(letter["subject"], params);
                params = {};
                for (let i = 0, length = letter["message"][1].length; i < length; i++) {
                    params[letter["message"][1][i]] = to[0][parseInt(letter["message"][1][i])];
                }
                const msg = Parameter.insertFromCache(letter["message"], params);
                message["html"] = msg;
                message["text"] = RemoveHTML(msg);
            }
            
            console.log(message);

            try {
                const sending = await job["connection"].sendMail(message);
                
                

                
                const successRows = [];
                for (const successEmail of sending["accepted"]) {
                    const fromTo = to.filter(function (row) {
                        console.log(row);
                        return row[emailCol] === successEmail;
                    })
                    successRows.push(...fromTo);
                }
                await saveTask("toSuccess", taskUID, true, successRows);
                updateStatusList(successRows, []);
                console.log(successRows)

                const failedRows = [];
                for (const failedEmail of sending["rejected"]) {
                    const fromTo = to.filter(function (row) {
                        return row[emailCol] === failedEmail;
                    })
                    failedRows.push(...fromTo);
                }
                await saveTask("toFailed", taskUID, true, failedRows);
                updateStatusList([], failedRows);
            } catch (error) {
                console.log(error);
                await saveTask("toFailed", taskUID, true, to);
                updateStatusList([], to);
                
            }


            //close sending
            job["lastRun"] = Date.now();
            job["nextIndex"]++;
            job["isLocked"] = false;

        };
        
        //shutdown
        ipcRenderer.on("exit", async function() {
            const it = jobs[Symbol.iterator]();
            for (const [serverUID, value] of it) {
                value["isNeedStop"] = true;
            }
            await new Promise(function(resolve) {
                const intervalID = setInterval(function() {
                    if (jobs.size === 0) {
                        clearInterval(intervalID);
                        resolve(true);
                    }
                }, 100);
            });
            ipcRenderer.send("api", "exit");
        });
        
    };
   
});

//debug
ipcRenderer.on("api", function(event, ...arg) {
    if (arg[0] === "log") {
        console.log(arg[1]);
    }
});




//store scheme
let a = {
    "memory": {
        "currentTask": "009",
        
        "serversJobs": {
            "serverUID": {
                "intervalID": 2,
                "isNeedStop": false,
                "isLocked": false,
                "connection": Object("NodeMailer"),
                "lastRun": 23213,
                "nextIndex": 0,
                "tasks": [
                    "taskUID1",
                    "taskUID2"
                ]
            }
        },
        "serverJobsCache": {
            "taskUID": {
                "subject": [["Subject ", ""], []],
                "message": [["Hello ", ""], ["Name"]],
                "headers": {
                    "Priority": "Normal"
                },
                "attachments": [
                    {
                        "cid": "name",
                        "filename": "name",
                        "contentType": "image/png",
                        "encoding": "base64",
                        "content": "base64"
                    }
                ]
            }
        }
    },
    "disk": {
        "settings": {
            "lastServerUID": "",
            "lastTaskUID": ""
        },

        "servers": {
            "<serverUID>": {
                "host": "smtp.forpsi.com",
                "user": "example@forpsi.com",
                "pass": "Pa$$word",
                "from": "",
                "interval": 10,
                "batch": 1,
                "lastRun": 23213
            }
        },

        "tasks": {
            "taskUID": {
                "name": "Csoport 1.",
                "isRun": false,
                "serverUIDs": [
                    "<serverUID1>", "<serverUID2>"
                ],
                "letterUID": "<blobUID1>",
                "attachmentsUID": "<blobUID2>",
                "toUID": "<blobUID3>",
                "toSuccessUID": "<blobUID4>",
                "toFailedUID": "<blobUID5>",
                
                "letterData": {
                    "separator": ",",
                    "isHeaders": false,
                    "emailCol": 0,
                    
                    "priority": 1,
                    "subject": "",
                    "text": "",
                    
                    "isBatchable": false
                },
                
                "attachmentsData": {
                    //data in indexeddb dictionary strategy
                    "0": {
                        "name": "image.png",
                        "type": "image/png",
                        "data": "base64data"
                    }
                },
                "toData": [
                    //data in indexeddb STACK (LIFO) strategy
                    ["col1", "col2", "col3"]
                ],
                "toSuccessData": [
                    //data in indexeddb STACK (LIFO) strategy
                    ["col1", "col2", "col3"]
                ],
                "toFailedData": [
                    //data in indexeddb STACK (LIFO) strategy
                    ["col1", "col2", "col3"]
                ]
            }
        },
        "blobs": {
            "UID-(index)": "encrypted to string"
        }
    }
}
a = undefined;