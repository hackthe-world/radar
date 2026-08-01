import assert from "node:assert/strict";
import { accountDisplayName, formatDate, normalizeTarget, routeFor } from "./public/app.js";

assert.equal(normalizeTarget(" example.com "), "https://example.com");
assert.equal(normalizeTarget("http://example.com/path"), "http://example.com/path");
assert.deepEqual(routeFor("/scan/k3mq7xd9"), { name: "scan", id: "k3mq7xd9" });
assert.deepEqual(routeFor("/account"), { name: "account" });
assert.equal(formatDate(null), "Permanent");
assert.equal(accountDisplayName({ email: null }), "Signed-in account");

console.log("frontend helper checks passed");
