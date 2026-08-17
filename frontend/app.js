const main = typeof document === "undefined" ? null : document.querySelector("#main");
const toast = typeof document === "undefined" ? null : document.querySelector(".toast");

/**
 * Page copy, read from a `<script type="application/json">` data block.
 *
 * Not an inline script assigning to `window`: that would need 'unsafe-inline'
 * in script-src, which is the single heaviest penalty in Radar's own scoring.
 * A JSON data block is never executed, so a strict policy allows it.
 */
function readHomeContent() {
  const node = document.getElementById("radar-home-content");
  if (node === null) return null;
  try {
    return JSON.parse(node.textContent);
  } catch (error) {
    console.error("Radar could not read its page content.", error);
    return null;
  }
}

const homeContent = typeof document === "undefined" ? null : readHomeContent();

/** Comparison-page copy. Same data-block mechanism as the home content. */
function readJsonBlock(id) {
  const node = typeof document === "undefined" ? null : document.getElementById(id);
  if (node === null) return null;
  try {
    return JSON.parse(node.textContent);
  } catch (error) {
    console.error(`Radar could not read the content block "${id}".`, error);
    return null;
  }
}

const vsContent = readJsonBlock("radar-vs-content");

const categoryNames = {
  transport: "HTTPS and TLS",
  headers: "Security headers",
  csp: "Content Security Policy",
  cookies: "Cookies",
  content: "Page content",
  cors: "Cross-origin access",
  disclosure: "Public disclosure",
  technology: "Technology",
};

/*
 * Inline SVG, drawn from the same stroke vocabulary so the row of share
 * buttons reads as one set. Inline because a strict CSP with no external
 * origins is the policy Radar scores itself against — an icon font or a
 * sprite fetched from a CDN would cost a directive to save a few bytes.
 */
const ICONS = {
  download: '<svg class="icon" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2v8m0 0 3-3m-3 3L5 7M2.5 13h11"/></svg>',
  link: '<svg class="icon" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.6 9.4a2.5 2.5 0 0 0 3.6 0l2-2a2.5 2.5 0 0 0-3.5-3.6l-.6.6"/><path d="M9.4 6.6a2.5 2.5 0 0 0-3.6 0l-2 2a2.5 2.5 0 0 0 3.5 3.6l.6-.6"/></svg>',
  x: '<svg class="icon" viewBox="0 0 16 16" width="12" height="12" fill="currentColor" aria-hidden="true"><path d="M12.4 1.6h2.1L9.9 6.9l5.4 7.5h-4.2L7.8 10l-3.8 4.4H1.9l4.9-5.6-5.2-7.2h4.3l3 4.1 3.5-4.1Zm-.7 11.5h1.2L5.3 2.8H4l7.7 10.3Z"/></svg>',
  reddit: '<svg class="icon" viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="9.7" r="5"/><circle cx="11.9" cy="3.1" r="1.2"/><path d="M8 4.7 10.8 3"/><path d="M6.3 9.3h.01M9.7 9.3h.01" stroke-width="1.9"/><path d="M6.2 11.5c.5.4 1.1.6 1.8.6s1.3-.2 1.8-.6"/></svg>',
  lock: '<svg class="icon" viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.2" y="7" width="9.6" height="6.4" rx="1.6"/><path d="M5.5 7V5.3a2.5 2.5 0 0 1 5 0V7"/></svg>',
  chevron: '<svg class="icon" viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 6 4 4 4-4"/></svg>',
};

const STATUS_ICONS = {
  pass: '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="6.2"/><path d="m5.4 8.2 1.9 1.9 3.4-3.9"/></svg>',
  warn: '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="6.2"/><path d="M8 4.9v3.5M8 10.9h.01"/></svg>',
  fail: '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="6.2"/><path d="m6 6 4 4M10 6l-4 4"/></svg>',
  info: '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="6.2"/><path d="M8 7.5v3.4M8 5.2h.01"/></svg>',
};

/*
 * The check list lost its filter pills to the new layout, so each row carries
 * its category as a short code instead. It is the same grouping, readable
 * without a control to operate.
 */
const categoryCodes = {
  transport: "TLS",
  headers: "Headers",
  csp: "CSP",
  cookies: "Cookies",
  content: "Content",
  cors: "CORS",
  disclosure: "Disclosure",
  technology: "Tech",
};

/* Sentence case. "FAIL" shouted at somebody about their own website. */
const statusWords = { pass: "Passed", warn: "Warning", fail: "Failed", info: "Info" };

const statusKey = (status) => (statusWords[status] ? status : "info");

let cataloguePromise;
let clerkPromise;
let clerkObserved = false;
let turnstilePromise;

/**
 * Turnstile widgets currently on the page.
 *
 * Every route render replaces `main.innerHTML`, which throws the widget iframes
 * away without telling Turnstile. Tracking the handles lets the next render
 * dispose of them explicitly, so Turnstile is not left holding references to
 * elements that no longer exist.
 */
const liveTurnstileWidgets = new Set();

export function normalizeTarget(value) {
  const trimmed = value.trim();
  if (!trimmed) return "";
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

export function routeFor(pathname) {
  const scan = pathname.match(/^\/scan\/([a-zA-Z0-9_-]+)\/?$/);
  if (scan) return { name: "scan", id: scan[1] };
  if (pathname === "/account" || pathname === "/account/") return { name: "account" };
  if (pathname === "/plus" || pathname === "/plus/") return { name: "plus" };
  if (pathname === "/stats" || pathname === "/stats/") return { name: "stats" };
  if (pathname === "/admin" || pathname === "/admin/") return { name: "admin" };
  if (pathname === "/wall-of-fame" || pathname === "/wall-of-fame/") return { name: "wall-of-fame" };
  // The slug is the key in content/vs.json, so adding a comparison page is a
  // content edit rather than a code change. Unknown slugs fall through to the
  // 404 below rather than rendering an empty page, so a typo in a link is
  // visible instead of looking like a page nobody finished.
  const vs = pathname.match(/^\/vs\/([a-z0-9-]+)\/?$/);
  if (vs) return { name: "vs", slug: vs[1] };
  if (pathname === "/" || pathname === "") return { name: "home" };
  return { name: "not-found" };
}

export function targetFromSearch(search) {
  return new URLSearchParams(search).get("url") || "";
}

/** The current route name, used as the `surface` on every event. */
function currentSurface() {
  return routeFor(location.pathname).name;
}

export function formatDate(epochSeconds) {
  if (!epochSeconds) return "Permanent";
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(epochSeconds * 1000));
}

/**
 * The scan time, split so the header can set date, time and duration as three
 * segments with a separator between them. Two formatters rather than slicing
 * `formatDate`'s output — where the comma falls between date and time is a
 * property of the locale, not something to pattern-match.
 */
export function scannedAtParts(epochSeconds) {
  const when = new Date(epochSeconds * 1000);
  return {
    date: new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(when),
    time: new Intl.DateTimeFormat(undefined, { timeStyle: "short" }).format(when),
  };
}

export function accountDisplayName(user) {
  return user?.email || "Signed-in account";
}

function escapeHtml(value = "") {
  return String(value).replace(/[&<>'"]/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[character]);
}

function showToast(message) {
  if (!toast) return;
  toast.textContent = message;
  toast.hidden = false;
  window.clearTimeout(showToast.timer);
  showToast.timer = window.setTimeout(() => { toast.hidden = true; }, 4200);
}

export async function apiHeaders(initial, clerk = globalThis.window?.Clerk) {
  const headers = new Headers(initial);
  if (headers.has("Authorization") || !clerk?.session?.getToken) return headers;
  try {
    const token = await clerk.session.getToken();
    if (token) headers.set("Authorization", `Bearer ${token}`);
  } catch (error) {
    console.warn("Radar could not read the current sign-in token.", error);
  }
  return headers;
}

async function api(path, options = {}) {
  const headers = await apiHeaders(options.headers);
  const response = await fetch(path, { credentials: "same-origin", ...options, headers });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(body.error?.message || "Radar could not complete that request.");
    error.code = body.error?.code || "unknown";
    error.details = body.error || {};
    error.requestId = body.requestId || response.headers.get("X-Request-Id");
    throw error;
  }
  return body;
}

function getCatalogue() {
  cataloguePromise ||= api("/api/catalogue");
  return cataloguePromise;
}

// --- Analytics -------------------------------------------------------------
//
// First-party, no third-party script, no cookie, no consent banner. The server
// derives a visitor identifier from IP and user agent under a salt that rotates
// every night, so there is nothing to store in this browser and nothing to ask
// permission for. See backend/migrations/0003_analytics.sql.
//
// Everything here is best-effort by design. An event that does not arrive is a
// missing data point; an event that throws would be a broken page.

const analyticsQueue = [];
let analyticsTimer = null;

/**
 * The referrer of the page load, captured once.
 *
 * Read at module scope because a single-page navigation does not change
 * `document.referrer`, but it does mean every later event would report the same
 * value if we read it lazily. The server drops same-origin referrers, so
 * internal navigation never counts as traffic.
 */
const initialReferrer = typeof document === "undefined" ? "" : document.referrer;

/** How long events wait to be batched. Long enough to group a page view with the clicks around it. */
const ANALYTICS_FLUSH_MS = 600;
/** Matches the server's per-request cap. */
const ANALYTICS_MAX_BATCH = 10;

function flushEvents() {
  window.clearTimeout(analyticsTimer);
  analyticsTimer = null;
  if (analyticsQueue.length === 0) return;

  const events = analyticsQueue.splice(0, ANALYTICS_MAX_BATCH);
  fetch("/api/events", {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ referrer: initialReferrer, events }),
    // The last flush usually happens as the tab is closing. `keepalive` lets it
    // outlive the document; without it the most interesting event of a session
    // — the one right before someone leaves — is the one that never arrives.
    keepalive: true,
  }).catch(() => { /* analytics is never worth a visible error */ });

  if (analyticsQueue.length > 0) flushEvents();
}

/**
 * Record an event.
 *
 * Fire-and-forget: no promise, no await, no error. Names and properties are
 * validated server-side against backend/src/lib/analytics.ts — anything this
 * file gets wrong is dropped there rather than corrupting a metric.
 */
function track(name, props = {}, surface = null) {
  if (typeof window === "undefined") return;
  analyticsQueue.push({ name, props, surface: surface ?? currentSurface() });
  if (analyticsTimer === null) analyticsTimer = window.setTimeout(flushEvents, ANALYTICS_FLUSH_MS);
}

function clerkDomainFromKey(publishableKey) {
  const encoded = publishableKey.split("_")[2];
  if (!encoded) throw new Error("Radar received an invalid Clerk publishable key.");
  return atob(encoded.replace(/-/g, "+").replace(/_/g, "/")).slice(0, -1);
}

function loadScript(src, attributes = {}) {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${src}"]`);
    if (existing) {
      if (existing.dataset.loaded === "true") resolve();
      else existing.addEventListener("load", resolve, { once: true });
      return;
    }
    const script = document.createElement("script");
    script.src = src;
    script.defer = true;
    script.crossOrigin = "anonymous";
    Object.entries(attributes).forEach(([name, value]) => script.setAttribute(name, value));
    script.addEventListener("load", () => { script.dataset.loaded = "true"; resolve(); }, { once: true });
    script.addEventListener("error", () => reject(new Error("Radar could not load Clerk sign-in.")), { once: true });
    document.head.appendChild(script);
  });
}

async function initClerk() {
  if (clerkPromise) return clerkPromise;
  clerkPromise = (async () => {
    const catalogue = await getCatalogue();
    const publishableKey = catalogue.clerk?.publishableKey;
    if (!publishableKey) return null;
    const domain = clerkDomainFromKey(publishableKey);
    await loadScript(`https://${domain}/npm/@clerk/ui@1/dist/ui.browser.js`);
    await loadScript(`https://${domain}/npm/@clerk/clerk-js@6/dist/clerk.browser.js`, { "data-clerk-publishable-key": publishableKey });
    await window.Clerk.load({ ui: { ClerkUI: window.__internal_ClerkUICtor } });
    observeClerk(window.Clerk);
    if (window.Clerk.user) await claimGuestScans();
    return window.Clerk;
  })();
  return clerkPromise;
}

// --- Turnstile -------------------------------------------------------------

async function turnstileConfig() {
  const catalogue = await getCatalogue();
  return catalogue.turnstile || { siteKey: null, required: false };
}

/**
 * Load Turnstile's api.js once, in explicit-render mode.
 *
 * Deliberately not routed through `loadScript`: that helper sets
 * `crossorigin="anonymous"`, which turns a missing CORS header on Cloudflare's
 * side into a hard load failure for a script that does not need CORS at all.
 */
function loadTurnstileScript() {
  turnstilePromise ||= new Promise((resolve, reject) => {
    if (window.turnstile) return resolve(window.turnstile);
    const script = document.createElement("script");
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async = true;
    script.defer = true;
    script.addEventListener("load", () => {
      if (window.turnstile) resolve(window.turnstile);
      else reject(new Error("Radar could not load the verification challenge."));
    }, { once: true });
    script.addEventListener("error", () => reject(new Error("Radar could not load the verification challenge.")), { once: true });
    document.head.appendChild(script);
  });
  return turnstilePromise;
}

function disposeTurnstileWidgets() {
  for (const handle of liveTurnstileWidgets) handle.remove();
  liveTurnstileWidgets.clear();
}

/**
 * Render a Turnstile widget into `slot` and return a handle exposing its token.
 *
 * Returns null when no site key is configured, so every caller degrades to the
 * pre-Turnstile behaviour rather than blocking on a widget that will never
 * appear. `onChange` fires whenever the token becomes available or is lost, so
 * a submit button can track it.
 */
