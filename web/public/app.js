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
  if (pathname === "/" || pathname === "") return { name: "home" };
  return { name: "not-found" };
}

export function formatDate(epochSeconds) {
  if (!epochSeconds) return "Permanent";
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(epochSeconds * 1000));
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

async function api(path, options = {}) {
  const response = await fetch(path, { credentials: "same-origin", ...options });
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
async function mountTurnstile(slot, action, onChange = () => {}) {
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

  const state = { token: null, id: null, required: config.required === true };
  state.id = turnstile.render(slot, {
    sitekey: config.siteKey,
    action,
    theme: "dark",
    // `interaction-only` renders nothing for a visitor who passes silently, and
    // shows the challenge only when one is actually required. A always-visible
    // widget reserves ~80px, which pushed the hero past the fold — and asks
    // every human to look at a box that had nothing to say to them.
    appearance: "interaction-only",
    callback: (token) => { state.token = token; onChange(token); },
    "expired-callback": () => { state.token = null; onChange(null); },
    "timeout-callback": () => { state.token = null; onChange(null); },
    "error-callback": () => { state.token = null; onChange(null); },
  });

  const handle = {
    get token() { return state.token; },
    get required() { return state.required; },
    reset() {
      state.token = null;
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
      if (Date.now() - startedAt >= timeoutMs) return resolve(false);
      window.setTimeout(poll, 150);
    };
    poll();
  });
}

/** Copy for the one case where verification never completes. */
const TURNSTILE_TIMEOUT_MESSAGE =
  "Radar could not verify your browser. Reload the page and try again — an extension or network filter may be blocking the check.";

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

