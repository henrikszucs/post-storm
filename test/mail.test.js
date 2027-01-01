"use strict";
const assert = require("node:assert/strict");
const net = require("node:net");
const readline = require("node:readline");
const test = require("node:test");
const tls = require("node:tls");
const { PROVIDER_PORTS, connect, disconnect, sendMessage, testConnection } = require("../src/electron/mail.js");

const CONNECTION = { "id": "1", "host": "127.0.0.1", "port": 465, "user": "me@example.com", "password": "secret", "from": "" };
const MESSAGE = { "recipients": ["a@b.hu"], "isPersonal": true, "subject": "Hello", "html": "<p>Text</p>", "text": "Text", "priority": "normal", "files": [] };

// Answers like a mail server, but without encryption. It knows from the texts what the tests want from it.
const startServer = async (t) => {
    // The limit is for the messages of one connection
    const server = { "messages": [], "connections": 0, "limit": Infinity };
    const sockets = new Set();
    const listener = net.createServer((socket) => {
        server["connections"]++;
        sockets.add(socket);
        socket.on("error", () => {});
        const say = (line) => socket.write(`${line}\r\n`);
        let recipients = [];
        let content = null;
        let taken = 0;
        const finish = (message) => {
            content = null;
            if (message.includes("Subject: Lost")) {
                socket.destroy();
            } else if (message.includes("Subject: Spam")) {
                say("554 5.7.1 Spam");
            } else if (message.includes("Subject: Late")) {
                say("421 4.3.2 Shutting down");
                socket.end();
            } else {
                taken++;
                server["messages"].push({ "recipients": recipients, "content": message });
                say("250 OK");
            }
        };
        const answer = (line) => {
            const [command] = line.split(/[ :]/);
            if (command === "EHLO") {
                say("250-smtp.example.com\r\n250 AUTH PLAIN");
            } else if (command === "AUTH") {
                say(atob(line.split(" ").at(-1)).endsWith("wrong") ? "535 5.7.8 Wrong password" : "235 OK");
            } else if (command === "MAIL" && taken >= server["limit"]) {
                say("421 4.7.0 Too many messages");
                socket.end();
            } else if (command === "RCPT") {
                const [, address] = /<(.*)>/.exec(line);
                if (address.startsWith("unknown")) {
                    say("550 5.1.1 Unknown user");
                } else {
                    recipients.push(address);
                    say("250 OK");
                }
            } else if (command === "DATA") {
                content = [];
                say("354 Go ahead");
            } else {
                recipients = [];
                say("250 OK");
            }
        };
        readline.createInterface({ "input": socket }).on("line", (line) => {
            if (content === null) {
                answer(line);
            } else if (line === ".") {
                finish(content.join("\n"));
            } else {
                content.push(line);
            }
        });
        say("220 smtp.example.com");
    });
    await new Promise((resolve) => listener.listen(0, "127.0.0.1", resolve));
    const { port } = listener.address();
    t.mock.method(tls, "connect", (options, onConnect) => net.connect({ "host": "127.0.0.1", "port": port }, onConnect));
    t.after(() => {
        disconnect(CONNECTION["id"]);
        for (const socket of sockets) {
            socket.destroy();
        }
        listener.close();
    });
    return server;
};

const send = async (changes, connection = CONNECTION) => {
    await connect(connection);
    return sendMessage(connection, { ...MESSAGE, ...changes });
};

test("the ports of big providers are known", () => {
    assert.equal(PROVIDER_PORTS.get("smtp.gmail.com"), 465);
    assert.equal(PROVIDER_PORTS.get("smtp-mail.outlook.com"), 587);
    assert.equal(PROVIDER_PORTS.get("smtp.office365.com"), 587);
});