async function mountTurnstile(slot, action, onChange = () => {}, appearance = "interaction-only") {
  if (!slot) return null;
  let config;
  try {
    config = await turnstileConfig();
  } catch (error) {
    console.warn("Radar could not read the verification settings.", error);
    return null;
  }
  if (!config.siteKey) return null;
  if (!slot.isConnected) return null;

  let turnstile;
  try {
    turnstile = await loadTurnstileScript();
  } catch (error) {
    // A blocked or unreachable challenge script must not hide the form. When
    // enforcement is on the server rejects the request and says why; when it is
    // off nothing is lost.
    console.warn(error);
    return null;
  }
  if (!slot.isConnected) return null;

  const state = { token: null, id: null, required: config.required === true, error: null };
  state.id = turnstile.render(slot, {
    sitekey: config.siteKey,
    action,
    theme: "dark",
    // Two settings, for two different jobs.
    //
    // `interaction-only` is right on the homepage: it renders nothing for a
    // visitor who passes silently, because an always-visible widget reserves
    // ~80px — which pushed the hero past the fold — and asks every human to
    // look at a box that had nothing to say to them.
    //
    // `always` is right on /account and /plus. Those are forms someone has
    // decided to fill in, so the vertical space is free, and a visible
    // "verified" tick is reassurance rather than an obstacle. It also makes the
    // check debuggable: when a submission is refused, you can see whether the
    // widget ever produced a token.
    appearance,
    callback: (token) => { state.token = token; state.error = null; onChange(token); },
    "expired-callback": () => { state.token = null; onChange(null); },
    "timeout-callback": () => { state.token = null; onChange(null); },
    // Turnstile hands the reason in. Radar used to drop it on the floor, so a
    // site key pointed at the wrong hostname and a visitor behind a VPN both
    // came out as the same nine-second wait and the same message blaming the
    // visitor's browser — one of which is our bug. Keep the code. Returning
    // nothing leaves Turnstile's own retry behaviour alone.
    "error-callback": (code) => {
      state.token = null;
      state.error = classifyTurnstileError(code);
      console.warn(`Radar's verification challenge failed — Turnstile ${state.error.code}: ${state.error.detail}`);
      onChange(null);
    },
  });

  const handle = {
    get token() { return state.token; },
    get required() { return state.required; },
    /** The last classified failure, or null. See `turnstileFailureMessage`. */
    get error() { return state.error; },
    reset() {
      state.token = null;
      state.error = null;
      try { turnstile.reset(state.id); } catch (error) { console.warn("Radar could not reset the verification challenge.", error); }
      onChange(null);
    },
    remove() {
      liveTurnstileWidgets.delete(handle);
      try { turnstile.remove(state.id); } catch { /* the container is already gone */ }
    },
  };
  liveTurnstileWidgets.add(handle);
  onChange(state.token);
  return handle;
}

/** The token to send, or `false` when one is required and not yet available. */
function turnstileTokenFor(handle) {
  if (handle === null) return null;
  if (handle.token) return handle.token;
  return handle.required ? false : null;
}

/**
 * Wait for a token that is on its way.
 *
 * The widget is `interaction-only`, so a low-risk visitor never sees it — it
 * solves silently a moment after load. Someone who clicks Scan inside that
 * window has nothing on screen to "complete", so telling them to complete a
 * challenge would be nonsense. Wait for the token instead, and only fail if it
 * genuinely never arrives.
 *
 * Resolves to the token, `null` when none is needed, or `false` on timeout.
 */
function awaitTurnstileToken(handle, timeoutMs = 9000) {
  const immediate = turnstileTokenFor(handle);
  if (immediate !== false) return Promise.resolve(immediate);

  return new Promise((resolve) => {
    const startedAt = Date.now();
    const poll = () => {
      if (handle.token) return resolve(handle.token);
      // A configuration error is permanent — Turnstile will not retry its way
      // out of a hostname that is not on the allowlist. Waiting out the full
      // timeout would only delay a verdict that is already decided.
      if (handle.error?.fatal) return resolve(false);
      if (Date.now() - startedAt >= timeoutMs) return resolve(false);
      window.setTimeout(poll, 150);
    };
    poll();
  });
}

/**
 * What a Turnstile error code means, in the terms that decide what to say.
 *
 * `scope` answers the only question the copy cares about: whose problem is
 * this? Telling someone to disable their extensions when the real fault is a
 * site key configured for the wrong hostname sends them to fix a machine that
 * was never broken, and hides the bug from us at the same time.
 *
 * Matched by prefix, most specific first — Cloudflare groups its codes into
 * families and only publishes the leading digits for some of them.
 * Reference: developers.cloudflare.com/turnstile/troubleshooting/client-side-errors/
 */
const TURNSTILE_ERROR_RULES = [
  { prefix: "110200", scope: "config", detail: "this hostname is not on the site key's allowed-domains list" },
  { prefix: "110420", scope: "config", detail: "the widget action was rejected" },
  { prefix: "1101", scope: "config", detail: "the site key is not valid" },
  { prefix: "200100", scope: "clock", detail: "this device's clock is out of sync" },
  { prefix: "110500", scope: "browser", detail: "this browser is not supported" },
  { prefix: "110510", scope: "browser", detail: "the browser reported an inconsistent user agent" },
  // Longest prefix wins, so a new rule can be appended without anyone having to
  // notice that "1101" would otherwise have swallowed "110500".
].sort((a, b) => b.prefix.length - a.prefix.length);

/** Normalise whatever `error-callback` was handed into a rule. */
export function classifyTurnstileError(code) {
  const text = typeof code === "string" || typeof code === "number" ? String(code) : "";
  const rule = TURNSTILE_ERROR_RULES.find((candidate) => text.startsWith(candidate.prefix));
  if (rule) return { code: text, scope: rule.scope, detail: rule.detail, fatal: rule.scope === "config" };
  // Everything else — 300***, 600***, network blips — is transient by design and
  // Turnstile retries on its own, so it is not fatal and the visitor's setup
  // really is the likeliest cause.
  return { code: text || "unknown", scope: "environment", detail: "the challenge did not complete", fatal: false };
}

/** Copy for the case where verification never completes. */
const TURNSTILE_TIMEOUT_MESSAGE =
  "Radar could not verify your browser. Reload the page and try again — an extension or network filter may be blocking the check.";

/**
 * What to show when no token arrived.
 *
 * Falls back to the old message when the widget never reported a reason, which
 * is the genuinely ambiguous case: the token simply never turned up and any
 * guess about why would be exactly that.
 */
export function turnstileFailureMessage(handle) {
  const error = handle?.error ?? null;
  if (error === null) return TURNSTILE_TIMEOUT_MESSAGE;
  if (error.scope === "config") {
    return `Radar's own verification setup is wrong — ${error.detail} (Turnstile ${error.code}). That is our bug, not your browser.`;
  }
  if (error.scope === "clock") {
    return `Radar could not verify your browser because ${error.detail} (Turnstile ${error.code}). Correct the system time and reload.`;
  }
  if (error.scope === "browser") {
    return `Radar could not verify this browser — ${error.detail} (Turnstile ${error.code}). Try a current version of Chrome, Firefox, Safari or Edge.`;
  }
  return `Radar could not verify your browser (Turnstile ${error.code}). Reload the page and try again — an extension, VPN or network filter may be blocking the check.`;
}

function navigate(path) {
  history.pushState({}, "", path);
  renderRoute();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function bindLinks() {
  document.querySelectorAll("[data-link]").forEach((link) => {
    link.addEventListener("click", (event) => {
      const url = new URL(link.href);
      if (url.origin !== location.origin) return;
      event.preventDefault();
      navigate(url.pathname + url.search + url.hash);
    });
  });
}

function scanForm(id, compact = false) {
  const buttonPath = compact ? "closing.scanButton" : "hero.scanButton";
  const buttonLabel = compact ? homeContent.closing.scanButton : homeContent.hero.scanButton;
  return `
    <form class="scan-form" id="${id}" novalidate>
      <div class="terminal-input">
        <label for="${id}-url">${escapeHtml(homeContent.terminal.prompt)}&nbsp; <span data-cms="home.json#hero.commandName">${escapeHtml(homeContent.hero.commandName)}</span></label>
        <!-- The input's placeholder is a single space: enough for
             :placeholder-shown to match, invisible on screen. The visible
             resting state is .terminal-ghost, which can carry the block cursor
             that a ::placeholder cannot. -->
        <span class="terminal-field">
          <input id="${id}-url" name="url" type="text" inputmode="url" autocomplete="url" maxlength="255" placeholder=" " aria-label="Website domain to scan" aria-describedby="${id}-message" required />
          <span class="terminal-ghost" aria-hidden="true"><span data-cms="home.json#hero.placeholder">${escapeHtml(homeContent.hero.placeholder)}</span><i class="terminal-cursor"></i></span>
        </span>
      </div>
      <div class="turnstile-slot" id="${id}-turnstile"></div>
      <button class="button" type="submit"><span data-cms="home.json#${buttonPath}">${escapeHtml(buttonLabel)}</span> <span aria-hidden="true">→</span></button>
      <p class="form-message" id="${id}-message" aria-live="polite"></p>
    </form>`;
}

/**
 * `compact` must match the flag the form was rendered with — it decides which
 * authored label the button is restored to after a failed scan. Guessing it
 * from the id worked while there were exactly two forms; /stats made that a
 * third caller silently restoring the wrong copy.
 */
function bindScanForm(id, compact = false) {
  const form = document.querySelector(`#${id}`);
  if (!form) return;

  const requestedTarget = targetFromSearch(location.search);
  if (requestedTarget) form.elements.url.value = requestedTarget;

  let turnstile = null;
  mountTurnstile(form.querySelector(".turnstile-slot"), "scan").then((handle) => { turnstile = handle; });

  const buttonPath = compact ? "closing.scanButton" : "hero.scanButton";
  const buttonLabel = compact ? homeContent.closing.scanButton : homeContent.hero.scanButton;
  const resetScanButton = () => {
    form.querySelector("button").innerHTML =
      `<span data-cms="home.json#${buttonPath}">${escapeHtml(buttonLabel)}</span> <span aria-hidden="true">→</span>`;
  };

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = form.querySelector("button");
    const message = form.querySelector(".form-message");
    const target = normalizeTarget(new FormData(form).get("url") || "");
    if (!target) {
      message.dataset.kind = "error";
      message.textContent = "Enter a domain or website URL.";
      form.querySelector("input").focus();
      return;
    }

    button.disabled = true;
    message.dataset.kind = "success";

    // Recorded here, before the request, so the gap against `scan_completed`
    // shows scans that were attempted and did not finish. The server records
    // every refusal as `scan_blocked` with a reason, so that gap is readable
    // rather than just alarming.
    track("scan_started", { authenticated: Boolean(window.Clerk?.user) });

    let turnstileToken = turnstileTokenFor(turnstile);
    if (turnstileToken === false) {
      button.textContent = "Verifying…";
      message.textContent = "Checking your browser.";
      turnstileToken = await awaitTurnstileToken(turnstile);
      if (turnstileToken === false) {
        message.dataset.kind = "error";
        message.textContent = turnstileFailureMessage(turnstile);
        button.disabled = false;
        resetScanButton();
        return;
      }
    }

    button.textContent = "Scanning…";
    message.textContent = "Reading what the website tells anyone who asks. This can take up to 12 seconds.";

    try {
      const result = await api("/api/scan", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(turnstileToken ? { url: target, turnstileToken } : { url: target }),
      });
      rememberGuestScan(result.report.id);
      navigate(`/scan/${encodeURIComponent(result.report.id)}`);
    } catch (error) {
      message.dataset.kind = "error";
      if (error.code === "quota_exceeded") {
        message.textContent = `${error.message} The limit resets ${formatDate(error.details.resetsAt)}.`;
      } else {
        message.textContent = error.message;
      }
    } finally {
      button.disabled = false;
      // Turnstile tokens are single-use; siteverify consumed this one whether
      // the scan succeeded or not, so a retry needs a fresh challenge.
      turnstile?.reset();
      resetScanButton();
    }
  });
}

function rememberGuestScan(id) {
  try {
    const ids = JSON.parse(localStorage.getItem("radarGuestScans") || "[]");
    localStorage.setItem("radarGuestScans", JSON.stringify([...new Set([id, ...ids])].slice(0, 20)));
  } catch (error) {
    console.warn("Radar could not remember this guest scan.", error);
  }
}

async function claimGuestScans() {
  let ids = [];
  try { ids = JSON.parse(localStorage.getItem("radarGuestScans") || "[]"); } catch (error) { console.warn("Radar could not read remembered guest scans.", error); }
  if (!ids.length) return;
  try {
    await api("/api/scans/claim", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ scanIds: ids }) });
    localStorage.removeItem("radarGuestScans");
  } catch (error) {
    if (error.code !== "unauthorized") console.warn("Radar could not claim guest scans.", error);
  }
}

