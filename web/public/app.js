const main = typeof document === "undefined" ? null : document.querySelector("#main");
const toast = typeof document === "undefined" ? null : document.querySelector(".toast");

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

const exampleFindings = [
  ["HTTPS Enforced", "pass"],
  ["TLS Certificate", "pass"],
  ["Content Security Policy (CSP)", "warn"],
  ["Subresource Integrity (SRI)", "warn"],
  ["Exposed Files", "pass"],
];

let cataloguePromise;
let clerkPromise;
let clerkObserved = false;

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
  return `
    <form class="scan-form" id="${id}" novalidate>
      <div class="terminal-input">
        <label for="${id}-url">radar@HackTheWorld:~$&nbsp; <span>scan</span></label>
        <input id="${id}-url" name="url" type="text" inputmode="url" autocomplete="url" maxlength="255" placeholder="yourdomain.com" aria-describedby="${id}-message" required />
      </div>
      <button class="button" type="submit">${compact ? "Scan" : "Scan site"} <span aria-hidden="true">→</span></button>
      <p class="form-message" id="${id}-message" aria-live="polite"></p>
    </form>`;
}

function bindScanForm(id) {
  const form = document.querySelector(`#${id}`);
  if (!form) return;
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = form.querySelector("button");
    const message = form.querySelector(".form-message");
    const target = normalizeTarget(new FormData(form).get("url") || "");
    if (!target) {
      message.textContent = "Enter a domain or website URL.";
      form.querySelector("input").focus();
      return;
    }

    button.disabled = true;
    button.textContent = "Scanning…";
    message.dataset.kind = "success";
    message.textContent = "Reading the website's publicly visible configuration. This can take up to 12 seconds.";

    try {
      const result = await api("/api/scan", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url: target }),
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
      button.innerHTML = `${id === "closing-scan" ? "Scan" : "Scan site"} <span aria-hidden="true">→</span>`;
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
      <div class="terminal-bar"><span class="window-dots" aria-hidden="true"><i></i><i></i><i></i></span><span>RADAR</span><span></span></div>
      <div class="terminal-body">
        <p class="command"><span>radar@HackTheWorld:~$</span> scan yourdomain.com</p>
        <div class="terminal-list">
          ${exampleFindings.map(([title, status], index) => `
            <div class="terminal-check">
              <span class="terminal-state terminal-state-${status}" aria-hidden="true"></span>
              <span><strong>${index + 1}. ${title}</strong><small>Status: <em>${status === "pass" ? "OK" : "Warning"}</em></small></span>
            </div>`).join("")}
        </div>
        <div class="terminal-score"><span>Overall Grade <strong class="grade">B</strong></span><span>Score: <strong>78</strong> / 100</span></div>
      </div>
    </div>`;
}

function homePage() {
  document.title = "Radar — see what your website exposes";
  main.innerHTML = `
    <section class="hero" id="scan">
      <div>
        <h1>See what your site <em>exposes.</em> Fix what <span>matters.</span></h1>
        <p class="hero-subhead">RADAR reads your website’s publicly visible security configuration<br />and highlights what deserves attention.</p>
        ${scanForm("hero-scan")}
        <div class="proof-row" aria-label="Scan benefits">
          <span class="proof-pill"><i class="proof-icon proof-user" aria-hidden="true"></i>No sign in required</span>
          <span class="proof-pill"><i class="proof-icon proof-bolt" aria-hidden="true"></i>Fast results</span>
          <span class="proof-pill"><i class="proof-icon proof-shield" aria-hidden="true"></i>12 scored checks</span>
        </div>
      </div>
      ${terminalPreview()}
    </section>

    <section class="section" id="checks">
      <div class="container">
        <p class="section-kicker">Checks</p>
        <h2 class="section-title">A clear view of the configuration browsers can see.</h2>
        <p class="section-lead">Radar groups each finding by what it protects, then shows the evidence behind the result.</p>
        <div class="card-grid" id="catalogue-grid" aria-live="polite">
          <article class="card"><h3>Loading checks…</h3><p>Radar is reading the current scan catalogue.</p></article>
        </div>
      </div>
    </section>

    <section class="section">
      <div class="container">
        <p class="section-kicker">Example report</p>
        <h2 class="section-title">The result is useful before you read every finding.</h2>
        <div class="report-preview">
          <div class="score-card">
            <div><span class="section-kicker">Overall score</span><div class="score-number">78<span>/100</span></div></div>
            <div class="grade-large">Grade B</div>
            <div class="summary-row">
              <div class="summary-stat"><strong>9</strong><span>Passed</span></div>
              <div class="summary-stat"><strong>2</strong><span>Warnings</span></div>
              <div class="summary-stat"><strong>2</strong><span>Failed</span></div>
            </div>
          </div>
          <article class="finding-card">
            <div class="finding-head"><div><p class="section-kicker">Content Security Policy</p><h3>Broad script sources allow more code than needed</h3></div><span class="status status-warn">WARN</span></div>
            <p>The policy allows inline scripts. If an attacker can place content on the page, the browser has fewer limits on what that content can run.</p>
            <dl class="evidence"><dt>Observed directive</dt><dd>script-src 'self' 'unsafe-inline'</dd></dl>
          </article>
        </div>
      </div>
    </section>

    <section class="section" id="how-it-works">
      <div class="container">
        <p class="section-kicker">How it works</p>
        <h2 class="section-title">A report in 3 steps.</h2>
        <div class="steps">
          <article class="step"><h3>Enter a domain</h3><p>Use a domain or full URL. Radar scans the website origin.</p></article>
          <article class="step"><h3>Radar runs the checks</h3><p>Publicly visible headers, redirects, cookies, content, and technology are reviewed.</p></article>
          <article class="step"><h3>Share the report</h3><p>Use the temporary report link with a developer, client, or teammate.</p></article>
        </div>
      </div>
    </section>

    <section class="section">
      <div class="container">
        <p class="section-kicker">Why Radar</p>
        <h2 class="section-title">Built for action, not a wall of headers.</h2>
        <div class="benefit-grid">
          <article class="benefit"><h3>Catch risky configuration</h3><p>See the gaps a visitor's browser can already observe.</p></article>
          <article class="benefit"><h3>Understand each finding</h3><p>Plain descriptions explain what Radar saw and why it matters.</p></article>
          <article class="benefit"><h3>Share a clean report</h3><p>Give developers and clients one link with the score, evidence, and metadata.</p></article>
        </div>
      </div>
    </section>

    <section class="section" id="plans">
      <div class="container">
        <p class="section-kicker">Plans</p>
        <h2 class="section-title">Start with the full basic scan. Add depth when you need it.</h2>
        <div class="plans">
          <article class="plan">
            <span class="plan-label">Free</span><h3>Scan and save the essentials</h3>
            <ul><li>10 scans per day</li><li>Last 10 scans</li><li>3 saved websites</li><li>48-hour report links</li></ul>
            <a class="button button-quiet" href="/account" data-link>Create a free account</a>
          </article>
          <article class="plan plan-featured">
            <span class="plan-label">Plus early access</span><h3>Deeper evidence and ongoing monitoring</h3>
            <ul><li>Detailed evidence and remediation guidance</li><li>Advanced discovery on verified websites</li><li>Scheduled scans and change alerts</li><li>Permanent reports and exports</li></ul>
            <a class="button" href="/plus" data-link>Reserve early access</a>
          </article>
        </div>
      </div>
    </section>

    <section class="section">
      <div class="container">
        <p class="section-kicker">FAQ</p>
        <h2 class="section-title">Straight answers before you scan.</h2>
        <div class="faq">
          <details><summary>Does Radar modify my website?</summary><p>No. The basic scan reads the same public responses a browser can receive. It does not submit forms or change website data.</p></details>
          <details><summary>What does Radar scan?</summary><p>Radar checks publicly visible HTTPS, redirect, header, cookie, cross-origin, page content, disclosure, and technology configuration.</p></details>
          <details><summary>How long does a report link work?</summary><p>Guest links last 24 hours. Free-account links last 48 hours. Plus reports are permanent.</p></details>
          <details><summary>Why can a scan fail?</summary><p>A website can block automated requests, take too long to respond, or resolve to a target Radar will not access. Radar shows a specific error when that happens.</p></details>
          <details><summary>Does a high grade prove a website is safe?</summary><p>No. Radar reports publicly visible configuration. It does not test authentication, authorization, database rules, or business logic.</p></details>
          <details><summary>Why does advanced discovery need ownership verification?</summary><p>Deeper path and endpoint checks are limited to websites the customer has verified or is authorized to test.</p></details>
        </div>
      </div>
    </section>

    <section class="section closing">
      <div class="container">
        <p class="section-kicker">Run a scan</p>
        <h2 class="section-title">See what your website exposes.</h2>
        <p class="section-lead">Enter a domain. Radar will return a shareable report.</p>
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
      main.innerHTML = `<section class="page-shell"><div class="container"><div class="empty-panel"><p class="section-kicker">Radar account</p><h1>Sign in to save websites and keep recent scans.</h1><p>Guest scanning stays available without an account.</p><button class="button" id="clerk-sign-in" type="button">Sign in</button><p class="form-message" id="auth-message" aria-live="polite"></p></div></div></section>`;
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
  document.querySelector("#clerk-sign-in")?.addEventListener("click", async () => {
    const message = document.querySelector("#auth-message");
    try {
      const clerk = await initClerk();
      if (clerk?.openSignIn) return clerk.openSignIn();
      if (message) message.textContent = "Sign-in is not configured in this environment yet.";
    } catch (error) {
      if (message) message.textContent = error.message;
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
      <div class="form-actions"><button class="button" type="submit">Reserve early access</button><p class="form-message" id="plus-message" aria-live="polite"></p></div>
    </form>
  </div></div></section>`;
  loadPlusStatus();
  document.querySelector("#plus-form").addEventListener("submit", reservePlus);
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
  const data = Object.fromEntries(new FormData(form));
  Object.keys(data).forEach((key) => { if (!data[key]) delete data[key]; });
  button.disabled = true;
  message.textContent = "";
  try {
    const result = await api("/api/plus/reserve", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(data) });
    message.dataset.kind = "success";
    message.textContent = result.alreadyReserved ? "Your reservation details were updated." : `Your place is reserved. You are number ${result.position}.`;
    loadPlusStatus();
  } catch (error) {
    message.dataset.kind = "error";
    message.textContent = error.message;
  } finally { button.disabled = false; }
}

function notFoundPage() {
  document.title = "Page not found — Radar";
  main.innerHTML = `<section class="page-shell"><div class="container"><div class="error-panel"><p class="section-kicker">404</p><h1>This page is not on Radar.</h1><p>Return home or run a website scan.</p><a class="button" href="/" data-link>Go home</a></div></div></section>`;
  bindLinks();
}

async function renderRoute() {
  if (!main) return;
  const route = routeFor(location.pathname);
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
