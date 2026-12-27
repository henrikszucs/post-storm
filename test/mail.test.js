"use strict";
const assert = require("node:assert/strict");
const net = require("node:net");
const test = require("node:test");
const { testConnection } = require("../src/electron/mail.js");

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