function terminalPreview() {
  return `
    <div class="terminal-window" aria-label="Example Radar audit">
      <div class="terminal-bar"><span class="window-dots" aria-hidden="true"><i></i><i></i><i></i></span><span data-cms="home.json#terminal.title">${escapeHtml(homeContent.terminal.title)}</span><span></span></div>
      <div class="terminal-body">
        <p class="command"><span data-cms="home.json#terminal.prompt">${escapeHtml(homeContent.terminal.prompt)}</span> <b data-cms="home.json#terminal.command">${escapeHtml(homeContent.terminal.command)}</b></p>
        <div class="terminal-list">
          ${homeContent.terminal.rows.map((row, index) => `
            <div class="terminal-check">
              <span class="terminal-state terminal-state-${row.status === "OK" ? "pass" : "warn"}" aria-hidden="true"></span>
              <span><strong>${index + 1}. <span data-cms="home.json#terminal.rows.${index}.title">${escapeHtml(row.title)}</span></strong><small>Status: <em data-cms="home.json#terminal.rows.${index}.status">${escapeHtml(row.status)}</em></small></span>
            </div>`).join("")}
        </div>
        <div class="terminal-score"><span><span data-cms="home.json#terminal.gradeLabel">${escapeHtml(homeContent.terminal.gradeLabel)}</span> <strong class="grade" data-cms="home.json#terminal.grade">${escapeHtml(homeContent.terminal.grade)}</strong></span><span><span data-cms="home.json#terminal.scoreLabel">${escapeHtml(homeContent.terminal.scoreLabel)}</span> <strong data-cms="home.json#terminal.score">${escapeHtml(homeContent.terminal.score)}</strong> / 100</span></div>
      </div>
    </div>`;
}

function homePage() {
  document.title = homeContent.metadata.title;
  main.innerHTML = `
    <section class="hero" id="scan">
      <div>
        <h1><span data-cms="home.json#hero.firstLine">${escapeHtml(homeContent.hero.firstLine)}</span> <em data-cms="home.json#hero.firstAccent">${escapeHtml(homeContent.hero.firstAccent)}</em> <span data-cms="home.json#hero.secondLine">${escapeHtml(homeContent.hero.secondLine)}</span> <span class="hero-accent" data-cms="home.json#hero.secondAccent">${escapeHtml(homeContent.hero.secondAccent)}</span></h1>
        <!-- The <br> reproduces the authored two-line break at the reference
             width. CSS drops it below 1400px, where the first line wraps on its
             own and a hard break would land mid-clause. -->
        <p class="hero-subhead"><span data-cms="home.json#hero.bodyFirstLine">${escapeHtml(homeContent.hero.bodyFirstLine)}</span><br /> <span data-cms="home.json#hero.bodySecondLine">${escapeHtml(homeContent.hero.bodySecondLine)}</span></p>
        ${scanForm("hero-scan")}
        <div class="proof-row" aria-label="Scan benefits">
          <span class="proof-pill"><i class="proof-icon proof-user" aria-hidden="true"></i><span data-cms="home.json#hero.proofNoSignIn">${escapeHtml(homeContent.hero.proofNoSignIn)}</span></span>
          <span class="proof-pill"><i class="proof-icon proof-bolt" aria-hidden="true"></i><span data-cms="home.json#hero.proofFast">${escapeHtml(homeContent.hero.proofFast)}</span></span>
          <span class="proof-pill"><i class="proof-icon proof-shield" aria-hidden="true"></i><span data-cms="home.json#hero.proofChecks">${escapeHtml(homeContent.hero.proofChecks)}</span></span>
        </div>
      </div>
      ${terminalPreview()}
    </section>

    <section class="section" id="checks">
      <div class="container">
        <p class="section-kicker" data-cms="home.json#checks.kicker">${escapeHtml(homeContent.checks.kicker)}</p>
        <h2 class="section-title" data-cms="home.json#checks.title">${escapeHtml(homeContent.checks.title)}</h2>
        <p class="section-lead" data-cms="home.json#checks.description">${escapeHtml(homeContent.checks.description)}</p>
        <div class="card-grid" id="catalogue-grid" aria-live="polite">
          <article class="card"><h3>Loading checks…</h3><p>Radar is reading the current scan catalogue.</p></article>
        </div>
      </div>
    </section>

    <section class="section">
      <div class="container">
        <p class="section-kicker" data-cms="home.json#exampleReport.kicker">${escapeHtml(homeContent.exampleReport.kicker)}</p>
        <h2 class="section-title" data-cms="home.json#exampleReport.title">${escapeHtml(homeContent.exampleReport.title)}</h2>
        <div class="report-preview">
          <div class="score-card">
            <div><span class="section-kicker" data-cms="home.json#exampleReport.scoreLabel">${escapeHtml(homeContent.exampleReport.scoreLabel)}</span><div class="score-number">78<span>/100</span></div></div>
            <div class="grade-large" data-cms="home.json#exampleReport.grade">${escapeHtml(homeContent.exampleReport.grade)}</div>
            <div class="summary-row">
              <div class="summary-stat"><strong>9</strong><span data-cms="home.json#exampleReport.passed">${escapeHtml(homeContent.exampleReport.passed)}</span></div>
              <div class="summary-stat"><strong>2</strong><span data-cms="home.json#exampleReport.warnings">${escapeHtml(homeContent.exampleReport.warnings)}</span></div>
              <div class="summary-stat"><strong>2</strong><span data-cms="home.json#exampleReport.failed">${escapeHtml(homeContent.exampleReport.failed)}</span></div>
            </div>
          </div>
          <article class="finding-card">
            <div class="finding-head"><div><p class="section-kicker" data-cms="home.json#exampleReport.findingKicker">${escapeHtml(homeContent.exampleReport.findingKicker)}</p><h3 data-cms="home.json#exampleReport.findingTitle">${escapeHtml(homeContent.exampleReport.findingTitle)}</h3></div><span class="status status-warn">WARN</span></div>
            <p data-cms="home.json#exampleReport.findingDescription">${escapeHtml(homeContent.exampleReport.findingDescription)}</p>
            <dl class="evidence"><dt data-cms="home.json#exampleReport.evidenceLabel">${escapeHtml(homeContent.exampleReport.evidenceLabel)}</dt><dd>script-src 'self' 'unsafe-inline'</dd></dl>
          </article>
        </div>
      </div>
    </section>

    <section class="section" id="how-it-works">
      <div class="container">
        <p class="section-kicker" data-cms="home.json#howItWorks.kicker">${escapeHtml(homeContent.howItWorks.kicker)}</p>
        <h2 class="section-title" data-cms="home.json#howItWorks.title">${escapeHtml(homeContent.howItWorks.title)}</h2>
        <div class="steps">
          ${homeContent.howItWorks.steps.map((step, index) => `<article class="step"><h3 data-cms="home.json#howItWorks.steps.${index}.title">${escapeHtml(step.title)}</h3><p data-cms="home.json#howItWorks.steps.${index}.description">${escapeHtml(step.description)}</p></article>`).join("")}
        </div>
      </div>
    </section>

    <section class="section">
      <div class="container">
        <p class="section-kicker" data-cms="home.json#benefits.kicker">${escapeHtml(homeContent.benefits.kicker)}</p>
        <h2 class="section-title" data-cms="home.json#benefits.title">${escapeHtml(homeContent.benefits.title)}</h2>
        <div class="benefit-grid">
          ${homeContent.benefits.items.map((item, index) => `<article class="benefit"><h3 data-cms="home.json#benefits.items.${index}.title">${escapeHtml(item.title)}</h3><p data-cms="home.json#benefits.items.${index}.description">${escapeHtml(item.description)}</p></article>`).join("")}
        </div>
      </div>
    </section>

    <section class="section" id="plans">
      <div class="container">
        <p class="section-kicker" data-cms="home.json#plans.kicker">${escapeHtml(homeContent.plans.kicker)}</p>
        <h2 class="section-title" data-cms="home.json#plans.title">${escapeHtml(homeContent.plans.title)}</h2>
        <div class="plans">
          <article class="plan">
            <span class="plan-label" data-cms="home.json#plans.freeLabel">${escapeHtml(homeContent.plans.freeLabel)}</span><h3 data-cms="home.json#plans.freeTitle">${escapeHtml(homeContent.plans.freeTitle)}</h3>
            <ul>${homeContent.plans.freeFeatures.map((item, index) => `<li data-cms="home.json#plans.freeFeatures.${index}">${escapeHtml(item)}</li>`).join("")}</ul>
            <a class="button button-quiet" href="/account" data-link data-cms="home.json#plans.freeCta">${escapeHtml(homeContent.plans.freeCta)}</a>
          </article>
          <article class="plan plan-featured">
            <span class="plan-label" data-cms="home.json#plans.plusLabel">${escapeHtml(homeContent.plans.plusLabel)}</span><h3 data-cms="home.json#plans.plusTitle">${escapeHtml(homeContent.plans.plusTitle)}</h3>
            <ul>${homeContent.plans.plusFeatures.map((item, index) => `<li data-cms="home.json#plans.plusFeatures.${index}">${escapeHtml(item)}</li>`).join("")}</ul>
            <a class="button" href="/plus" data-link data-cms="home.json#plans.plusCta">${escapeHtml(homeContent.plans.plusCta)}</a>
          </article>
        </div>
      </div>
    </section>

    <section class="section">
      <div class="container">
        <p class="section-kicker" data-cms="home.json#faq.kicker">${escapeHtml(homeContent.faq.kicker)}</p>
        <h2 class="section-title" data-cms="home.json#faq.title">${escapeHtml(homeContent.faq.title)}</h2>
        <div class="faq">
          ${homeContent.faq.items.map((item, index) => `<details><summary data-cms="home.json#faq.items.${index}.question">${escapeHtml(item.question)}</summary><p data-cms="home.json#faq.items.${index}.answer">${escapeHtml(item.answer)}</p></details>`).join("")}
        </div>
      </div>
    </section>

    <section class="section closing">
      <div class="container">
        <p class="section-kicker" data-cms="home.json#closing.kicker">${escapeHtml(homeContent.closing.kicker)}</p>
        <h2 class="section-title" data-cms="home.json#closing.title">${escapeHtml(homeContent.closing.title)}</h2>
        <p class="section-lead" data-cms="home.json#closing.description">${escapeHtml(homeContent.closing.description)}</p>
        ${scanForm("closing-scan", true)}
      </div>
    </section>`;

  bindScanForm("hero-scan");
  bindScanForm("closing-scan", true);
  bindLinks();
  loadCatalogue();
}

async function loadCatalogue() {
  const grid = document.querySelector("#catalogue-grid");
  if (!grid) return;
  try {
    const catalogue = await getCatalogue();
    const groups = {
      "Transport security": ["https", "redirect", "hsts", "tls"],
      "Browser protections": ["content_security", "clickjacking", "content_type", "referrer", "permissions"],
      "Cookies and access": ["cookie", "cors"],
      "Page integrity": ["mixed", "subresource", "sri"],
      "Public disclosure": ["security_txt", "directory", "server", "framework"],
      "Scoring model": [],
    };
    const checks = catalogue.scoring?.checks || [];
    grid.innerHTML = Object.entries(groups).map(([title, terms]) => {
      const count = terms.length ? checks.filter((check) => terms.some((term) => check.id.includes(term))).length : checks.length + (catalogue.scoring?.bonusCheck ? 1 : 0);
      const descriptions = {
        "Transport security": "HTTPS, redirects, and policies that keep browsers on an encrypted connection.",
        "Browser protections": "Headers and directives that limit what page content is allowed to do.",
        "Cookies and access": "Cookie flags and cross-origin rules that control who receives data.",
        "Page integrity": "Mixed content and third-party resource protections visible in the document.",
        "Public disclosure": "Files, headers, and technology details the website reveals publicly.",
        "Scoring model": "The current point budget and grade bands used by the scan engine.",
      };
      return `<article class="card"><h3>${title}</h3><p>${descriptions[title]}</p><span class="check-count">${count} current checks</span></article>`;
    }).join("");
  } catch (error) {
    grid.innerHTML = `<article class="card"><h3>Checks are temporarily unavailable</h3><p>${escapeHtml(error.message)}</p></article>`;
  }
}

// --- The score card --------------------------------------------------------
//
// Every audit ends with something worth posting. `docs/INTENT/METRICS.md` makes
// "scans that produce a shared or saved report" the north star, and a link on
// its own is a weak thing to share — it asks somebody to click before they know
// whether it is interesting. An image says the interesting part up front.
//
// **The card names the website it scanned.** An anonymous "my website scored
// 45/100" is a claim nobody can place; the host is what makes it a result. The
// card still carries only what the report page already shows any visitor with
// the link — a score, a grade and three counts — and never a finding, an
// evidence value or anything describing *how* a site is weak. That line is the
// one that matters and it has not moved: `/scan/:id` stays noindex, and
// `/stats` still publishes counts without naming anyone.
//
// **It is drawn here, not on the server.** No endpoint, no stored image, no
// second place for a report to leak from. A canvas is ~90 lines and the browser
// already has the report.

/** 1200x630 — the size every card renderer on every platform expects. */
const CARD_WIDTH = 1200;
const CARD_HEIGHT = 630;

const CARD_INK = "#050706";
const CARD_PANEL = "#0a0e0c";
const CARD_EDGE = "#26301f";
const CARD_TEXT = "#f4f5f3";
const CARD_MUTED = "#a5aaa4";
const CARD_ACID = "#b8ff00";
const CARD_WARN = "#ffd60a";
const CARD_DANGER = "#ff5c5c";

/**
 * Font stacks written out rather than read from CSS custom properties.
 *
 * Canvas takes a font shorthand string and resolves it itself; it cannot see a
 * `var()`. These mirror `--sans` and `--mono` in global.css, with the same
 * fallbacks, so the card renders in the site's face where it is installed and in
 * a sane one where it is not.
 */
function cardSans(size, weight = 800) {
  return `${weight} ${size}px "Segoe UI Variable Display", "Segoe UI", Inter, Arial, sans-serif`;
}

function cardMono(size, weight = 700) {
  return `${weight} ${size}px "Cascadia Code", Consolas, "Liberation Mono", monospace`;
}

