import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  accountDisplayName,
  apiHeaders,
  cardHostFrom,
  classifyTurnstileError,
  currentExpiryChoice,
  displayHost,
  formatDate,
  gradeColour,
  gradeLadderRows,
  normalizeTarget,
  routeFor,
  scannedAtParts,
  scoreCardCopy,
  scoreCardFileName,
  shareMessage,
  shareTargets,
  targetFromSearch,
  turnstileFailureMessage,
} from "./public/app.js";

const homeContent = JSON.parse(readFileSync(new URL("../content/home.json", import.meta.url), "utf8"));
const toolsContent = JSON.parse(readFileSync(new URL("../content/tools.json", import.meta.url), "utf8"));
const appSource = readFileSync(new URL("./public/app.js", import.meta.url), "utf8");
const builtHtml = readFileSync(new URL("../frontend/index.html", import.meta.url), "utf8");
const css = readFileSync(new URL("./src/styles/global.css", import.meta.url), "utf8");

assert.equal(normalizeTarget(" example.com "), "https://example.com");
assert.equal(normalizeTarget("http://example.com/path"), "http://example.com/path");
assert.deepEqual(routeFor("/scan/k3mq7xd9"), { name: "scan", id: "k3mq7xd9" });
assert.deepEqual(routeFor("/account"), { name: "account" });
assert.deepEqual(routeFor("/admin"), { name: "admin" });
assert.deepEqual(routeFor("/stats"), { name: "stats" });
assert.deepEqual(routeFor("/stats/"), { name: "stats" });
assert.equal(targetFromSearch("?url=example.com"), "example.com");
assert.equal(targetFromSearch(""), "");
assert.deepEqual(routeFor("/wall-of-fame"), { name: "wall-of-fame" });
assert.deepEqual(routeFor("/wall-of-fame/"), { name: "wall-of-fame" });
// The slug is the key in content/vs.json, so a comparison page is added by
// editing content rather than code.
assert.deepEqual(routeFor("/vs/securityheaders"), { name: "vs", slug: "securityheaders" });
assert.deepEqual(routeFor("/vs/mozilla-observatory/"), { name: "vs", slug: "mozilla-observatory" });
// Uppercase and path traversal are not slugs. A /vs URL that does not match
// must reach the 404, never the renderer — an unknown slug renders nothing, and
// "nothing" and "a page we have not written yet" should not look identical.
assert.deepEqual(routeFor("/vs/Foo"), { name: "not-found" });
assert.deepEqual(routeFor("/vs/a/b"), { name: "not-found" });
assert.deepEqual(routeFor("/vs/"), { name: "not-found" });
assert.equal(formatDate(null), "Permanent");

// The report header sets date, time and duration as three separate segments, so
// the two halves must come back apart rather than as one formatted string.
const parts = scannedAtParts(1785000000);
assert.ok(parts.date.length > 0 && parts.time.length > 0);
assert.ok(!parts.date.includes(parts.time), "The date segment must not repeat the time");
assert.doesNotMatch(parts.date, /:/, "The date segment must carry no clock time");

// The expiry select shows the lifetime in force. A permanent link is exactly
// "Never", and a preset duration maps to its own option.
assert.equal(currentExpiryChoice(null, 1785000000), "permanent");
assert.equal(currentExpiryChoice(undefined, 1785000000), "permanent");
assert.equal(currentExpiryChoice(1785000000 + 24 * 3600, 1785000000), "24");
assert.equal(currentExpiryChoice(1785000000 + 168 * 3600, 1785000000), "168");
// An expiry that matches no preset must fall back to the placeholder rather than
// round itself to the nearest option — that would tell somebody their client's
// link dies at a time it does not.
assert.equal(currentExpiryChoice(1785000000 + 5 * 3600, 1785000000), "");
assert.equal(currentExpiryChoice(1785000000 + 3600, null), "");

// The row markup lost its numbered index column; the stale mobile override that
// still targeted it reflowed the verdict pill onto its own full-width line.
assert.doesNotMatch(appSource, /summary><span class="index"/);
// minmax(0, 1fr) is what lets a long check name wrap instead of shoving the
// pill out of the row, so the track definition is worth pinning.
assert.match(css, /\.finding summary \{[^}]*minmax\(0, 1fr\)/);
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

