import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { accountDisplayName, apiHeaders, formatDate, normalizeTarget, routeFor } from "./public/app.js";

const homeContent = JSON.parse(readFileSync(new URL("../content/home.json", import.meta.url), "utf8"));
const appSource = readFileSync(new URL("./public/app.js", import.meta.url), "utf8");
const builtHtml = readFileSync(new URL("../frontend/index.html", import.meta.url), "utf8");

assert.equal(normalizeTarget(" example.com "), "https://example.com");
assert.equal(normalizeTarget("http://example.com/path"), "http://example.com/path");
assert.deepEqual(routeFor("/scan/k3mq7xd9"), { name: "scan", id: "k3mq7xd9" });
assert.deepEqual(routeFor("/account"), { name: "account" });
assert.deepEqual(routeFor("/admin"), { name: "admin" });
assert.equal(formatDate(null), "Permanent");
assert.equal(accountDisplayName({ email: null }), "Signed-in account");

const authenticated = await apiHeaders({ "content-type": "application/json" }, {
  session: { getToken: async () => "session-token" },
});
assert.equal(authenticated.get("Authorization"), "Bearer session-token");
assert.equal(authenticated.get("content-type"), "application/json");

const explicit = await apiHeaders({ Authorization: "Bearer explicit" }, {
  session: { getToken: async () => { throw new Error("must not be called"); } },
});
assert.equal(explicit.get("Authorization"), "Bearer explicit");
assert.match(appSource, /async function adminPage\(\)[\s\S]*?await initClerk\(\)[\s\S]*?await api\(`\/api\/stats/);
assert.match(builtHtml, /<link rel="canonical" href="https:\/\/radar\.hackthe\.world\/">/);
assert.ok(builtHtml.lastIndexOf("<script") < builtHtml.indexOf("</body>"), "Scripts must stay inside the HTML body");
assert.match(homeContent.hero.bodyFirstLine, /15\+ security checks/);
assert.equal(homeContent.hero.proofChecks, "15+ checks");
assert.doesNotMatch(JSON.stringify(homeContent), /40\+/);
assert.doesNotMatch(builtHtml, /40\+/);

for (const [, path] of appSource.matchAll(/homeContent\.([A-Za-z0-9_.]+)/g)) {
  const value = path.split(".").reduce((current, key) => current?.[key], homeContent);
  assert.notEqual(value, undefined, `Missing CMS content key: ${path}`);
}

console.log("frontend helper checks passed");