/**
 * The grade's colour.
 *
 * Three bands, not seven: the card is read at thumbnail size on a timeline, and
 * a seven-step gradient is indistinguishable there. Good, middling, bad is the
 * whole message an image has room for.
 */
export function gradeColour(grade) {
  if (grade === "S+" || grade === "S" || grade === "A") return CARD_ACID;
  if (grade === "B" || grade === "C") return CARD_WARN;
  return CARD_DANGER;
}

/** Longest host the card headline will print before it starts to shrink badly. */
const MAX_CARD_HOST = 34;

/**
 * The scanned host as it appears on the card.
 *
 * `www.` comes off because it is noise nobody says out loud, and an over-long
 * host is truncated from the left — the registrable domain is the end of a
 * hostname, so `…checkout.eu-west-1.example.com` keeps the part that identifies
 * the site and drops the part that does not.
 */
export function displayHost(host) {
  const clean = String(host ?? "").trim().replace(/^www\./i, "");
  if (clean.length === 0) return "This website";
  return clean.length <= MAX_CARD_HOST ? clean : `…${clean.slice(-(MAX_CARD_HOST - 1))}`;
}

/**
 * A filename that says what it is once it is sitting in a downloads folder.
 *
 * Slugged from the raw host, not from `displayHost` — the latter substitutes a
 * readable placeholder when there is no host, and "radar-this-website-score-
 * card.png" is not a filename anybody wanted.
 */
export function scoreCardFileName(report) {
  const slug = String(report.target?.host ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return slug.length === 0 ? "radar-score-card.png" : `radar-${slug}-score-card.png`;
}

/**
 * Everything the card and the share text say, derived once.
 *
 * Pure, and exported, so `web/app.test.mjs` can assert the wording and the
 * arithmetic without a canvas or a DOM.
 *
 * `score.max` is always 100, and `score.total` can legitimately be higher: the
 * Permissions-Policy bonus sits above the base budget (see
 * backend/src/scanner/scoring.ts), so a hardened site posts "103/100". That
 * overflow is the point — it is what a bonus is supposed to look like, and it is
 * the most shareable number the card can carry. The card quotes the report's own
 * figures rather than a friendlier denominator, because a card that disagrees
 * with the page it came from is a bug.
 *
 * `brandHost` is Radar's own address for the footer — the advertisement. It is
 * a different thing from the scanned host in the headline, and conflating the
 * two would print the wrong domain on every card.
 */
export function scoreCardCopy(report, brandHost = "radar.hackthe.world") {
  const score = `${report.score.total}/${report.score.max}`;
  const grade = report.score.grade;
  const site = displayHost(report.target?.host);
  const { passed, warnings, failed } = report.summary;

  // A zero is grey, not coloured. "0 failed" in alarm red is the card arguing
  // with itself, and on an S+ card it is the only thing that looks like a
  // problem.
  const tone = (count, colour) => (count === 0 ? CARD_MUTED : colour);
  const tally = [
    { count: passed, label: "passed", colour: tone(passed, CARD_ACID) },
    { count: warnings, label: warnings === 1 ? "warning" : "warnings", colour: tone(warnings, CARD_WARN) },
    { count: failed, label: "failed", colour: tone(failed, CARD_DANGER) },
  ];
  const tallyText = tally.map((part) => `${part.count} ${part.label}`).join(" · ");

  return {
    score,
    grade,
    tally,
    tallyText,
    site,
    headline: `${site} scored ${score} on Radar`,
    gradeLine: `Grade: ${grade}`,
    brandHost,
    /** Read out in place of the canvas, which a screen reader cannot see into. */
    alt: `${site} scored ${score} on Radar. Grade: ${grade}. ${tallyText}.`,
  };
}

/** The post text. One line, because a second one gets cut off on every platform. */
export function shareMessage(copy) {
  return `${copy.site} scored ${copy.score} on Radar. Grade: ${copy.grade} — ${copy.tallyText}.`;
}

/**
 * Share intent URLs.
 *
 * Plain links to each platform's own compose endpoint: no SDK, no widget, no
 * third-party script. A share button that loaded a tracker would be Radar
 * shipping the exact thing its own scan penalises.
 */
export function shareTargets(message, url) {
  return {
    x: `https://x.com/intent/post?text=${encodeURIComponent(message)}&url=${encodeURIComponent(url)}`,
    reddit: `https://www.reddit.com/submit?url=${encodeURIComponent(url)}&title=${encodeURIComponent(message)}`,
  };
}

/** Host of the shareable link, which is the address worth printing on the card. */
export function cardHostFrom(reportUrl, fallback = "radar.hackthe.world") {
  try {
    return new URL(reportUrl).host || fallback;
  } catch {
    return fallback;
  }
}

/** Draw coloured runs along one baseline. Returns where the cursor ended up. */
function drawRuns(ctx, runs, x, y) {
  let cursor = x;
  for (const run of runs) {
    ctx.font = run.font;
    ctx.fillStyle = run.colour;
    ctx.fillText(run.text, cursor, y);
    cursor += ctx.measureText(run.text).width;
  }
  return cursor;
}

function runsWidth(ctx, runs) {
  return runs.reduce((total, run) => {
    ctx.font = run.font;
    return total + ctx.measureText(run.text).width;
  }, 0);
}

/**
 * Largest size at or below `from` that fits `maxWidth`.
 *
 * Measured rather than assumed because the card has to hold both "7/100" and
 * "105/100", in whichever font the viewer's machine actually has. A headline
 * that overflows the canvas is silently clipped, which is the one failure mode
 * nobody would notice before it was posted.
 */
function fitSize(ctx, build, maxWidth, from, to) {
  for (let size = from; size > to; size -= 2) {
    if (runsWidth(ctx, build(size)) <= maxWidth) return size;
  }
  return to;
}

function roundedRect(ctx, x, y, width, height, radius) {
  if (typeof ctx.roundRect === "function") {
    ctx.beginPath();
    ctx.roundRect(x, y, width, height, radius);
    return;
  }
  ctx.beginPath();
  ctx.rect(x, y, width, height);
}

/**
 * Render the card into `canvas`.
 *
 * The same canvas is both the on-page preview and the downloaded PNG, so what
 * somebody sees before they click Download is the file they get — there is no
 * second implementation to drift.
 */
function drawScoreCard(canvas, copy) {
  const ctx = canvas.getContext("2d");
  if (ctx === null) return false;

  canvas.width = CARD_WIDTH;
  canvas.height = CARD_HEIGHT;
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";

  ctx.fillStyle = CARD_INK;
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
  // A hairline edge, so the card still reads as an object on a white timeline
  // instead of bleeding into it.
  ctx.strokeStyle = CARD_EDGE;
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, CARD_WIDTH - 2, CARD_HEIGHT - 2);

  drawRuns(ctx, [
    { text: "RADAR", font: cardSans(42, 900), colour: CARD_TEXT },
    { text: "°", font: cardSans(42, 900), colour: CARD_ACID },
  ], 72, 108);

  // Grade badge, right. Drawn first because the headline column is measured
  // against its left edge.
  const badge = { x: 872, y: 176, size: 256 };
  const accent = gradeColour(copy.grade);
  roundedRect(ctx, badge.x, badge.y, badge.size, badge.size, 22);
  ctx.fillStyle = CARD_PANEL;
  ctx.fill();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 3;
  ctx.stroke();

  const gradeRuns = (size) => [{ text: copy.grade, font: cardMono(size, 900), colour: accent }];
  ctx.textAlign = "center";
  ctx.font = cardMono(fitSize(ctx, gradeRuns, badge.size - 64, 140, 60), 900);
  ctx.fillStyle = accent;
  ctx.fillText(copy.grade, badge.x + badge.size / 2, badge.y + 172);
  ctx.font = cardMono(19, 700);
  ctx.fillStyle = CARD_MUTED;
  ctx.fillText("GRADE", badge.x + badge.size / 2, badge.y + 214);
  ctx.textAlign = "left";

  const column = badge.x - 72 - 56;

  // The host is the subject of the sentence, so it gets the weight; the score
  // is the only accent, because two coloured runs on one line read as a ransom
  // note at thumbnail size.
  const headlineRuns = (size) => [
    { text: copy.site, font: cardSans(size, 800), colour: CARD_TEXT },
    { text: " scored ", font: cardSans(size, 600), colour: CARD_MUTED },
    { text: copy.score, font: cardSans(size, 800), colour: accent },
    { text: " on Radar", font: cardSans(size, 600), colour: CARD_MUTED },
  ];
  const headlineSize = fitSize(ctx, headlineRuns, column, 50, 24);
  drawRuns(ctx, headlineRuns(headlineSize), 72, 268);

  ctx.fillStyle = CARD_ACID;
  ctx.fillRect(72, 296, 320, 6);

  drawRuns(ctx, [
    { text: "Grade: ", font: cardMono(34, 700), colour: CARD_MUTED },
    { text: copy.grade, font: cardMono(34, 900), colour: accent },
  ], 72, 378);

  const tallyRuns = (size) =>
    copy.tally.flatMap((part, index) => [
      ...(index === 0 ? [] : [{ text: "  ·  ", font: cardSans(size, 600), colour: CARD_EDGE }]),
      { text: String(part.count), font: cardSans(size, 800), colour: part.colour },
      { text: ` ${part.label}`, font: cardSans(size, 600), colour: CARD_MUTED },
    ]);
  drawRuns(ctx, tallyRuns(fitSize(ctx, tallyRuns, column, 28, 18)), 72, 446);

  ctx.fillStyle = "#1b231a";
  ctx.fillRect(72, 508, CARD_WIDTH - 144, 2);

  ctx.font = cardMono(25, 700);
  ctx.fillStyle = CARD_ACID;
  ctx.fillText(copy.brandHost, 72, 566);

  ctx.textAlign = "right";
  ctx.font = cardSans(21, 600);
  ctx.fillStyle = CARD_MUTED;
  ctx.fillText("Scan your own site free", CARD_WIDTH - 72, 566);
  ctx.textAlign = "left";

  return true;
}

/** Hand the canvas to the browser as a file. Resolves false if it could not. */
function downloadScoreCard(canvas, fileName) {
  return new Promise((resolve) => {
    if (typeof canvas.toBlob !== "function") return resolve(false);
    canvas.toBlob((blob) => {
      if (blob === null) return resolve(false);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      // Revoked on the next frame rather than immediately: Safari has not
      // finished reading the blob when click() returns, and a revoked URL there
      // downloads a zero-byte file.
      window.setTimeout(() => URL.revokeObjectURL(url), 2000);
      resolve(true);
    }, "image/png");
  });
}

/*
 * "Audit", not "report", in everything a person reads.
 *
 * A report is something you receive. An audit is something that was performed
 * on your site — which is what this is, and it is the word that carries the
 * weight Radar is going for. The API keeps `report` in its field names on
 * purpose: renaming a wire contract to follow a copy decision breaks every
 * client for no gain. `docs/SPEC/API.md` is the contract; this is the voice.
 */
function reportLoading() {
  main.innerHTML = `<section class="page-shell"><div class="container"><div class="loading-panel"><strong>RADAR IS READING THE AUDIT</strong><p>Loading the score, findings, and evidence.</p><div class="progress-track" aria-hidden="true"><span></span></div></div></div></section>`;
}

async function reportPage(id) {
  document.title = "Website security audit — Radar";
  reportLoading();
  try {
    const payload = await api(`/api/scan/${encodeURIComponent(id)}`);
    renderReport(payload);
  } catch (error) {
    const expired = error.code === "report_expired";
    main.innerHTML = `<section class="page-shell"><div class="container"><div class="error-panel"><p class="section-kicker">${expired ? "Audit expired" : "Audit unavailable"}</p><h1>${expired ? "This audit link has expired." : escapeHtml(error.message)}</h1><p>${expired ? "Run a fresh scan to create a new audit." : error.requestId ? `Request ID: ${escapeHtml(error.requestId)}` : "Try again in a moment."}</p><a class="button" href="/#scan">Run a fresh scan</a></div></div></section>`;
  }
}

/**
 * The share block that closes every audit.
 *
 * This exists because `docs/INTENT/METRICS.md` makes "scans that produce a
 * shared or saved report" the north star, and until it did there was no way to
 * share one — the link sat in the address bar and nothing observed it leaving.
 * A metric with no surface behind it is a metric that stays at zero forever.
 *
 * Four actions, because they are four different intentions: send it to the
 * person who owns the site, keep the image, tell a timeline, tell a forum.
 */
/**
 * Grades Radar will render a badge for. Must match `PUBLISHABLE` in
 * `backend/src/lib/badge.ts` — the server is the authority, this is only about
 * whether to offer the snippet. Offering it for a grade the endpoint then
 * refuses to render would hand someone a broken image for their own README.
 */
const BADGE_GRADES = new Set(["S+", "S", "A", "B"]);

/**
 * The badge snippet, shown only to sites that earned one.
 *
 * This is the cheapest distribution Radar has: the badge sits in a README on an
 * indexed page, carries a link back, and is seen by everyone who reads that
 * project. It is offered rather than automatic because the person pasting it is
 * vouching for us on their own page, and that has to be their choice.
 *
 * Below the floor there is no snippet and no mention of one. A "your grade is
 * too low for a badge" prompt would turn the good news into a scolding on the
 * one screen where somebody just found out their site has problems.
 */