assert.equal(toolsContent.items.length, 18);
const toolsIndex = readFileSync(new URL("../frontend/tools.html", import.meta.url), "utf8");
const sitemap = readFileSync(new URL("../frontend/sitemap.xml", import.meta.url), "utf8");
assert.match(toolsIndex, /Eighteen checks\. One page each\./);
assert.match(toolsIndex, /<link rel="canonical" href="https:\/\/radar\.hackthe\.world\/tools">/);
assert.match(toolsIndex, />5 bonus points →</);
assert.match(toolsIndex, />Reported →</);
assert.match(toolsIndex, /href="\/tools\/hsts-checker"/);
assert.match(toolsIndex, /href="\/tools\/security-txt-checker"/);
assert.match(toolsIndex, /<a href="\/tools"[^>]*>Checks<\/a>/);
for (const tool of toolsContent.items) {
  const page = readFileSync(new URL(`../frontend/tools/${tool.slug}.html`, import.meta.url), "utf8");
  assert.match(page, new RegExp(`<h1>${tool.h1.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}</h1>`));
  assert.match(page, new RegExp(`href="https:\/\/radar\\.hackthe\\.world\/tools\/${tool.slug}"`));
  assert.match(page, /How Radar tests it/);
  assert.match(page, /How to fix it/);
  assert.match(sitemap, new RegExp(`<loc>https:\/\/radar\\.hackthe\\.world\/tools\/${tool.slug}<\\/loc>`));
  for (const related of tool.related) assert.match(page, new RegExp(`href="\/tools\/${related}"`));
}
const hstsTool = readFileSync(new URL("../frontend/tools/hsts-checker.html", import.meta.url), "utf8");
const permissionsTool = readFileSync(new URL("../frontend/tools/permissions-policy-checker.html", import.meta.url), "utf8");
const securityTxtTool = readFileSync(new URL("../frontend/tools/security-txt-checker.html", import.meta.url), "utf8");
assert.match(hstsTool, /Reads <code>Strict-Transport-Security<\/code>/);
assert.match(hstsTool, /<code>Strict-Transport-Security<\/code> tells a browser/);
assert.match(permissionsTool, /This is the one bonus check/);
assert.match(securityTxtTool, /This check carries no points/);
assert.match(securityTxtTool, /href="\/wall-of-fame"/);

// --- Score card and sharing ------------------------------------------------

const failingReport = {
  target: { host: "example.com", url: "https://example.com/" },
  score: { total: 45, max: 100, grade: "F" },
  summary: { passed: 7, warnings: 9, failed: 4, informational: 2 },
};

const card = scoreCardCopy(failingReport);
assert.equal(card.headline, "example.com scored 45/100 on Radar");
assert.equal(card.gradeLine, "Grade: F");
assert.equal(card.tallyText, "7 passed · 9 warnings · 4 failed");
assert.equal(card.site, "example.com");
// The footer domain is Radar's own address, never the scanned one. Conflating
// the two would print the wrong domain on every card.
assert.equal(card.brandHost, "radar.hackthe.world");
assert.equal(scoreCardCopy(failingReport, "staging.radar.hackthe.world").brandHost, "staging.radar.hackthe.world");
assert.equal(card.alt, "example.com scored 45/100 on Radar. Grade: F. 7 passed · 9 warnings · 4 failed.");

// The card quotes the report's own denominator, and that denominator is always
// 100. The Permissions-Policy bonus sits above the base budget, so a hardened
// site posts "103/100" and the overflow is the flex. A card that disagreed with
// the page it came from would be the overclaiming this product exists to point at.
assert.match(card.score, /^\d+\/100$/);

// One warning is a warning. The tally is the line people read first.
assert.equal(scoreCardCopy({ ...failingReport, summary: { passed: 1, warnings: 1, failed: 1 } }).tallyText, "1 passed · 1 warning · 1 failed");

// The card names the website. What it must never carry is a finding, an
// evidence value or anything describing *how* a site is weak — that stays on
// the report page, behind the link.
const detailed = JSON.stringify(scoreCardCopy(failingReport));
for (const leak of ["unsafe-inline", "Strict-Transport-Security", "hsts", "remediation"]) {
  assert.ok(!detailed.includes(leak), `Score card must not carry ${leak}`);
}

assert.equal(displayHost("www.example.com"), "example.com");
assert.equal(displayHost("EXAMPLE.com"), "EXAMPLE.com");
assert.equal(displayHost(""), "This website");
assert.equal(displayHost(undefined), "This website");
// Truncated from the left: the registrable domain is the end of a hostname, so
// a long host keeps the part that identifies the site.
const long = displayHost("checkout.eu-west-1.internal.a-very-long-company-name.example.com");
assert.ok(long.length <= 34, `expected <= 34 chars, got ${long.length}`);
assert.ok(long.startsWith("…") && long.endsWith("example.com"));

assert.equal(scoreCardFileName(failingReport), "radar-example-com-score-card.png");
assert.equal(scoreCardFileName({ target: { host: "" } }), "radar-score-card.png");
assert.match(scoreCardFileName({ target: { host: "a-very-long.example.co.uk" } }), /^radar-[a-z0-9-]+-score-card\.png$/);

