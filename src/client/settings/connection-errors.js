// Every other error is test-failed
const TEXTS = {
    "EAUTH": "test-password",
    "EDNS": "test-unknown-host",
    "ETIMEDOUT": "test-timeout",
    "ETLS": "test-encryption"
};

// The text that tells the user why a connection could not sign in
export const getErrorText = ({ code }) => TEXTS[code] ?? "test-failed";