function badgeBlock(report) {
  if (!BADGE_GRADES.has(report.score.grade)) return "";
  const host = report.target.host;
  const badgeUrl = `${location.origin}/badge/${encodeURIComponent(host)}.svg`;
  const reportUrl = `${location.origin}/scan/${encodeURIComponent(report.id)}`;
  const markdown = `[![Radar security grade](${badgeUrl})](${reportUrl})`;

  return `<section class="report-extra badge-block" aria-labelledby="badge-title">
    <p class="section-kicker">Badge</p>
    <h2 id="badge-title">Grade ${escapeHtml(report.score.grade)} — put it on the README.</h2>
    <p class="section-lead">The badge reads your latest grade each time it loads, so it stays honest without you doing anything. It never shows a grade below B, on any site.</p>
    <img class="badge-preview" src="${escapeHtml(badgeUrl)}" alt="Radar grade badge for ${escapeHtml(host)}" width="88" height="20" />
    <label class="badge-snippet">
      <span>Markdown</span>
      <input type="text" id="badge-markdown" readonly value="${escapeHtml(markdown)}" spellcheck="false" />
    </label>
    <div class="share-actions">
      <button class="button button-quiet" type="button" id="copy-badge">Copy Markdown</button>
    </div>
  </section>`;
}

function bindBadgeBlock(report) {
  const button = document.querySelector("#copy-badge");
  const field = document.querySelector("#badge-markdown");
  if (!button || !field) return;
  button.addEventListener("click", async () => {
    // select() first so the value is visibly selected even when the clipboard
    // write is refused — the user can then copy it by hand instead of being
    // told "copied" by a button that did nothing.
    field.select();
    try {
      await navigator.clipboard.writeText(field.value);
      button.textContent = "Copied";
      window.setTimeout(() => { button.textContent = "Copy Markdown"; }, 2200);
      track("report_shared", { method: "badge" });
    } catch (error) {
      console.warn("Radar could not write to the clipboard.", error);
      button.textContent = "Press Ctrl+C";
    }
  });
}

function shareBlock() {
  /*
   * No kicker, no headline, no lead. The card carries the website, the score,
   * the grade and the tally in the artefact itself — a paragraph above it
   * describing a picture that is already on screen was furniture, and it was
   * pushing the buttons people came for below the fold.
   */
  return `<section class="share-block" id="share-result" aria-label="Score card">
    <canvas class="share-card" id="score-card" role="img" aria-label=""></canvas>
    <div class="share-actions">
      <button class="button" type="button" id="download-score-card">${ICONS.download} Download score card</button>
      <button class="button button-quiet" type="button" id="copy-report-link">${ICONS.link} Copy report link</button>
      <button class="button button-quiet share-x" type="button" id="share-on-x">${ICONS.x} Share on X</button>
      <button class="button button-quiet share-reddit" type="button" id="share-on-reddit">${ICONS.reddit} Share on Reddit</button>
    </div>
    <p class="share-note" id="share-note" aria-live="polite"></p>
  </section>`;
}

function bindShareBlock(payload) {
  const { report } = payload;
  const reportUrl = payload.reportUrl || location.href;
  const copy = scoreCardCopy(report, cardHostFrom(reportUrl));
  const message = shareMessage(copy);
  const targets = shareTargets(message, reportUrl);
  const note = document.querySelector("#share-note");

  const canvas = document.querySelector("#score-card");
  let cardDrawn = false;
  if (canvas) {
    canvas.setAttribute("aria-label", copy.alt);
    cardDrawn = drawScoreCard(canvas, copy);
    // A canvas that will not draw is a blank rectangle claiming to be a score
    // card. Take it off the page rather than leave the claim standing.
    if (!cardDrawn) canvas.remove();
  }

  const openShare = (name, url) => {
    track("report_shared", { method: name });
    window.open(url, "_blank", "noopener,noreferrer");
  };

  document.querySelector("#share-on-x")?.addEventListener("click", () => openShare("x", targets.x));
  document.querySelector("#share-on-reddit")?.addEventListener("click", () => openShare("reddit", targets.reddit));

  const download = document.querySelector("#download-score-card");
  if (!cardDrawn) download?.remove();
  download?.addEventListener("click", async () => {
    download.disabled = true;
    try {
      const saved = await downloadScoreCard(canvas, scoreCardFileName(report));
      if (saved) {
        track("report_shared", { method: "download_card" });
        if (note) note.textContent = `Saved as ${scoreCardFileName(report)}.`;
      } else {
        showToast("Radar could not save the score card. Right-click the image to save it instead.");
      }
    } finally {
      download.disabled = false;
    }
  });

  document.querySelector("#copy-report-link")?.addEventListener("click", async () => {
    // The Web Share sheet is the better action where it exists — on a phone it
    // reaches the messaging app the developer is actually going to paste into.
    if (navigator.share) {
      try {
        await navigator.share({ title: `RADAR | ${report.target.host} security audit`, text: message, url: reportUrl });
        track("report_shared", { method: "native_share" });
        return;
      } catch (error) {
        // A dismissed share sheet is a choice, not a failure. Fall through to
        // copying only if the sheet could not open at all.
        if (error?.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(reportUrl);
      showToast("Audit link copied.");
      track("report_shared", { method: "copy_link" });
    } catch (error) {
      showToast("Radar could not copy the link. Copy it from the address bar.");
      console.warn("Radar could not write to the clipboard.", error);
    }
  });
}

/**
 * What to say when there is no grade.
 *
 * A grade is a claim about a website. Radar makes none when it never received
 * one, so this copy has to explain an absence without reading as a failure of
 * the website *or* of Radar — in the common case the site is simply refusing to
 * talk to a scanner, which is a defensible thing for it to do.
 */
const unscannableCopy = {
  unreachable: {
    headline: "Radar could not reach this website",
    body: "Nothing answered over HTTPS, so there was no page to examine. There is nothing here to grade.",
  },
  no_page_served: {
    headline: "This website did not serve Radar a page",
    body: "It answered with something other than a homepage — usually bot protection, sometimes a missing or misconfigured root. Everything below describes that response, not the website, which is why there is no grade and no score card.",
  },
};

/**
 * What an owner may change a link's lifetime to.
 *
 * Deliberately coarse. A free-text hours box would let someone type 3, walk
 * away, and spend the afternoon unsure whether they meant hours or days — and
 * every report is permanent until somebody deliberately picks one of these, so
 * the cost of getting the list slightly wrong is zero.
 */
const EXPIRY_CHOICES = [
  { value: "permanent", label: "Never", hours: null },
  { value: "1", label: "In 1 hour", hours: 1 },
  { value: "24", label: "In 24 hours", hours: 24 },
  { value: "168", label: "In 7 days", hours: 168 },
  { value: "720", label: "In 30 days", hours: 720 },
];

function expiryStatusText(expiresAt) {
  return expiresAt
    ? `This audit link stops working ${formatDate(expiresAt)}.`
    : "This audit link is permanent.";
}

/**
 * The link's lifetime, and the control to change it when the reader owns the
 * report and their plan includes it.
 *
 * The sentence states what is true now; the select is an action menu that
 * returns to its placeholder afterwards. That split is on purpose — a select
 * showing the *current* setting would have to invent an answer for a link
 * whose expiry was set before these presets existed, or set by an older one.
 */
/*
 * Which preset, if any, describes the lifetime in force. A permanent link is
 * exactly "Never", so the select can show the truth. An expiry set before these
 * presets existed matches nothing and falls back to the placeholder rather than
 * rounding itself to the nearest option and misreporting when the link dies.
 */
export function currentExpiryChoice(expiresAt, createdAt) {
  if (expiresAt === null || expiresAt === undefined) return "permanent";
  if (!createdAt) return "";
  const hours = Math.round((expiresAt - createdAt) / 3600);
  return EXPIRY_CHOICES.find((choice) => choice.hours === hours)?.value ?? "";
}

function expiryNotice(payload) {
  const status = `<span class="expiry-status">${ICONS.lock}<span class="expiry-text">${escapeHtml(expiryStatusText(payload.expiresAt))}</span></span>`;
  if (!payload.canSetExpiry) return `<div class="expiry-bar" id="expiry-notice">${status}</div>`;

  const selected = currentExpiryChoice(payload.expiresAt, payload.createdAt);
  return `<div class="expiry-bar" id="expiry-notice">
    ${status}
    <label class="expiry-control">
      <span>Expire this link</span>
      <select id="expiry-select">
        <option value="" ${selected ? "" : "selected"} disabled>Choose…</option>
        ${EXPIRY_CHOICES.map((choice) => `<option value="${escapeHtml(choice.value)}" ${choice.value === selected ? "selected" : ""}>${escapeHtml(choice.label)}</option>`).join("")}
      </select>
    </label>
  </div>`;
}

function bindExpiryControl(payload) {
  const select = document.querySelector("#expiry-select");
  if (!select) return;
  const status = document.querySelector("#expiry-notice .expiry-text");

  select.addEventListener("change", async () => {
    const choice = EXPIRY_CHOICES.find((item) => item.value === select.value);
    if (!choice) return;
    const previous = expiryStatusText(payload.expiresAt);
    select.disabled = true;
    status.textContent = "Saving…";

    try {
      const result = await api(`/api/scan/${encodeURIComponent(payload.report.id)}/expiry`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ expiresInHours: choice.hours }),
      });
      payload.expiresAt = result.expiresAt;
      status.textContent = expiryStatusText(result.expiresAt);
    } catch (error) {
      // Restate the lifetime that is still in force. "Something went wrong" on a
      // control like this leaves someone unsure whether the link they just sent
      // a client is about to die, which is the one thing they were deciding.
      status.textContent = `${previous} That change did not save — ${error.message}`;
    } finally {
      select.disabled = false;
    }
  });
}

/**
 * A scan that could not read the website. Rendered instead of a report, never
 * alongside one.
 *
 * Radar used to show the full furniture here — the hero, the filters, the
 * findings list, the technology cards — with the score suppressed and a red
 * notice on top. Every one of those findings described the bot wall that
 * answered instead of the website, so the page read as an audit of a site
 * Radar never actually saw. Someone skimming it came away with conclusions
 * about their own security posture drawn entirely from Cloudflare's challenge
 * page. A confidently wrong report is worse than no report.
 *
 * What is left is the error and the evidence *for the error*: what Radar asked
 * for and what answered. That is not a result, it is the reason there is no
 * result, and withholding it would just make the failure unexplainable.
 */
function renderUnscannable(report, createdAt) {
  const reason = unscannableCopy[report.unscannableReason] || unscannableCopy.no_page_served;
  main.innerHTML = `<section class="page-shell"><div class="container">
    <div class="error-panel">
      <p class="section-kicker">Scan failed</p>
      <h1>${escapeHtml(report.target.host)}</h1>
      <p class="section-lead">${escapeHtml(reason.headline)}</p>
      <p>${escapeHtml(reason.body)}</p>
      <div class="unscannable-evidence">
        <div class="evidence-row"><span>Requested</span><span>${escapeHtml(report.target.url)}</span></div>
        <div class="evidence-row"><span>Answered with</span><span>${escapeHtml(report.meta.httpStatus ?? "no response")}</span></div>
        <div class="evidence-row"><span>Attempted</span><span>${escapeHtml(formatDate(createdAt || Date.parse(report.scannedAt) / 1000))}</span></div>
      </div>
      <p class="locked">There is no grade and no findings for this website, because Radar never received a page to grade.</p>
      <a class="button" href="/#scan">Scan a different website</a>
    </div>
  </div></section>`;
  bindLinks();
}

function renderReport(payload) {
  const { report, createdAt } = payload;
  document.title = `RADAR | ${report.target.host} security audit`;

  // Branch on `outcome`, never on the score: an unscannable report still carries
  // one, and it describes a bot wall.
  if (report.outcome === "unscannable") {
    document.title = `RADAR | ${report.target.host} could not be scanned`;
    renderUnscannable(report, createdAt);
    return;
  }

  const notes = report.meta?.notes || [];
  const scanned = scannedAtParts(createdAt || Date.parse(report.scannedAt) / 1000);
  main.innerHTML = `<section class="page-shell"><div class="container">
    ${/* The card is the thing people take away and post. Putting it under the
          findings meant it was only ever found by whoever scrolled the whole
          report, which is the smallest and least enthusiastic slice of the
          people who would have shared it — and giving it its own panel below
          the headline made it read as a separate offer rather than as the
          result itself. One box: the grade, and the object that carries it. */ ""}
    <div class="report-headline">
      ${/* No kicker. The website's name is the heading, and "Website security
            audit" was a label for a page that says so everywhere else. The score
            leaves this line too — it was set twice within 200px of itself, and
            the grade block is the one that carries it. */ ""}
      <div class="report-hero">
        <div class="report-target"><h1>${escapeHtml(report.target.host)}</h1><div class="report-meta"><span>Scanned ${escapeHtml(scanned.date)}</span><span>${escapeHtml(scanned.time)}</span><span>${Math.round(report.durationMs / 100) / 10}s</span></div></div>
        <div class="report-grade"><strong>${escapeHtml(report.score.grade)}</strong><span>${report.score.total} / ${report.score.max}</span></div>
      </div>
      ${shareBlock()}
      ${expiryNotice(payload)}
    </div>
    ${notes.map((note) => `<div class="notice notice-danger">${escapeHtml(note)}</div>`).join("")}
    ${/* The tally that was here is on the score card a few hundred pixels up,
          and the count below is the same information as a heading. The category
          filters go with it: eight pills to hide rows from a list of thirteen
          cost more attention than reading the thirteen. Each row carries its
          category instead. */ ""}
    <div class="checks-head">
      <h2>Checks <span class="checks-count">${report.findings.length}</span></h2>
      <button class="checks-toggle" type="button" id="expand-all" aria-expanded="false">Expand all ${ICONS.chevron}</button>
    </div>
    <div class="findings">
      ${report.findings.map((finding) => renderFinding(finding, report.limits)).join("")}
    </div>
    ${report.limits.evidenceWithheld ? `<div class="notice">${report.limits.evidenceWithheld} evidence details are hidden on this plan. <a href="/plus" data-link>See Plus early access.</a></div>` : ""}
    <section class="report-tech"><p class="section-kicker">Technology and metadata</p><div class="card-grid">
      <article class="card"><h3>Technology</h3><p>Server: ${escapeHtml(report.technology.server || "Not detected")}<br>CDN: ${escapeHtml(report.technology.cdn || "Not detected")}<br>Frameworks: ${escapeHtml(report.technology.frameworks?.join(", ") || "Not detected")}</p></article>
      <article class="card"><h3>Response</h3><p>HTTP status: ${escapeHtml(report.meta.httpStatus ?? "Unknown")}<br>Final URL: ${escapeHtml(report.target.finalUrl || report.target.url)}</p></article>
      <article class="card"><h3>Engine</h3><p>Version: ${escapeHtml(report.engineVersion)}<br>Audit ID: ${escapeHtml(report.id)}</p></article>
    </div></section>
    ${reportExtras(badgeBlock(report), wallBlock(report, payload))}
  </div></section>`;
  bindLinks();
  bindChecksToggle();
  bindExpiryControl(payload);
  // Unconditional now: an ungraded report never reaches this function at all, it
  // returns through renderUnscannable above. The card carries only a score and a
  // grade, so it must never be rendered for a scan that produced neither — that
  // is how a wrong F ends up on Twitter with no context attached.
  bindShareBlock(payload);
  bindBadgeBlock(report);
  bindWallBlock(report, payload);

  // Only counted when a prompt was genuinely rendered. An "upgrade prompt shown"
  // number that includes pages with no prompt on them makes the click-through
  // rate meaningless.
  if (report.limits.evidenceWithheld) {
    track("upgrade_prompt_shown", { surface: "scan", reason: "evidence_withheld" });
  }
}