test("a password is never sent without encryption", async (t) => {
    let received = "";
    const server = net.createServer((socket) => {
        socket.write("220 smtp.example.com\r\n");
        socket.on("data", (data) => {
            received += data;
            // Would let the user sign in, but knows no encryption
            socket.write(String(data).startsWith("EHLO") ? "250-smtp.example.com\r\n250 AUTH PLAIN LOGIN\r\n" : "502 Not implemented\r\n");
        });
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    t.after(() => server.close());

    const { port } = server.address();
    await assert.rejects(testConnection({ "host": "127.0.0.1", "port": port, "user": "user", "password": "secret" }), { "code": "ETLS" });
    assert.match(received, /^EHLO/);
    assert.doesNotMatch(received, /AUTH/);
});

test("a wrong password is told", async (t) => {
    await startServer(t);
    await testConnection(CONNECTION);
    await assert.rejects(testConnection({ ...CONNECTION, "password": "wrong" }), { "code": "EAUTH", "permanent": true });
});

test("the recipients of a blind carbon copy do not see each other", async (t) => {
    const server = await startServer(t);
    const recipients = ["a@b.hu", "unknown@b.hu", "c@ékszer.hu", "a@b.hu"];

    const answers = await send({ "isPersonal": false, "recipients": recipients }, { ...CONNECTION, "from": "Shop" });

    // Only the unknown one is failed
    assert.deepEqual(answers, [null, "550 5.1.1 Unknown user", null, null]);
    const [message] = server["messages"];
    assert.deepEqual(message["recipients"], ["a@b.hu", "c@xn--kszer-9ra.hu"]);
    assert.match(message["content"], /^From: Shop <me@example\.com>$/m);
    assert.match(message["content"], /^To: Shop <me@example\.com>$/m);
    assert.doesNotMatch(message["content"], /b\.hu|kszer|^b?cc:/im);
});

test("a personal message is addressed to its recipient", async (t) => {
    const server = await startServer(t);
    const file = { "id": "logo", "name": "logo.png", "type": "image/png", "content": new TextEncoder().encode("image").buffer };

    assert.deepEqual(await send({ "priority": "high", "files": [file] }, { ...CONNECTION, "from": "Shop <shop@example.com>" }), [null]);

    const [{ content }] = server["messages"];
    assert.match(content, /^From: Shop <shop@example\.com>$/m);
    assert.match(content, /^To: a@b\.hu$/m);
    assert.match(content, /^Importance: High$/m);
    assert.match(content, /^Content-ID: <logo>$/im);
    assert.ok(content.includes(btoa("image")));
});

test("everybody gets the answer of the server when the whole message is refused", async (t) => {
    await startServer(t);
    const recipients = ["a@b.hu", "c@b.hu"];
    assert.deepEqual(await send({ "subject": "Spam", "recipients": recipients }), ["554 5.7.1 Spam", "554 5.7.1 Spam"]);
    assert.deepEqual(await send({ "recipients": ["unknown1@b.hu", "unknown2@b.hu"] }), ["550 5.1.1 Unknown user", "550 5.1.1 Unknown user"]);
});

test("a connection stays open between the messages, and a lost one is opened again", async (t) => {
    const server = await startServer(t);
    await send({});
    await send({});
    assert.equal(server["connections"], 1);

    // Nobody knows what happened to this message
    assert.equal(await send({ "subject": "Lost" }), null);
    assert.deepEqual(await send({}), [null]);
    assert.equal(server["connections"], 2);

    // The settings could be changed since the last message
    await assert.rejects(connect({ ...CONNECTION, "password": "wrong" }), { "code": "EAUTH" });
    assert.equal(server["messages"].length, 3);
});

test("a message that is one too many for a connection is sent through a new one", async (t) => {
    const server = await startServer(t);
    const file = { "id": "logo", "name": "logo.png", "type": "image/png", "content": new TextEncoder().encode("image").buffer };
    server["limit"] = 2;
    for (let count = 1; count <= 5; count++) {
        assert.deepEqual(await send({ "subject": `Hello ${count}`, "files": [file] }), [null]);
    }
    assert.equal(server["connections"], 3);
    assert.equal(server["messages"].length, 5);
    for (const [index, { content }] of server["messages"].entries()) {
        assert.ok(content.includes(`Subject: Hello ${index + 1}\n`));
        assert.ok(content.includes(btoa("image")));
    }

    // The next connection has the same problem, so another one would not help
    server["limit"] = 0;
    assert.deepEqual(await send({}), ["421 4.7.0 Too many messages"]);
    assert.equal(server["connections"], 4);
    assert.deepEqual(await send({}), ["421 4.7.0 Too many messages"]);
    assert.equal(server["connections"], 5);
    assert.equal(server["messages"].length, 5);
});

test("a message is not sent again when its content was already sent", async (t) => {
    const server = await startServer(t);
    assert.deepEqual(await send({ "subject": "Late" }), ["421 4.3.2 Shutting down"]);
    assert.equal(server["connections"], 1);
});