function bindScanForm(id) {
  const form = document.querySelector(`#${id}`);
  if (!form) return;

  let turnstile = null;
  mountTurnstile(form.querySelector(".turnstile-slot"), "scan").then((handle) => { turnstile = handle; });

  const buttonPath = id === "closing-scan" ? "closing.scanButton" : "hero.scanButton";
  const buttonLabel = id === "closing-scan" ? homeContent.closing.scanButton : homeContent.hero.scanButton;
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

    let turnstileToken = turnstileTokenFor(turnstile);
    if (turnstileToken === false) {
      button.textContent = "Verifying…";
      message.textContent = "Checking your browser.";
      turnstileToken = await awaitTurnstileToken(turnstile);
      if (turnstileToken === false) {
        message.dataset.kind = "error";
        message.textContent = TURNSTILE_TIMEOUT_MESSAGE;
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
    <div class="terminal-window" aria-label="Example Radar report">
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
  bindScanForm("closing-scan");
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

function reportLoading() {
  main.innerHTML = `<section class="page-shell"><div class="container"><div class="loading-panel"><strong>RADAR IS READING THE REPORT</strong><p>Loading the score, findings, and evidence.</p><div class="progress-track" aria-hidden="true"><span></span></div></div></div></section>`;
}

async function reportPage(id) {
  document.title = "Radar report";
  reportLoading();
  try {
    const payload = await api(`/api/scan/${encodeURIComponent(id)}`);
    renderReport(payload);
  } catch (error) {
    const expired = error.code === "report_expired";
    main.innerHTML = `<section class="page-shell"><div class="container"><div class="error-panel"><p class="section-kicker">${expired ? "Report expired" : "Report unavailable"}</p><h1>${expired ? "This report link has expired." : escapeHtml(error.message)}</h1><p>${expired ? "Run a fresh scan to create a new report." : error.requestId ? `Request ID: ${escapeHtml(error.requestId)}` : "Try again in a moment."}</p><a class="button" href="/#scan">Run a fresh scan</a></div></div></section>`;
  }
}

function renderReport(payload) {
  const { report, createdAt, expiresAt, permanent } = payload;
  document.title = `${report.target.host} — Radar grade ${report.score.grade}`;
  const categories = [...new Set(report.findings.map((finding) => finding.category))];
  const notes = report.meta?.notes || [];
  main.innerHTML = `<section class="page-shell"><div class="container">
    <div class="report-hero">
      <div class="report-target"><p class="section-kicker">Website report</p><h1>${escapeHtml(report.target.host)}</h1><div class="report-meta"><span>Score ${report.score.total}/${report.score.max}</span><span>Scanned ${escapeHtml(formatDate(createdAt || Date.parse(report.scannedAt) / 1000))}</span><span>${Math.round(report.durationMs / 100) / 10}s</span></div></div>
      <div class="report-grade"><strong>${escapeHtml(report.score.grade)}</strong><span>${report.score.total} / ${report.score.max}</span></div>
    </div>
    <div class="notice">${permanent || !expiresAt ? "This report link is permanent." : `This report link expires ${escapeHtml(formatDate(expiresAt))}. ${report.limits.plan === "guest" ? "Create a free account for a 48-hour link." : ""}`}</div>
    ${notes.map((note) => `<div class="notice notice-danger">${escapeHtml(note)}</div>`).join("")}
    <div class="report-summary">
      <div class="summary-stat"><strong>${report.summary.passed}</strong><span>Passed</span></div>
      <div class="summary-stat"><strong>${report.summary.warnings}</strong><span>Warnings</span></div>
      <div class="summary-stat"><strong>${report.summary.failed}</strong><span>Failed</span></div>
      <div class="summary-stat"><strong>${report.summary.informational}</strong><span>Informational</span></div>
    </div>
    <div class="filters" aria-label="Finding filters">
      <button class="filter" type="button" data-category="all" aria-pressed="true">All findings</button>
      ${categories.map((category) => `<button class="filter" type="button" data-category="${escapeHtml(category)}" aria-pressed="false">${escapeHtml(categoryNames[category] || category)}</button>`).join("")}
    </div>
    <div class="findings">
      ${report.findings.map((finding, index) => renderFinding(finding, index, report.limits)).join("")}
    </div>
    ${report.limits.evidenceWithheld ? `<div class="notice">${report.limits.evidenceWithheld} evidence details are hidden on this plan. <a href="/plus" data-link>See Plus early access.</a></div>` : ""}
    <section class="section"><p class="section-kicker">Technology and metadata</p><div class="card-grid">
      <article class="card"><h3>Technology</h3><p>Server: ${escapeHtml(report.technology.server || "Not detected")}<br>CDN: ${escapeHtml(report.technology.cdn || "Not detected")}<br>Frameworks: ${escapeHtml(report.technology.frameworks?.join(", ") || "Not detected")}</p></article>
      <article class="card"><h3>Response</h3><p>HTTP status: ${escapeHtml(report.meta.httpStatus ?? "Unknown")}<br>Final URL: ${escapeHtml(report.target.finalUrl || report.target.url)}</p></article>
      <article class="card"><h3>Engine</h3><p>Version: ${escapeHtml(report.engineVersion)}<br>Report ID: ${escapeHtml(report.id)}</p></article>
    </div></section>
  </div></section>`;
  bindLinks();
  bindFilters();
}

function renderFinding(finding, index, limits) {
  const evidence = finding.evidence?.length
    ? `<div class="finding-evidence">${finding.evidence.map((item) => `<div class="evidence-row"><span>${escapeHtml(item.label)}</span><span>${escapeHtml(item.value)}${item.truncated ? "…" : ""}</span></div>`).join("")}</div>`
    : `<p class="locked">Detailed evidence is not available for this finding on the current plan.</p>`;
  const remediation = finding.remediation
    ? `<h3>How to fix it</h3><p>${escapeHtml(finding.remediation)}</p>`
    : limits.remediationGuidance === false ? `<div class="locked">Remediation guidance is available on Plus.</div>` : "";
  return `<details class="finding" data-category="${escapeHtml(finding.category)}" ${index === 0 ? "open" : ""}>
    <summary><span class="index">${String(index + 1).padStart(2, "0")}</span><span><h2>${escapeHtml(finding.title)}</h2><small>${escapeHtml(categoryNames[finding.category] || finding.category)} · ${escapeHtml(finding.severity)}</small></span><span class="status status-${finding.status === "pass" ? "pass" : finding.status === "warn" ? "warn" : finding.status === "fail" ? "fail" : "pass"}">${escapeHtml(finding.status.toUpperCase())}</span></summary>
    <div class="finding-content"><p>${escapeHtml(finding.description)}</p>${evidence}${remediation}</div>
  </details>`;
}

function bindFilters() {
  document.querySelectorAll(".filter").forEach((button) => {
    button.addEventListener("click", () => {
      const category = button.dataset.category;
      document.querySelectorAll(".filter").forEach((item) => item.setAttribute("aria-pressed", String(item === button)));
      document.querySelectorAll(".finding").forEach((finding) => { finding.hidden = category !== "all" && finding.dataset.category !== category; });
    });
  });
}

async function accountPage() {
  document.title = "Account — Radar";
  main.innerHTML = `<section class="page-shell"><div class="container"><div class="loading-panel"><strong>LOADING ACCOUNT</strong><p>Reading your plan, quota, and saved websites.</p><div class="progress-track" aria-hidden="true"><span></span></div></div></div></section>`;
  try {
    const account = await api("/api/me");
    if (!account.authenticated) {
      main.innerHTML = `<section class="page-shell"><div class="container"><div class="empty-panel"><p class="section-kicker">Radar account</p><h1>Keep your scans and save the sites you ship.</h1><p>Scanning works without an account. An account keeps the history, raises the daily limit to 10, and makes report links last 48 hours.</p><div class="turnstile-slot" id="auth-turnstile"></div><button class="button" id="clerk-sign-in" type="button">Sign in or create an account</button><p class="form-message" id="auth-message" aria-live="polite"></p></div></div></section>`;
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
  main.innerHTML = `<section class="page-shell"><div class="container">
    <div class="page-header"><div><p class="section-kicker">Radar account</p><h1>${escapeHtml(accountDisplayName(account.user))}</h1><p>Your scan allowance, recent reports, and saved websites.</p></div><button class="button button-quiet" id="clerk-sign-out" type="button">Sign out</button></div>
    <div class="account-grid">
      <aside class="card"><p class="section-kicker">Current plan</p><h2>${escapeHtml(account.plan)}</h2><div class="metric-grid"><div class="metric"><strong>${quota.remaining}</strong><span>Scans remaining today</span></div><div class="metric"><strong>${account.capabilities.savedSites}</strong><span>Saved website limit</span></div></div><a class="button" href="/plus" data-link>Reserve Plus early access</a></aside>
      <div>
        <p class="section-kicker">Recent scans</p>
        <div class="data-list">${account.recentScans?.length ? account.recentScans.map((scan) => `<div class="data-row"><span><strong>${escapeHtml(scan.targetHost)}</strong><small>Grade ${escapeHtml(scan.grade)} · ${escapeHtml(formatDate(scan.createdAt))}</small></span><a href="/scan/${encodeURIComponent(scan.id)}" data-link>Open report</a></div>`).join("") : `<div class="empty-panel">No recent scans yet.</div>`}</div>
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
  let turnstile = null;
  mountTurnstile(document.querySelector("#auth-turnstile"), "sign-in").then((handle) => { turnstile = handle; });

  signIn?.addEventListener("click", async () => {
    const message = document.querySelector("#auth-message");
    const setMessage = (text, kind = "error") => {
      if (!message) return;
      message.dataset.kind = kind;
      message.textContent = text;
    };

    signIn.disabled = true;
    let turnstileToken = turnstileTokenFor(turnstile);
    if (turnstileToken === false) {
      setMessage("Checking your browser.", "success");
      turnstileToken = await awaitTurnstileToken(turnstile);
      if (turnstileToken === false) {
        setMessage(TURNSTILE_TIMEOUT_MESSAGE);
        signIn.disabled = false;
        return;
      }
    }

    try {
      // Verified server-side before Clerk's UI opens. This gates Radar's own
      // account-creation path; Clerk's hosted pages are covered by Clerk's
      // built-in bot protection, not by this. See backend/src/routes/challenge.ts.
      await api("/api/auth/challenge", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(turnstileToken ? { turnstileToken } : {}),
      });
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
    <div><p class="section-kicker">Plus early access</p><h1 class="section-title">Go deeper on websites you own.</h1><p class="section-lead">Reserve a place for advanced discovery, remediation guidance, scheduled scans, alerts, and permanent reports.</p><div class="seat-count" id="seat-count"><strong>—</strong><span>Checking current availability…</span></div></div>
    <form class="form-card" id="plus-form" novalidate>
      <div class="form-grid">
        <div class="field"><label for="plus-email">Email</label><input id="plus-email" name="email" type="email" autocomplete="email" required /></div>
        <div class="field"><label for="plus-type">Customer type</label><select id="plus-type" name="customerType" required><option value="">Choose one</option><option value="individual">Individual</option><option value="freelancer">Freelancer</option><option value="agency">Agency</option><option value="startup">Startup</option><option value="enterprise">Enterprise</option><option value="other">Other</option></select></div>
        <div class="field field-full"><label for="plus-domain">Website domain <span class="section-kicker">Optional</span></label><input id="plus-domain" name="domain" type="text" inputmode="url" maxlength="255" placeholder="example.com" /></div>
        <div class="field field-full"><label for="plus-use">How would you use Radar? <span class="section-kicker">Optional</span></label><textarea id="plus-use" name="intendedUse" maxlength="1000"></textarea></div>
        <div class="field field-full"><label for="plus-feature">Which Plus feature matters most? <span class="section-kicker">Optional</span></label><input id="plus-feature" name="mostWantedFeature" maxlength="200" /></div>
      </div>
      <div class="turnstile-slot" id="plus-turnstile"></div>
      <div class="form-actions"><button class="button" type="submit">Reserve early access</button><p class="form-message" id="plus-message" aria-live="polite"></p></div>
    </form>
  </div></div></section>`;
  loadPlusStatus();
  const form = document.querySelector("#plus-form");
  mountTurnstile(form.querySelector(".turnstile-slot"), "plus-reserve").then((handle) => { form.__turnstile = handle; });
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
      message.textContent = TURNSTILE_TIMEOUT_MESSAGE;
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
  setIndexable(route.name === "home" || route.name === "plus");
  if (route.name === "home") homePage();
  else if (route.name === "scan") await reportPage(route.id);
  else if (route.name === "account") await accountPage();
  else if (route.name === "plus") await plusPage();
  else notFoundPage();
}

function observeClerk(clerk) {
  if (clerkObserved || !clerk?.addListener) return;
  clerkObserved = true;
  clerk.addListener(({ user }) => { if (user) claimGuestScans(); });
}

if (typeof window !== "undefined") {
  window.addEventListener("popstate", renderRoute);
  document.addEventListener("click", (event) => {
    const link = event.target.closest("a[data-link]");
    if (!link) return;
    const url = new URL(link.href);
    if (url.origin !== location.origin) return;
    event.preventDefault();
    navigate(url.pathname + url.search + url.hash);
  });
  renderRoute();
  initClerk().catch((error) => console.warn("Radar sign-in is unavailable.", error));
}
