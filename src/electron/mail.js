"use strict";
const nodemailer = require("nodemailer");
const services = require("nodemailer/lib/well-known/services.json");

// The port that a known provider gives for its server
const PROVIDER_PORTS = new Map(Object.values(services).map(({ host, port }) => [host, port]));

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

module.exports = { PROVIDER_PORTS, testConnection };