function renderFinding(finding, limits) {
  const evidence = finding.evidence?.length
    ? `<div class="finding-evidence">${finding.evidence.map((item) => `<div class="evidence-row"><span>${escapeHtml(item.label)}</span><span>${escapeHtml(item.value)}${item.truncated ? "…" : ""}</span></div>`).join("")}</div>`
    : `<p class="locked">Detailed evidence is not available for this finding on the current plan.</p>`;
  const remediation = finding.remediation
    ? `<h3>How to fix it</h3><p>${escapeHtml(finding.remediation)}</p>`
    : limits.remediationGuidance === false ? `<div class="locked">Remediation guidance is available on Plus.</div>` : "";
  const key = statusKey(finding.status);
  const code = categoryCodes[finding.category];
  const label = code ? `${code}: ${finding.title}` : finding.title;
  /* All closed. Opening the first one made the list start mid-thought, and the
     row it expanded was whichever check happened to sort first, not the one
     that mattered. "Expand all" is there for anyone who wants the lot. */
  return `<details class="finding" data-category="${escapeHtml(finding.category)}">
    <summary>
      <span class="finding-icon status-${key}">${STATUS_ICONS[key]}</span>
      <span class="finding-title">${escapeHtml(label)}</span>
      <span class="status status-${key}">${escapeHtml(statusWords[key])}</span>
      <span class="finding-chevron">${ICONS.chevron}</span>
    </summary>
    <div class="finding-content"><p class="finding-severity">${escapeHtml(categoryNames[finding.category] || finding.category)} · ${escapeHtml(finding.severity)}</p><p>${escapeHtml(finding.description)}</p>${evidence}${remediation}</div>
  </details>`;
}

/*
 * One control for the whole list. It reports what it will do next, not what it
 * just did — and it re-reads the rows on every click, so opening a couple by
 * hand and then pressing it does something predictable.
 */
function bindChecksToggle() {
  const toggle = document.querySelector("#expand-all");
  if (!toggle) return;

  toggle.addEventListener("click", () => {
    const rows = [...document.querySelectorAll(".finding")];
    const expand = rows.some((row) => !row.open);
    rows.forEach((row) => { row.open = expand; });
    toggle.setAttribute("aria-expanded", String(expand));
    toggle.innerHTML = `${expand ? "Collapse all" : "Expand all"} ${ICONS.chevron}`;
  });
}

/*
 * The badge and the Wall of Fame offer sit on one line. Both are optional — the
 * badge needs a B or better, the wall needs an A and an owner — so this takes
 * whatever survives and lays out one column or two. Nothing renders when
 * neither qualifies, rather than an empty rule across the page.
 */
function reportExtras(...blocks) {
  const present = blocks.filter(Boolean);
  if (!present.length) return "";
  return `<div class="report-extras" data-count="${present.length}">${present.join("")}</div>`;
}

async function accountPage() {
  document.title = "Account — Radar";
  main.innerHTML = `<section class="page-shell"><div class="container"><div class="loading-panel"><strong>LOADING ACCOUNT</strong><p>Reading your plan, quota, and saved websites.</p><div class="progress-track" aria-hidden="true"><span></span></div></div></div></section>`;
  try {
    await initClerk().catch((error) => console.warn("Radar sign-in is unavailable.", error));
    const account = await api("/api/me");
    if (!account.authenticated) {
      main.innerHTML = `<section class="page-shell"><div class="container"><div class="empty-panel"><p class="section-kicker">Radar account</p><h1>Keep your scans and save the sites you ship.</h1><p>Scanning works without an account. Audit links are permanent either way. An account keeps the history, raises the daily limit to 10, and lets you save the sites you ship.</p><div class="turnstile-slot turnstile-slot-visible" id="auth-turnstile"></div><button class="button" id="clerk-sign-in" type="button">Sign in or create an account</button><p class="form-message" id="auth-message" aria-live="polite"></p></div></div></section>`;
      bindClerkButton();
      return;
    }
    renderAccount(account);
  } catch (error) {
    main.innerHTML = `<section class="page-shell"><div class="container"><div class="error-panel"><p class="section-kicker">Account unavailable</p><h1>${escapeHtml(error.message)}</h1><button class="button button-quiet" type="button" id="retry-account">Try again</button></div></div></section>`;
    document.querySelector("#retry-account")?.addEventListener("click", accountPage);
  }
}

function renderAccount(account) {
  const quota = account.quota || { remaining: 0, limit: 0, used: 0 };
  // An operator's daily limit does not apply, so the number that matters is not
  // "how many left" — there is no bottom to count towards.
  const remainingLabel = quota.unmetered ? "&#8734;" : String(quota.remaining);
  const remainingCaption = quota.unmetered ? "Scans today (unmetered)" : "Scans remaining today";
  main.innerHTML = `<section class="page-shell"><div class="container">
    <div class="page-header"><div><p class="section-kicker">Radar account</p><h1>${escapeHtml(accountDisplayName(account.user))}</h1><p>Your scan allowance, recent audits, and saved websites.</p></div><button class="button button-quiet" id="clerk-sign-out" type="button">Sign out</button></div>
    <div class="account-grid">
      <aside class="card"><p class="section-kicker">Current plan</p><h2>${escapeHtml(account.plan)}</h2><div class="metric-grid"><div class="metric"><strong>${remainingLabel}</strong><span>${remainingCaption}</span></div><div class="metric"><strong>${account.capabilities.savedSites}</strong><span>Saved website limit</span></div></div><a class="button" href="/plus" data-link>Reserve Plus early access</a></aside>
      <div>
        <p class="section-kicker">Recent audits</p>
        <div class="data-list">${account.recentScans?.length ? account.recentScans.map((scan) => `<div class="data-row"><span><strong>${escapeHtml(scan.targetHost)}</strong><small>${scan.outcome === "unscannable" ? "Not graded" : `Grade ${escapeHtml(scan.grade)}`} · ${escapeHtml(formatDate(scan.createdAt))}</small></span><a href="/scan/${encodeURIComponent(scan.id)}" data-link>Open audit</a></div>`).join("") : `<div class="empty-panel">No audits yet.</div>`}</div>
        <p class="section-kicker" style="margin-top:36px">Saved websites</p>
        <div class="data-list">${account.savedSites?.length ? account.savedSites.map((site) => `<div class="data-row"><span><strong>${escapeHtml(site.label || site.host)}</strong><small>${escapeHtml(site.host)}</small></span><button class="button button-danger" type="button" data-remove-site="${escapeHtml(site.id)}">Remove</button></div>`).join("") : `<div class="empty-panel">No saved websites yet.</div>`}</div>
      </div>
    </div>
  </div></section>`;
  bindLinks();
  bindClerkButton();
  document.querySelectorAll("[data-remove-site]").forEach((button) => button.addEventListener("click", async () => {
    button.disabled = true;
    try { await api(`/api/sites/${encodeURIComponent(button.dataset.removeSite)}`, { method: "DELETE" }); await accountPage(); }
    catch (error) { button.disabled = false; showToast(error.message); }
  }));
}

function bindClerkButton() {
  const signIn = document.querySelector("#clerk-sign-in");
  const turnstileReady = mountTurnstile(document.querySelector("#auth-turnstile"), "sign-in", () => {}, "always");

  signIn?.addEventListener("click", async () => {
    const message = document.querySelector("#auth-message");
    const setMessage = (text, kind = "error") => {
      if (!message) return;
      message.dataset.kind = kind;
      message.textContent = text;
    };

    signIn.disabled = true;
    track("signin_started", { from_surface: currentSurface() });
    let turnstile = null;
    try {
      turnstile = await turnstileReady;
      let turnstileToken = turnstileTokenFor(turnstile);
      if (turnstileToken === false) {
        setMessage("Checking your browser.", "success");
        turnstileToken = await awaitTurnstileToken(turnstile);
        if (turnstileToken === false) {
          setMessage(turnstileFailureMessage(turnstile));
          return;
        }
      }

      // Verified server-side before Clerk's UI opens. This gates Radar's own
      // account-creation path; Clerk's hosted pages are covered by Clerk's
      // built-in bot protection, not by this. See backend/src/routes/challenge.ts.
      await api("/api/auth/challenge", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(turnstileToken ? { turnstileToken } : {}),
      });
      // Tokens are single-use. Reset after a successful gate too, so closing
      // Clerk and trying again does not resend an already-consumed token.
      turnstile?.reset();
      const clerk = await initClerk();
      if (clerk?.openSignIn) return clerk.openSignIn();
      setMessage("Sign-in is not configured in this environment yet.");
    } catch (error) {
      setMessage(error.message);
      turnstile?.reset();
    } finally {
      signIn.disabled = false;
    }
  });
  document.querySelector("#clerk-sign-out")?.addEventListener("click", async () => {
    try {
      const clerk = await initClerk();
      if (clerk?.signOut) { await clerk.signOut(); navigate("/"); }
      else showToast("Sign-out is not configured in this environment yet.");
    } catch (error) {
      showToast(error.message);
    }
  });
}

async function plusPage() {
  document.title = "Plus early access — Radar";
  main.innerHTML = `<section class="page-shell"><div class="container"><div class="reservation-layout">
    <div><p class="section-kicker">Plus early access</p><h1 class="section-title">Go deeper on websites you own.</h1><p class="section-lead">Reserve a place for advanced discovery, remediation guidance, scheduled scans, alerts, and exports.</p><div class="seat-count" id="seat-count"><strong>—</strong><span>Checking current availability…</span></div></div>
    <form class="form-card" id="plus-form" novalidate>
      <div class="form-grid">
        <div class="field"><label for="plus-email">Email</label><input id="plus-email" name="email" type="email" autocomplete="email" required /></div>
        <div class="field"><label for="plus-type">Customer type</label><select id="plus-type" name="customerType" required><option value="">Choose one</option><option value="individual">Individual</option><option value="freelancer">Freelancer</option><option value="agency">Agency</option><option value="startup">Startup</option><option value="enterprise">Enterprise</option><option value="other">Other</option></select></div>
        <div class="field field-full"><label for="plus-domain">Website domain <span class="section-kicker">Optional</span></label><input id="plus-domain" name="domain" type="text" inputmode="url" maxlength="255" placeholder="example.com" /></div>
        <div class="field field-full"><label for="plus-use">How would you use Radar? <span class="section-kicker">Optional</span></label><textarea id="plus-use" name="intendedUse" maxlength="1000"></textarea></div>
        <div class="field field-full"><label for="plus-feature">Which Plus feature matters most? <span class="section-kicker">Optional</span></label><input id="plus-feature" name="mostWantedFeature" maxlength="200" /></div>
      </div>
      <div class="turnstile-slot turnstile-slot-visible" id="plus-turnstile"></div>
      <div class="form-actions"><button class="button" type="submit">Reserve early access</button><p class="form-message" id="plus-message" aria-live="polite"></p></div>
    </form>
  </div></div></section>`;
  loadPlusStatus();
  const form = document.querySelector("#plus-form");
  mountTurnstile(form.querySelector(".turnstile-slot"), "plus-reserve", () => {}, "always").then((handle) => { form.__turnstile = handle; });
  form.addEventListener("submit", reservePlus);
}

async function loadPlusStatus() {
  const seat = document.querySelector("#seat-count");
  try {
    const status = await api("/api/plus/status");
    seat.innerHTML = `<strong>${status.remaining}</strong><span>${status.open ? `of ${status.seats} early-access places remain` : "Early-access reservations are currently closed"}</span>`;
  } catch (error) {
    seat.innerHTML = `<strong>—</strong><span>${escapeHtml(error.message)}</span>`;
  }
}