assert.equal(gradeColour("S+"), gradeColour("A"));
assert.notEqual(gradeColour("A"), gradeColour("C"));
assert.notEqual(gradeColour("C"), gradeColour("F"));

const message = shareMessage(card);
assert.equal(message, "example.com scored 45/100 on Radar. Grade: F — 7 passed · 9 warnings · 4 failed.");
assert.ok(message.length < 260, "The post text must survive a 280-character limit with a URL after it");

const targets = shareTargets(message, "https://radar.hackthe.world/scan/k3mq7xd9");
assert.match(targets.x, /^https:\/\/x\.com\/intent\/post\?/);
assert.match(targets.reddit, /^https:\/\/www\.reddit\.com\/submit\?/);
for (const url of Object.values(targets)) {
  assert.equal(new URL(url).searchParams.get("url"), "https://radar.hackthe.world/scan/k3mq7xd9");
  // Encoded, not interpolated. A raw "&" or "#" in the message would truncate
  // the post and silently drop the link that makes the share worth anything.
  assert.ok(!url.includes("·"), "Message text must be percent-encoded into the intent URL");
}
assert.equal(new URL(targets.x).searchParams.get("text"), message);
assert.equal(new URL(targets.reddit).searchParams.get("title"), message);

assert.equal(cardHostFrom("https://radar.hackthe.world/scan/abc"), "radar.hackthe.world");
assert.equal(cardHostFrom("not a url"), "radar.hackthe.world");
assert.equal(cardHostFrom("", "fallback.example"), "fallback.example");

// --- Grade ladder ----------------------------------------------------------

const ladder = gradeLadderRows([
  { grade: "S+", sites: 0, share: 0 },
  { grade: "A", sites: 5, share: 0.25 },
  { grade: "F", sites: 15, share: 0.75 },
]);
assert.equal(ladder.length, 3);
// Scaled against the largest band, not the total, so small bands stay visible.
assert.equal(ladder[2].width, 100);
assert.equal(ladder[1].width, 33);
assert.equal(ladder[0].width, 0);
assert.equal(ladder[0].share, "0%");
assert.equal(ladder[2].share, "75%");
assert.equal(ladder[0].tone, "pass");
assert.equal(ladder[2].tone, "fail");
// A band with a real site in it never reads as 0% — "0%" must mean "none".
assert.equal(gradeLadderRows([{ grade: "S", sites: 1, share: 0.0002 }, { grade: "F", sites: 9999, share: 0.9998 }])[0].share, "0.1%");

// --- Turnstile failures ----------------------------------------------------

// A site key configured for the wrong hostname is Radar's bug. The old code
// discarded the error and told the visitor to check their extensions, which
// sent them to fix a machine that was never broken.
const wrongDomain = classifyTurnstileError("110200");
assert.equal(wrongDomain.scope, "config");
assert.equal(wrongDomain.fatal, true);
assert.match(turnstileFailureMessage({ error: wrongDomain }), /our bug, not your browser/);
assert.match(turnstileFailureMessage({ error: wrongDomain }), /110200/);

// Longest prefix wins, so "1101" must not swallow the browser codes.
assert.equal(classifyTurnstileError("110500").scope, "browser");
assert.equal(classifyTurnstileError("110510").scope, "browser");
assert.equal(classifyTurnstileError("110100").scope, "config");
assert.equal(classifyTurnstileError("200100").scope, "clock");

// Transient codes are the visitor's environment and Turnstile retries them, so
// they must never short-circuit the wait.
const transient = classifyTurnstileError("600010");
assert.equal(transient.scope, "environment");
assert.equal(transient.fatal, false);
assert.match(turnstileFailureMessage({ error: transient }), /extension, VPN or network filter/);

// Every message carries the code. Without it a bug report is a guess.
for (const code of ["110200", "110100", "200100", "110500", "600010", "300030"]) {
  assert.match(turnstileFailureMessage({ error: classifyTurnstileError(code) }), new RegExp(code));
}

// No code means genuinely no information, and guessing would be worse than the
// original copy. A missing handle is the same case.
assert.equal(classifyTurnstileError(undefined).code, "unknown");
assert.equal(turnstileFailureMessage(null), turnstileFailureMessage({ error: null }));
assert.match(turnstileFailureMessage(null), /Radar could not verify your browser/);

for (const [, path] of appSource.matchAll(/homeContent\.([A-Za-z0-9_.]+)/g)) {
  const value = path.split(".").reduce((current, key) => current?.[key], homeContent);
  assert.notEqual(value, undefined, `Missing CMS content key: ${path}`);
}

console.log("frontend helper checks passed");
