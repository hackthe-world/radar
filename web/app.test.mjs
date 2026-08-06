import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  accountDisplayName,
  apiHeaders,
  cardHostFrom,
  displayHost,
  formatDate,
  gradeColour,
  gradeLadderRows,
  normalizeTarget,
  routeFor,
  scoreCardCopy,
  scoreCardFileName,
  shareMessage,
  shareTargets,
} from "./public/app.js";

const homeContent = JSON.parse(readFileSync(new URL("../content/home.json", import.meta.url), "utf8"));
const appSource = readFileSync(new URL("./public/app.js", import.meta.url), "utf8");
const builtHtml = readFileSync(new URL("../frontend/index.html", import.meta.url), "utf8");

assert.equal(normalizeTarget(" example.com "), "https://example.com");
assert.equal(normalizeTarget("http://example.com/path"), "http://example.com/path");
assert.deepEqual(routeFor("/scan/k3mq7xd9"), { name: "scan", id: "k3mq7xd9" });
assert.deepEqual(routeFor("/account"), { name: "account" });
assert.deepEqual(routeFor("/admin"), { name: "admin" });
assert.deepEqual(routeFor("/stats"), { name: "stats" });
assert.deepEqual(routeFor("/stats/"), { name: "stats" });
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

for (const [, path] of appSource.matchAll(/homeContent\.([A-Za-z0-9_.]+)/g)) {
  const value = path.split(".").reduce((current, key) => current?.[key], homeContent);
  assert.notEqual(value, undefined, `Missing CMS content key: ${path}`);
}

console.log("frontend helper checks passed");
