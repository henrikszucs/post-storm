"use strict";
const nodemailer = require("nodemailer");

// By default it would take minutes to notice that a server does not answer
const TIMEOUT = 10000;

// Signs in to the server without sending anything
const testConnection = async ({ host, port, user, password }) => {
    const transport = nodemailer.createTransport({
        "host": host,
        "port": port,
        // Every other port has to switch to encryption before the password is sent
        "secure": port === 465,
        "requireTLS": true,
        "auth": {
            "user": user,
            "pass": password
        },
        "connectionTimeout": TIMEOUT,
        "greetingTimeout": TIMEOUT,
        "socketTimeout": TIMEOUT
    });
    await transport.verify();
};

module.exports = { testConnection };
