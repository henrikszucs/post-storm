"use strict";
const { domainToASCII } = require("node:url");
const nodemailer = require("nodemailer");
const SMTPConnection = require("nodemailer/lib/smtp-connection");
const services = require("nodemailer/lib/well-known/services.json");

// The port that a known provider gives for its server
const PROVIDER_PORTS = new Map(Object.values(services).map(({ host, port }) => [host, port]));

// For each step of a connection. By default it would take minutes to notice that a server does not answer.
const TIMEOUT = 15000;

// These errors only tell that the connection was lost
const LOST = ["ECONNECTION", "ESOCKET", "ETIMEDOUT"];

// Only writes the messages, they are sent through the connections below
const composer = nodemailer.createTransport({ "streamTransport": true });

// The open connections and their settings by the ids of these
const connections = new Map();

// Runs one step of a connection and waits for the answer of the server
const run = async (smtp, start, timeout) => {
    const { promise, resolve, reject } = Promise.withResolvers();
    const fail = (code, message) => reject(Object.assign(new Error(message), { "code": code }));
    // Nobody answers after the connection is lost. The last answer of the server can still come right after this event.
    const onEnd = () => setImmediate(fail, "ECONNECTION", "Connection closed");
    const timer = timeout === undefined ? undefined : setTimeout(fail, timeout, "ETIMEDOUT", "Timeout");
    smtp.on("error", reject);
    smtp.on("end", onEnd);
    start((error, result) => error ? reject(error) : resolve(result));
    try {
        return await promise;
    } finally {
        clearTimeout(timer);
        smtp.off("error", reject);
        smtp.off("end", onEnd);
    }
};

const signIn = async ({ host, port, user, password }) => {
    const smtp = new SMTPConnection({
        "host": host,
        "port": port,
        // Every other port has to switch to encryption before the password is sent
        "secure": port === 465,
        "requireTLS": true
    });
    // An error without a listener would stop the program, for example when the server closes the connection later
    smtp.on("error", () => {});
    try {
        await run(smtp, (done) => smtp.connect(done), TIMEOUT);
        if (smtp.allowsAuth) {
            await run(smtp, (done) => smtp.login({ "user": user, "pass": password }, done), TIMEOUT);
        }
    } catch (error) {
        smtp.close();
        throw error;
    }
    return smtp;
};

// Signs in to the server without sending anything
const testConnection = async (connection) => {
    const smtp = await signIn(connection);
    smtp.quit();
};

const disconnect = (id) => {
    connections.get(id)?.["smtp"].quit();
    connections.delete(id);
};

const reconnect = async (connection) => {
    const { id } = connection;
    disconnect(id);
    connections.set(id, { "connection": connection, "smtp": await signIn(connection), "isUsed": false });
};

// Makes a connection ready for the next message, it stays open between the messages
const connect = async (connection) => {
    const current = connections.get(connection["id"]);
    const isSame = (key) => current?.["connection"][key] === connection[key];
    if (["host", "port", "user", "password"].every(isSame)) {
        const { smtp } = current;
        try {
            // The server could close it since the last message
            await run(smtp, (done) => smtp.reset(done), TIMEOUT);
            current["isUsed"] = true;
            return;
        } catch {
            smtp.close();
        }
    }
    await reconnect(connection);
};

// Some servers do not know the accents of a domain
const toAscii = (address) => {
    const domain = address.lastIndexOf("@") + 1;
    return address.slice(0, domain) + domainToASCII(address.slice(domain));
};

// The sender can be an address, a name or both of them
const readSender = ({ from, user }) => {
    const [, name, address] = /^"?(.*?)"?\s*<([^<>]+)>$/.exec(from) ?? (from.includes("@") ? [from, "", from] : [from, from, user]);
    return { "name": name, "address": toAscii(address) };
};

// Writes a message and sends it through an open connection
const deliver = async (id, envelope, content) => {
    const { connection, smtp, isUsed } = connections.get(id);
    const { message } = await composer.sendMail(content);
    try {
        // The errors of a message are stored in its envelope, so every try needs a new one
        return await run(smtp, (done) => smtp.send({ ...envelope }, message, done));
    } catch (error) {
        // Some servers only take a few messages in a connection, and say this before they get the content of the next one.
        // Nobody can get that one twice, so it is sent through a new connection.
        const isFull = isUsed && error.responseCode === 421 && error.code !== "EMESSAGE";
        if (!isFull) {
            throw error;
        }
        try {
            await reconnect(connection);
        } catch {
            // The message was surely not sent, which is only known from the first error
            throw error;
        }
        return deliver(id, envelope, content);
    }
};

// Sends a message and returns what the server answered for each recipient, which is null when it took the message.
// Returns only null when the connection was lost, because nobody knows then whether the message was sent.
const sendMessage = async (connection, { recipients, isPersonal, subject, html, text, priority, files }) => {
    const sender = readSender(connection);
    const addresses = recipients.map(toAscii);
    const findAnswers = (errors) => {
        const answers = new Map(errors.map(({ recipient, response }) => [recipient, response]));
        return addresses.map((address) => answers.get(address) ?? null);
    };
    const envelope = { "from": sender["address"], "to": Array.from(new Set(addresses)) };
    try {
        const { rejectedErrors = [] } = await deliver(connection["id"], envelope, {
            "from": sender,
            // The recipients of a blind carbon copy do not see each other, but a message to nobody would look like spam
            "to": isPersonal ? addresses : sender,
            "subject": subject,
            "html": html,
            "text": text,
            "priority": priority,
            "attachments": files.map(({ id, name, type, content }) => ({
                "cid": id,
                "filename": name,
                "contentType": type,
                "content": Buffer.from(content)
            }))
        });
        return findAnswers(rejectedErrors);
    } catch (error) {
        if (error.rejectedErrors !== undefined) {
            return findAnswers(error.rejectedErrors);
        }
        if (error.response === undefined && LOST.includes(error.code)) {
            return null;
        }
        return addresses.map(() => error.response ?? error.message);
    }
};

module.exports = { PROVIDER_PORTS, connect, disconnect, sendMessage, testConnection };