async function reservePlus(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const message = form.querySelector(".form-message");
  const button = form.querySelector("button");
  if (!form.reportValidity()) return;

  const turnstile = form.__turnstile ?? null;
  button.disabled = true;
  message.dataset.kind = "success";
  message.textContent = "";

  let turnstileToken = turnstileTokenFor(turnstile);
  if (turnstileToken === false) {
    message.textContent = "Checking your browser.";
    turnstileToken = await awaitTurnstileToken(turnstile);
    if (turnstileToken === false) {
      message.dataset.kind = "error";
      message.textContent = turnstileFailureMessage(turnstile);
      button.disabled = false;
      return;
    }
  }

  const data = Object.fromEntries(new FormData(form));
  Object.keys(data).forEach((key) => { if (!data[key]) delete data[key]; });
  if (turnstileToken) data.turnstileToken = turnstileToken;
  message.textContent = "";
  try {
    const result = await api("/api/plus/reserve", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(data) });
    message.dataset.kind = "success";
    message.textContent = result.alreadyReserved ? "Your reservation details were updated." : `Your place is reserved. You are number ${result.position}.`;
    loadPlusStatus();
  } catch (error) {
    message.dataset.kind = "error";
    message.textContent = error.message;
  } finally {
    button.disabled = false;
    turnstile?.reset();
  }
}

// --- Operator dashboard ----------------------------------------------------

const ADMIN_RANGES = [7, 30, 90];

function percent(value) {
  return value === null ? "—" : `${Math.round(value * 1000) / 10}%`;
}

/** A metric tile. `hint` says how to read the number, not what it is called. */
function statTile(label, value, hint = "") {
  return `<div class="stat-tile"><strong>${escapeHtml(String(value))}</strong><span>${escapeHtml(label)}</span>${hint ? `<small>${escapeHtml(hint)}</small>` : ""}</div>`;
}

/**
 * Daily bars, drawn in CSS.
 *
 * No chart library: one would be a third-party script on a site whose whole
 * argument is that third-party scripts are worth being suspicious of, and it
 * would have to be allowed in Radar's own CSP.
 */
function dailyChart(daily) {
  if (!daily.length) return `<p class="admin-empty">No events recorded in this window yet.</p>`;
  const peak = Math.max(1, ...daily.map((point) => Math.max(point.visitors, point.pageViews)));
  return `<div class="admin-chart" role="img" aria-label="Visitors and scans per day">
    ${daily.map((point) => `
      <div class="admin-bar" title="${escapeHtml(point.day)}: ${point.visitors} visitors, ${point.pageViews} page views, ${point.scans} scans">
        <span class="admin-bar-views" style="height:${Math.round((point.pageViews / peak) * 100)}%"></span>
        <span class="admin-bar-visitors" style="height:${Math.round((point.visitors / peak) * 100)}%"></span>
      </div>`).join("")}
  </div>
  <div class="admin-legend"><span><i class="key key-visitors"></i>Visitors</span><span><i class="key key-views"></i>Page views</span><span>${escapeHtml(daily[0].day)} → ${escapeHtml(daily[daily.length - 1].day)}</span></div>`;
}

function countTable(rows, emptyMessage) {
  if (!rows.length) return `<p class="admin-empty">${escapeHtml(emptyMessage)}</p>`;
  const peak = Math.max(...rows.map((row) => row.count));
  return `<div class="admin-rows">${rows.map((row) => `
    <div class="admin-row"><span>${escapeHtml(row.name)}</span><span class="admin-row-bar"><i style="width:${Math.round((row.count / peak) * 100)}%"></i></span><strong>${row.count}</strong></div>`).join("")}</div>`;
}

async function adminPage() {
  document.title = "Dashboard — Radar";
  const days = ADMIN_RANGES.includes(Number(new URLSearchParams(location.search).get("days")))
    ? Number(new URLSearchParams(location.search).get("days"))
    : 30;

  main.innerHTML = `<section class="page-shell"><div class="container"><div class="loading-panel"><strong>LOADING DASHBOARD</strong><p>Reading visitors, scans and reservations.</p><div class="progress-track" aria-hidden="true"><span></span></div></div></div></section>`;

  let stats;
  try {
    await initClerk().catch((error) => console.warn("Radar sign-in is unavailable.", error));
    stats = await api(`/api/stats?days=${days}`);
  } catch (error) {
    // The endpoint answers 404 rather than 403 so it does not confirm itself to
    // a stranger, which means "not signed in" and "not an operator" look
    // identical here. Say both — and, when there is a session, show its Clerk id.
    //
    // That id is the exact string `ADMIN_CLERK_USER_IDS` wants, and reading it
    // from ClerkJS costs nothing and leaks nothing: it is the viewer's own id,
    // which their browser already holds. The alternative is sending whoever set
    // this up into the Clerk dashboard to copy it by hand.
    const clerk = await initClerk().catch(() => null);
    const clerkUserId = clerk?.user?.id ?? null;
    main.innerHTML = `<section class="page-shell"><div class="container"><div class="error-panel">
      <p class="section-kicker">Dashboard</p>
      <h1>This dashboard is not available for this account.</h1>
      ${clerkUserId
        ? `<p>You are signed in, but this account is not an operator. Add its Clerk id to <code>ADMIN_CLERK_USER_IDS</code> in <code>wrangler.toml</code> and deploy:</p><p><code class="admin-id">${escapeHtml(clerkUserId)}</code></p>`
        : `<p>Sign in with the operator account first.</p>`}
      <a class="button button-quiet" href="/account" data-link>Go to account</a>
    </div></div></section>`;
    bindLinks();
    return;
  }

  renderAdmin(stats, days);
}

function renderAdmin(stats, days) {
  const { totals, conversion, scans, reservations, accounts, window: range } = stats;

  main.innerHTML = `<section class="page-shell"><div class="container">
    <div class="page-header">
      <div><p class="section-kicker">Operator dashboard</p><h1>Is this worth continuing?</h1><p>${escapeHtml(range.from)} to ${escapeHtml(range.to)} · ${range.days} days · raw events kept for ${stats.retentionDays} days.</p></div>
      <div class="filters">${ADMIN_RANGES.map((option) => `<button class="filter" type="button" data-days="${option}" aria-pressed="${String(option === days)}">${option}d</button>`).join("")}</div>
    </div>

    <div class="stat-grid">
      ${statTile("Visitors", totals.visitors, "Summed per day")}
      ${statTile("Page views", totals.pageViews)}
      ${statTile("Scans completed", totals.scansCompleted)}
      ${statTile("Scans blocked", totals.scansBlocked, "Quota, bot check or bad target")}
      ${statTile("Audits opened", totals.reportsViewed)}
      ${statTile("Audits shared", totals.reportsShared, "North star")}
      ${statTile("Accounts created", totals.accountsCreated)}
      ${statTile("Plus reservations", reservations.total, "All time")}
    </div>

    <p class="admin-note">${escapeHtml(range.note)}</p>

    <section class="section">
      <p class="section-kicker">Traffic</p>
      ${dailyChart(stats.daily)}
    </section>

    <div class="account-grid">
      <div>
        <p class="section-kicker">Funnel</p>
        <div class="admin-rows">
          <div class="admin-row"><span>Visitor → started a scan</span><span></span><strong>${percent(conversion.visitorToScan)}</strong></div>
          <div class="admin-row"><span>Scan → audit opened again</span><span></span><strong>${percent(conversion.scanToReportView)}</strong></div>
          <div class="admin-row"><span>Visitor → account</span><span></span><strong>${percent(conversion.visitorToAccount)}</strong></div>
          <div class="admin-row"><span>Visitor → Plus reservation</span><span></span><strong>${percent(conversion.visitorToReservation)}</strong></div>
        </div>
        <p class="section-kicker" style="margin-top:36px">Scans in window</p>
        <div class="metric-grid">
          <div class="metric"><strong>${scans.total}</strong><span>Total</span></div>
          <div class="metric"><strong>${scans.distinctHosts}</strong><span>Distinct websites</span></div>
          <div class="metric"><strong>${scans.medianScore ?? "—"}</strong><span>Median score</span></div>
          <div class="metric"><strong>${scans.guest} / ${scans.account}</strong><span>Guest / account</span></div>
        </div>
        <p class="section-kicker" style="margin-top:36px">Grades awarded</p>
        ${countTable(scans.byGrade, "No scans in this window.")}
      </div>
      <div>
        <p class="section-kicker">Most wanted Plus feature</p>
        <p class="admin-hint">Written by people who reserved a place. The most direct answer available to "what should we build next".</p>
        ${reservations.mostWantedFeature.length
          ? `<div class="data-list">${reservations.mostWantedFeature.map((entry) => `<div class="data-row"><span><strong>${escapeHtml(entry.text)}</strong><small>${escapeHtml(formatDate(entry.at))}</small></span></div>`).join("")}</div>`
          : `<p class="admin-empty">No reservations with an answer yet.</p>`}
        <p class="section-kicker" style="margin-top:36px">Customer type</p>
        ${countTable(reservations.byCustomerType, "No reservations yet.")}
        <p class="section-kicker" style="margin-top:36px">Accounts</p>
        <div class="metric-grid">
          <div class="metric"><strong>${accounts.total}</strong><span>Total</span></div>
          <div class="metric"><strong>${accounts.createdInWindow}</strong><span>New in window</span></div>
          <div class="metric"><strong>${accounts.withAScan}</strong><span>Ran a scan</span></div>
        </div>
      </div>
    </div>

    <div class="account-grid">
      <div><p class="section-kicker">Referrers</p>${countTable(stats.referrers, "No external referrers recorded. Direct traffic and links stripped of a referrer both land here as nothing.")}</div>
      <div><p class="section-kicker">Countries</p>${countTable(stats.countries, "No country data recorded yet.")}</div>
    </div>

    <section class="section">
      <p class="section-kicker">Every event</p>
      ${countTable(stats.events, "Nothing recorded yet.")}
    </section>
  </div></section>`;

  bindLinks();
  document.querySelectorAll("[data-days]").forEach((button) => {
    button.addEventListener("click", () => navigate(`/admin?days=${button.dataset.days}`));
  });
}

// --- Public stats (/stats) -------------------------------------------------
//
// The one page Radar can publish that argues for itself without a claim in it.
// "Most websites score badly" is an assertion; a ladder with the counts on it
// is the same sentence a reader reaches on their own.
//
// Aggregate only, and that is enforced at the endpoint, not here:
// `GET /api/public/stats` returns counts per grade and nothing else. A public
// page naming which domains hold an F would be a target list assembled out of
// other people's scans.

/** Tone per grade band. Matches `gradeColour` on the score card. */
function gradeTone(grade) {
  if (grade === "S+" || grade === "S" || grade === "A") return "pass";
  if (grade === "B" || grade === "C") return "warn";
  return "fail";
}

/**
 * Bar widths.
 *
 * Scaled against the largest band rather than the total, so a distribution
 * where one grade holds 80% still shows the small bands as something a reader
 * can see and compare. The percentage next to each bar carries the true share,
 * so nothing is being overstated by the drawing.
 */
export function gradeLadderRows(bands) {
  const peak = Math.max(1, ...bands.map((band) => band.sites));
  return bands.map((band) => ({
    grade: band.grade,
    sites: band.sites,
    tone: gradeTone(band.grade),
    width: Math.round((band.sites / peak) * 100),
    share: band.sites === 0 ? "0%" : `${Math.max(0.1, Math.round(band.share * 1000) / 10)}%`,
  }));
}

async function statsPage() {
  document.title = "Live grade distribution — Radar";
  main.innerHTML = `<section class="page-shell"><div class="container"><div class="loading-panel"><strong>READING THE LADDER</strong><p>Counting how many websites sit on each grade.</p><div class="progress-track" aria-hidden="true"><span></span></div></div></div></section>`;
  try {
    renderStats(await api("/api/public/stats"));
  } catch (error) {
    main.innerHTML = `<section class="page-shell"><div class="container"><div class="error-panel"><p class="section-kicker">Stats unavailable</p><h1>${escapeHtml(error.message)}</h1><p>Try again in a moment.</p><a class="button" href="/#scan" data-link>Run a scan</a></div></div></section>`;
    bindLinks();
  }
}

function renderStats(stats) {
  const rows = gradeLadderRows(stats.grades || []);
  const total = stats.sites || 0;

  main.innerHTML = `<section class="page-shell"><div class="container">
    <div class="page-header">
      <div>
        <p class="section-kicker">Live · every website Radar has scanned</p>
        <h1>How the web is scoring.</h1>
        <p>Each website counted once, on the grade of its most recent scan. No website is named here, and none ever will be.</p>
      </div>
      <div class="stats-total"><strong>${total}</strong><span>${total === 1 ? "website graded" : "websites graded"}</span></div>
    </div>

    ${total === 0
      ? `<div class="empty-panel"><p class="section-kicker">Nothing to plot yet</p><h2>No website has been graded so far.</h2><p>The ladder fills in as scans run. Be the first line on it.</p></div>`
      : `<div class="grade-ladder">${rows.map((row) => `
        <div class="grade-band" data-tone="${row.tone}">
          <span class="grade-band-letter">${escapeHtml(row.grade)}</span>
          <span class="grade-band-bar"><i style="width:${row.width}%"></i></span>
          <span class="grade-band-count"><strong>${row.sites}</strong><small>${escapeHtml(row.share)}</small></span>
        </div>`).join("")}</div>`}

    <div class="stats-legend">
      <span><i class="key key-pass"></i>S+, S and A — the site is doing the work</span>
      <span><i class="key key-warn"></i>B and C — protections present, gaps left</span>
      <span><i class="key key-fail"></i>D and F — something a browser relies on is missing</span>
    </div>

    <p class="admin-note">Radar grades what a website tells anyone who asks: its headers, its cookies, its transport and its public files. A grade is a reading of that configuration at one moment, not a statement about whether a site has been broken into.</p>

    <section class="section closing">
      <p class="section-kicker" data-cms="home.json#closing.kicker">${escapeHtml(homeContent.closing.kicker)}</p>
      <h2 class="section-title">Find your line on this chart.</h2>
      <p class="section-lead" data-cms="home.json#closing.description">${escapeHtml(homeContent.closing.description)}</p>
      ${scanForm("stats-scan", true)}
    </section>
  </div></section>`;

  bindLinks();
  bindScanForm("stats-scan", true);
}

// --- Wall of Fame ----------------------------------------------------------

/**
 * Grades the wall lists. Must match `WALL_GRADES` in `backend/src/data/wall.ts`.
 *
 * Higher than the badge floor, which goes down to B. A leaderboard everyone
 * qualifies for is a directory.
 */
const WALL_GRADES = new Set(["S+", "S", "A"]);

async function wallPage() {
  document.title = "Wall of Fame — Radar";
  main.innerHTML = `<section class="page-shell"><div class="container"><div class="loading-panel"><strong>LOADING WALL</strong><p>Reading the sites that opted in.</p><div class="progress-track" aria-hidden="true"><span></span></div></div></div></section>`;

  let payload;
  try {
    payload = await api("/api/wall");
  } catch (error) {
    main.innerHTML = `<section class="page-shell"><div class="container"><div class="error-panel"><p class="section-kicker">Wall of Fame</p><h1>${escapeHtml(error.message)}</h1><button class="button button-quiet" type="button" id="retry-wall">Try again</button></div></div></section>`;
    document.querySelector("#retry-wall")?.addEventListener("click", wallPage);
    return;
  }

  const entries = payload.entries || [];

  main.innerHTML = `<section class="page-shell"><div class="container">
    <div class="page-header"><div>
      <p class="section-kicker">Wall of Fame</p>
      <h1 class="section-title">Sites that got it right.</h1>
      <p class="section-lead">Every site here scored ${[...WALL_GRADES].join(", ")} and asked to be listed. Grades are read live from each site's most recent scan, so a site that slips below ${[...WALL_GRADES].pop()} drops off this page on its own.</p>
    </div></div>
    ${
      entries.length === 0
        ? `<div class="empty-panel"><h2>Nobody is on the wall yet.</h2><p>Scan a site you own. If it grades A or better, you will be offered a place.</p><a class="button" href="/#scan" data-link>Run a scan</a></div>`
        : `<div class="wall-grid">${entries.map(wallCard).join("")}</div>`
    }
    <div class="wall-cta">
      <h2>Think your site belongs here?</h2>
      <p>Scan it. The offer appears on the report when the grade qualifies.</p>
      <a class="button" href="/#scan" data-link>Scan your site</a>
    </div>
  </div></section>`;
  bindLinks();
}

function wallCard(entry) {
  return `<article class="wall-card">
    <span class="wall-grade wall-grade-${escapeHtml(entry.grade.replace("+", "plus").toLowerCase())}">${escapeHtml(entry.grade)}</span>
    <h2>${escapeHtml(entry.host)}</h2>
    <p>${escapeHtml(entry.score)} / 100 · scanned ${escapeHtml(formatDate(entry.scannedAt))}</p>
    <a href="/scan/${encodeURIComponent(entry.scanId)}" data-link>Read the audit</a>
  </article>`;
}

/**
 * The opt-in, offered on a report the viewer owns whose grade qualifies.
 *
 * Rendered as a question rather than a switch because the answer publishes a
 * domain name on a page Radar controls. That is a decision someone should make
 * once, deliberately, with the consequence written next to the button — not
 * something they discover they agreed to.
 */
function wallBlock(report, payload) {
  if (!payload.isOwner || !WALL_GRADES.has(report.score.grade)) return "";
  return `<section class="report-extra wall-optin" aria-labelledby="wall-optin-title" data-host="${escapeHtml(report.target.host)}">
    <p class="section-kicker">Wall of Fame</p>
    <h2 id="wall-optin-title">Grade ${escapeHtml(report.score.grade)} — add this to our Wall of Fame?</h2>
    <p class="section-lead">This publishes <strong>${escapeHtml(report.target.host)}</strong> and its grade on <a href="/wall-of-fame" data-link>a public page</a>, with a link to this audit. The grade shown is always read from the latest scan, so it stays accurate. You can remove it at any time.</p>
    <div class="share-actions">
      <button class="button" type="button" id="wall-join">Add to the Wall of Fame</button>
      <button class="button button-quiet" type="button" id="wall-leave" hidden>Remove from the wall</button>
    </div>
    <p class="form-message" id="wall-message" aria-live="polite"></p>
  </section>`;
}

function bindWallBlock(report, payload) {
  const join = document.querySelector("#wall-join");
  const leave = document.querySelector("#wall-leave");
  const message = document.querySelector("#wall-message");
  if (!join || !leave || !message) return;

  const show = (listed) => {
    join.hidden = listed;
    leave.hidden = !listed;
  };

  join.addEventListener("click", async () => {
    join.disabled = true;
    message.dataset.kind = "success";
    message.textContent = "Adding…";
    try {
      await api("/api/wall", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ scanId: report.id }),
      });
      message.textContent = "Listed. Thank you — it is on the wall now.";
      show(true);
    } catch (error) {
      message.dataset.kind = "error";
      message.textContent = error.code === "unauthorized"
        ? "Sign in first — a listing is attached to an account so it can be removed later."
        : error.message;
    } finally {
      join.disabled = false;
    }
  });

  leave.addEventListener("click", async () => {
    leave.disabled = true;
    message.dataset.kind = "success";
    message.textContent = "Removing…";
    try {
      await api(`/api/wall/${encodeURIComponent(report.target.host)}`, { method: "DELETE" });
      message.textContent = "Removed. It is no longer listed.";
      show(false);
    } catch (error) {
      message.dataset.kind = "error";
      message.textContent = error.message;
    } finally {
      leave.disabled = false;
    }
  });
}

// --- Comparison pages ------------------------------------------------------

/**
 * A /vs/<slug> page, rendered entirely from `content/vs.json`.
 *
 * Every visible string carries a `data-cms` path, so the whole page is editable
 * in the CMS without touching this file. Nothing here supplies copy or a
 * fallback for missing copy — an empty field renders empty, which makes an
 * unfinished page obvious to whoever is writing it rather than hiding behind
 * placeholder text that could ship by accident.
 */
function vsPage(slug) {
  const shared = vsContent?.shared ?? {};
  const page = vsContent?.pages?.[slug];

  if (!page) {
    notFoundPage();
    return;
  }

  const path = `vs.json#pages.${slug}`;
  document.title = page.metaTitle || `Radar vs ${page.competitorName || slug}`;
  const description = document.querySelector('meta[name="description"]');
  if (description && page.metaDescription) description.setAttribute("content", page.metaDescription);

  const paragraphs = (items, cmsPath) =>
    (items ?? []).map((text, index) => `<p data-cms="${cmsPath}.${index}">${escapeHtml(text)}</p>`).join("");

  main.innerHTML = `<section class="page-shell"><div class="container vs-page">
    <div class="page-header"><div>
      <p class="section-kicker" data-cms="vs.json#shared.kicker">${escapeHtml(shared.kicker)}</p>
      <h1 class="section-title" data-cms="${path}.title">${escapeHtml(page.title)}</h1>
      <p class="section-lead" data-cms="${path}.lead">${escapeHtml(page.lead)}</p>
    </div></div>

    <div class="vs-prose">${paragraphs(page.intro, `${path}.intro`)}</div>

    ${
      (page.table?.rows ?? []).length === 0
        ? ""
        : `<div class="vs-table-wrap"><table class="vs-table">
      <thead><tr>
        <th scope="col" data-cms="vs.json#shared.tableFeatureHeading">${escapeHtml(shared.tableFeatureHeading)}</th>
        <th scope="col" data-cms="vs.json#shared.radarLabel">${escapeHtml(shared.radarLabel)}</th>
        <th scope="col" data-cms="${path}.table.competitorLabel">${escapeHtml(page.table.competitorLabel)}</th>
      </tr></thead>
      <tbody>${page.table.rows.map((row, index) => `<tr>
        <th scope="row" data-cms="${path}.table.rows.${index}.feature">${escapeHtml(row.feature)}</th>
        <td data-cms="${path}.table.rows.${index}.radar">${escapeHtml(row.radar)}</td>
        <td data-cms="${path}.table.rows.${index}.competitor">${escapeHtml(row.competitor)}</td>
      </tr>`).join("")}</tbody>
    </table></div>`
    }

    ${(page.sections ?? []).map((section, index) => `<section class="vs-section">
      <h2 data-cms="${path}.sections.${index}.heading">${escapeHtml(section.heading)}</h2>
      <div class="vs-prose">${paragraphs(section.body, `${path}.sections.${index}.body`)}</div>
    </section>`).join("")}

    ${
      (page.honesty ?? []).length === 0
        ? ""
        : `<section class="vs-section vs-honesty">
      <h2 data-cms="vs.json#shared.honestyHeading">${escapeHtml(shared.honestyHeading)}</h2>
      <div class="vs-prose">${paragraphs(page.honesty, `${path}.honesty`)}</div>
      ${page.competitorUrl ? `<a class="button button-quiet" href="${escapeHtml(page.competitorUrl)}" rel="noopener noreferrer" target="_blank"><span data-cms="${path}.competitorName">${escapeHtml(page.competitorName)}</span> <span aria-hidden="true">↗</span></a>` : ""}
    </section>`
    }

    ${
      (page.faq ?? []).length === 0
        ? ""
        : `<section class="vs-section"><div class="faq">${page.faq.map((item, index) => `<details class="finding">
      <summary><span><h2 data-cms="${path}.faq.${index}.question">${escapeHtml(item.question)}</h2></span></summary>
      <div class="finding-content"><p data-cms="${path}.faq.${index}.answer">${escapeHtml(item.answer)}</p></div>
    </details>`).join("")}</div></section>`
    }

    <div class="wall-cta">
      <h2 data-cms="vs.json#shared.ctaHeading">${escapeHtml(shared.ctaHeading)}</h2>
      <p data-cms="vs.json#shared.ctaBody">${escapeHtml(shared.ctaBody)}</p>
      <a class="button" href="/#scan" data-link data-cms="vs.json#shared.ctaButton">${escapeHtml(shared.ctaButton)}</a>
    </div>
  </div></section>`;
  bindLinks();
}

function notFoundPage() {
  document.title = "Page not found — Radar";
  main.innerHTML = `<section class="page-shell"><div class="container"><div class="error-panel"><p class="section-kicker">404</p><h1>This page is not on Radar.</h1><p>Return home or run a website scan.</p><a class="button" href="/" data-link>Go home</a></div></div></section>`;
  bindLinks();
}

/**
 * Report pages must never be indexed.
 *
 * A report is a live list of a real website's weaknesses. Indexed, the set of
 * them is a searchable vulnerability database of other people's infrastructure.
 * robots.txt disallows /scan/ too — this is the second lock, because a crawler
 * that already has the page cannot be un-told.
 */
function setIndexable(indexable) {
  const tag = document.querySelector('meta[name="robots"]');
  if (tag) tag.setAttribute("content", indexable ? "index, follow" : "noindex, nofollow");
}

async function renderRoute() {
  if (!main) return;
  // Every page below replaces main.innerHTML, which destroys widget containers
  // without Turnstile knowing. Dispose first so it is not left holding them.
  disposeTurnstileWidgets();
  const route = routeFor(location.pathname);
  setIndexable(route.name === "home" || route.name === "plus" || route.name === "stats");

  // The route name, never the path. `/scan/<id>` resolves to a domain somebody
  // scanned; recording the path would put that domain into the analytics table
  // through the back door. See backend/migrations/0003_analytics.sql.
  track("page_view", { surface: route.name }, route.name);

  if (route.name === "home") homePage();
  else if (route.name === "scan") await reportPage(route.id);
  else if (route.name === "account") await accountPage();
  else if (route.name === "plus") await plusPage();
  else if (route.name === "stats") await statsPage();
  else if (route.name === "admin") await adminPage();
  else if (route.name === "wall-of-fame") await wallPage();
  else if (route.name === "vs") vsPage(route.slug);
  else notFoundPage();
}

function observeClerk(clerk) {
  if (clerkObserved || !clerk?.addListener) return;
  clerkObserved = true;
  clerk.addListener(({ user }) => {
    if (!user) return;
    claimGuestScans().finally(() => {
      if (routeFor(location.pathname).name === "account") accountPage();
    });
  });
}

if (typeof window !== "undefined") {
  window.addEventListener("popstate", renderRoute);
  document.addEventListener("click", (event) => {
    const link = event.target.closest("a[data-link]");
    if (!link) return;
    const url = new URL(link.href);
    if (url.origin !== location.origin) return;
    // Every route to Plus is a link, so one listener catches all of them —
    // the pricing table, the report's withheld-evidence notice, the account
    // page. `surface` says which one, which is the part worth knowing.
    if (url.pathname.startsWith("/plus")) {
      track("upgrade_prompt_clicked", { surface: currentSurface(), reason: "plus_link" });
    }
    event.preventDefault();
    navigate(url.pathname + url.search + url.hash);
  });
  // Queued events would otherwise die with the tab. `pagehide` fires on close,
  // navigation away and backgrounding on iOS, where `beforeunload` does not.
  window.addEventListener("pagehide", flushEvents);
  renderRoute();
  initClerk().catch((error) => console.warn("Radar sign-in is unavailable.", error));
}
