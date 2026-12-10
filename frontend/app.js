/* ==========================================================================
   Mini ACKO · app.js
   Plain JavaScript, no framework. Everything the page shows comes from the
   FastAPI backend through fetch(). Read top to bottom:

     1. Helpers (escaping, formatting, icons, labels)
     2. api(): the one function every HTTP call goes through
        2b. The documents service: a second backend for claim photos and bills
     3. Display settings (text size, theme)
     4. Data loading and the #hash router
     5. The five pages: Home, Customers, Policies, Claims, How it works
     6. The flow modal (multi-step forms), drawer and toasts
     7. Actions: what each button does (buy, renew, claim, approve, ...)
     8. Wiring: one click handler, menu, connection check, start-up
   ========================================================================== */
"use strict";

/* ---------- 1. Helpers --------------------------------------------------- */

// Never put user data into innerHTML without escaping it. Otherwise a customer
// named "<img src=x onerror=alert(1)>" would run code in the page (XSS).
const esc = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[ch]);

const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
const money = (n) => inr.format(Number(n) || 0);

// Indian short form: 1,50,000 -> ₹1.5 lakh, 2,50,00,000 -> ₹2.5 crore
function moneyShort(n) {
  const trim = (x) => x.toFixed(2).replace(/\.?0+$/, "");
  if (n >= 1e7) return `₹${trim(n / 1e7)} crore`;
  if (n >= 1e5) return `₹${trim(n / 1e5)} lakh`;
  return money(n);
}

const plural = (n, word, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;
const cap = (s) => String(s || "").charAt(0).toUpperCase() + String(s || "").slice(1);

// SQLite's datetime('now') is UTC without a "Z"; dates are plain YYYY-MM-DD.
const parseDate = (s) => (s.length > 10 ? new Date(s.replace(" ", "T") + "Z") : new Date(s + "T00:00:00"));
const fmtDate = (s) =>
  s ? parseDate(s).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" }) : "—";

function timeAgo(s) {
  const minutes = Math.round((Date.now() - parseDate(s)) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${plural(minutes, "minute")} ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${plural(hours, "hour")} ago`;
  if (hours < 48) return "yesterday";
  return fmtDate(s);
}

const initials = (name) =>
  String(name || "?").trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase();

const AVATAR_GRADIENTS = [
  "linear-gradient(135deg,#7d63f0,#5b3fd9)", "linear-gradient(135deg,#f06595,#c2255c)",
  "linear-gradient(135deg,#38c99a,#0f7a55)", "linear-gradient(135deg,#5c9cf5,#1b62bd)",
  "linear-gradient(135deg,#f59f00,#c2410c)", "linear-gradient(135deg,#a78bfa,#6d28d9)",
];
const avatar = (c, size = "") =>
  `<span class="avatar ${size}" style="background:${AVATAR_GRADIENTS[c.id % AVATAR_GRADIENTS.length]}" aria-hidden="true">${esc(initials(c.name))}</span>`;

function debounce(fn, ms) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

/* Icons: tiny inline SVGs (Feather-style strokes), no icon font to download. */
const ICONS = {
  home: '<path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/>',
  users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  "user-plus": '<path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="8.5" cy="7" r="4"/><line x1="20" y1="8" x2="20" y2="14"/><line x1="23" y1="11" x2="17" y2="11"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
  file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/>',
  help: '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
  plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
  x: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
  menu: '<line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/>',
  search: '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
  code: '<polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/>',
  eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>',
  edit: '<path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>',
  trash: '<polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
  renew: '<polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>',
  ban: '<circle cx="12" cy="12" r="10"/><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/>',
  check: '<polyline points="20 6 9 17 4 12"/>',
  "check-circle": '<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/>',
  "x-circle": '<circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/>',
  alert: '<circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>',
  info: '<circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/>',
  clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
  rupee: '<path d="M6 3h12M6 8h12M6 13l8.5 8M6 13h3a5 5 0 0 0 0-10"/>',
  arrow: '<line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/>',
  "arrow-left": '<line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/>',
  award: '<circle cx="12" cy="8" r="7"/><polyline points="8.21 13.89 7 23 12 20 17 23 15.79 13.88"/>',
  printer: '<polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/>',
  mail: '<path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/>',
  phone: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/>',
  zap: '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>',
  bell: '<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>',
  sun: '<circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/>',
  moon: '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>',
  car: '<path d="M5 17H3v-5l2.2-5.2A2 2 0 0 1 7 5.5h10a2 2 0 0 1 1.8 1.3L21 12v5h-2"/><path d="M3 12h18"/><circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/><path d="M9 17h6"/>',
  bike: '<circle cx="5.5" cy="17" r="3.5"/><circle cx="18.5" cy="17" r="3.5"/><path d="M5.5 17l4-7h5l4 7"/><path d="M9.5 10L8 6H6"/><path d="M14.5 10l1.5-4h2"/>',
  heart: '<path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/>',
  paperclip: '<path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/>',
};
const icon = (name) => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ICONS.shield}</svg>`;
const hydrateIcons = (root = document) =>
  root.querySelectorAll("[data-icon]").forEach((el) => { el.outerHTML = icon(el.dataset.icon); });

/* Words and colours for policy types and statuses, in plain language. */
const TYPES = {
  car: { icon: "car", tone: "blue", label: "Car insurance", tagline: "For your private car",
         covers: [300000, 500000, 800000, 1200000],
         reasons: ["Accident damage", "Windscreen or glass broken", "Car stolen", "Flood or storm damage"] },
  bike: { icon: "bike", tone: "pink", label: "Bike insurance", tagline: "For your two-wheeler",
          covers: [50000, 100000, 150000],
          reasons: ["Accident damage", "Bike stolen", "Fire damage"] },
  health: { icon: "heart", tone: "green", label: "Health insurance", tagline: "For hospital bills",
            covers: [300000, 500000, 1000000, 2500000],
            reasons: ["Hospital stay", "Surgery", "Day-care treatment", "Ambulance charges"] },
};
const typeMeta = (t) =>
  TYPES[t] || { icon: "shield", tone: "gray", label: `${cap(t)} insurance`, tagline: "", covers: [100000, 500000], reasons: [] };

const STATUS = {
  ACTIVE: { label: "Active", tone: "green" },
  EXPIRED: { label: "Expired", tone: "red" },
  CANCELLED: { label: "Cancelled", tone: "gray" },
  FILED: { label: "Waiting for decision", tone: "amber" },
  APPROVED: { label: "Approved", tone: "green" },
  REJECTED: { label: "Rejected", tone: "red" },
};
const badge = (status) => {
  const s = STATUS[status] || { label: cap(status.toLowerCase()), tone: "gray" };
  return `<span class="badge tone-${s.tone}">${esc(s.label)}</span>`;
};

// The automatic check's result for one uploaded file (ai_status from the documents service).
// It is about the FILE only; whether the CLAIM is paid is always decided by a person.
const DOC_STATUS = {
  PENDING: { label: "Being checked…", tone: "blue" },
  PASSED: { label: "Looks right", tone: "green" },
  REJECTED: { label: "Not accepted", tone: "red" },
  NEEDS_HUMAN: { label: "A person will check", tone: "amber" },
};
const docBadge = (status) => {
  const s = DOC_STATUS[status] || { label: cap(String(status).toLowerCase()), tone: "gray" };
  return `<span class="badge tone-${s.tone}">${esc(s.label)}</span>`;
};
const FILE_LABEL = { jpg: "Photo", png: "Image", webp: "Image", pdf: "PDF" };
const fmtSize = (bytes) =>
  bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

// Each audit-log kind gets an icon and colour in the activity timeline.
const EVENT_STYLE = {
  CUSTOMER_JOINED: ["user-plus", "primary"], CUSTOMER_UPDATED: ["edit", "gray"],
  CUSTOMER_DELETED: ["trash", "red"], POLICY_BOUGHT: ["shield", "primary"],
  POLICY_RENEWED: ["renew", "green"], POLICY_CANCELLED: ["ban", "gray"],
  CLAIM_FILED: ["file", "amber"], CLAIM_APPROVED: ["check", "green"], CLAIM_REJECTED: ["x", "red"],
};

/* ---------- 2. API ------------------------------------------------------- */

/**
 * Every HTTP call goes through here, so errors are handled in one place.
 * FastAPI errors look like {"detail": "..."} (our HTTPException) or
 * {"detail": [{loc, msg}, ...]} (422 when the body doesn't match the schema).
 */
async function api(method, path, body) {
  const options = { method, headers: { Accept: "application/json" } };
  if (body !== undefined) {
    options.headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(body);
  }

  let res;
  try {
    res = await fetch(path, options);
  } catch {
    throw new Error("We can't reach the server. Please check that it is running and try again.");
  }

  if (res.status === 204) return null; // 204 No Content: success, empty body
  const data = await res.json().catch(() => null);

  if (!res.ok) throw new Error(errorMessage(data?.detail, res.status));
  return data;
}

/** Turn a FastAPI error body into one sentence a person can act on. */
function errorMessage(detail, status) {
  if (Array.isArray(detail)) {
    return "Some details are missing or not in the right format: " +
      detail.map((d) => (d.loc || []).slice(1).join(" ") || "request").join(", ");
  }
  return detail || `Something went wrong (error ${status})`;
}

/* ---------- 2b. The documents service (a second backend) ----------------- */

/*
 * Claim photos and bills live in a SEPARATE service (documents_service/, port 8001):
 * a microservice with its own database and files. Core tells us its address (GET /config).
 * The page comes from core, so calls to the documents service are cross-origin: they only
 * work because that service allows our origin with CORS. If it is not running, everything
 * else keeps working and the page simply says files can't be shown right now.
 */
let DOCS_URL = null;      // e.g. "http://127.0.0.1:8001"
let UPLOAD_RULES = null;  // { max_upload_mb, allowed_types, accept }, from GET /upload-rules

const docsApi = (method, path, body) => api(method, `${DOCS_URL}${path}`, body);
const docFileUrl = (doc) => `${DOCS_URL}${doc.file_url}`;

/** All documents, or null when the documents service can't be reached. */
async function loadDocuments() {
  try {
    if (!DOCS_URL) DOCS_URL = (await api("GET", "/config")).documents_service_url;
    const [documents, rules] = await Promise.all([docsApi("GET", "/documents"), docsApi("GET", "/upload-rules")]);
    UPLOAD_RULES = rules;
    return documents;
  } catch {
    return null;
  }
}

/**
 * Upload ONE file. XMLHttpRequest instead of fetch(), because fetch() can't report upload
 * progress yet and a progress bar matters for a 20 MB photo on a slow connection.
 * FormData is sent as multipart/form-data, the format FastAPI's UploadFile reads.
 */
function uploadFile(claimId, file, onProgress) {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    form.append("file", file);
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${DOCS_URL}/claims/${claimId}/documents`);
    xhr.responseType = "json";
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100)); };
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300
      ? resolve(xhr.response)
      : reject(new Error(errorMessage(xhr.response?.detail, xhr.status))));
    xhr.onerror = () => reject(new Error("We can't reach the documents service. Please try again later."));
    xhr.send(form);
  });
}

/** Upload files one after another. Never throws: each result has either `doc` or `error`. */
async function uploadFiles(claimId, files, onProgress = () => {}) {
  const results = [];
  for (const [i, file] of files.entries()) {
    try {
      results.push({ file, doc: await uploadFile(claimId, file, (pct) => onProgress(i + 1, files.length, pct)) });
    } catch (err) {
      results.push({ file, error: err.message });
    }
  }
  return results;
}

/* ---------- 3. Display settings ------------------------------------------ */

const root = document.documentElement;
const darkQuery = matchMedia("(prefers-color-scheme: dark)");

function applyPrefs() {
  const size = localStorage.getItem("acko.textSize") || "normal";
  const choice = localStorage.getItem("acko.theme") || "auto";
  root.dataset.textSize = size;
  root.dataset.theme = choice === "auto" ? (darkQuery.matches ? "dark" : "light") : choice;
  document.querySelectorAll("[data-text-size]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.textSize === size));
  document.querySelectorAll("[data-theme-choice]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.themeChoice === choice));
}
darkQuery.addEventListener("change", applyPrefs);

/* ---------- 4. Data and router ------------------------------------------- */

const $ = (sel, scope = document) => scope.querySelector(sel);
const view = $("#view");

let DATA = null; // the latest loadData() result

/** Load what the pages need in parallel and index it for quick lookups. */
async function loadData() {
  // The documents service is optional: loadDocuments() never throws, it returns null.
  const [customers, policies, claims, stats, activity, documents] = await Promise.all([
    api("GET", "/customers?limit=1000"),
    api("GET", "/policies"),
    api("GET", "/claims"),
    api("GET", "/stats"),
    api("GET", "/activity?limit=8"),
    loadDocuments(),
  ]);
  const customerById = new Map(customers.map((c) => [c.id, c]));
  const policyById = new Map(policies.map((p) => [p.id, p]));
  const ownerOfPolicy = (policyId) => customerById.get(policyById.get(policyId)?.customer_id);
  const data = { customers, policies, claims, stats, activity, customerById, policyById, ownerOfPolicy };
  setDocuments(data, documents);
  return data;
}

/** Store documents (null = service down) and group them by claim, oldest first. */
function setDocuments(data, documents) {
  data.documents = documents;
  data.docsByClaim = new Map();
  for (const doc of [...(documents || [])].sort((a, b) => a.id - b.id)) {
    if (!data.docsByClaim.has(doc.claim_id)) data.docsByClaim.set(doc.claim_id, []);
    data.docsByClaim.get(doc.claim_id).push(doc);
  }
}

// Filters survive re-renders (after renewing you stay on the same filter).
const ui = {
  customerQuery: "",
  policyQuery: "", policyFilter: "ALL", policyType: "ALL",
  claimQuery: "", claimFilter: "ALL",
};

const ROUTES = {
  home: { title: "Home", subtitle: "Everything at a glance", render: renderHome },
  customers: {
    title: "Customers", subtitle: "The people you protect", render: renderCustomers,
    actions: `<button class="btn btn-primary" data-action="new-customer" aria-label="Add a customer">${icon("user-plus")}<span class="label-text">Add a customer</span></button>`,
  },
  policies: {
    title: "Policies", subtitle: "Buy, renew and cancel cover", render: renderPolicies,
    actions: `<button class="btn btn-primary" data-action="buy-policy" aria-label="Buy a policy">${icon("plus")}<span class="label-text">Buy a policy</span></button>`,
  },
  claims: {
    title: "Claims", subtitle: "File a claim and follow it to a decision", render: renderClaims,
    actions: `<button class="btn btn-primary" data-action="file-claim" aria-label="File a claim">${icon("plus")}<span class="label-text">File a claim</span></button>`,
  },
  help: { title: "How it works", subtitle: "Simple steps, plain answers", render: renderHelp },
};

const currentRouteName = () => {
  const name = location.hash.replace(/^#\/?/, "");
  if (name === "dashboard") return "home"; // old link
  return ROUTES[name] ? name : "home";
};

/** Full render on navigation: header, skeleton, fetch, page. */
async function navigate() {
  const name = currentRouteName();
  const route = ROUTES[name];

  document.querySelectorAll(".nav a").forEach((a) => {
    const active = a.dataset.route === name;
    a.classList.toggle("active", active);
    if (active) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  });
  $("#page-title").textContent = route.title;
  $("#page-subtitle").textContent = route.subtitle;
  $("#page-actions").innerHTML = route.actions || "";
  document.title = `${route.title} · Mini ACKO`;
  closeMenu();
  window.scrollTo(0, 0);

  view.innerHTML = skeleton();
  await refresh();
  view.focus({ preventScroll: true });
}

/** Re-fetch data and repaint the current page (after every create/update/delete). */
async function refresh() {
  try {
    DATA = await loadData();
    ROUTES[currentRouteName()].render(DATA);
    hydrateIcons(view);
    watchPendingDocs();
  } catch (err) {
    view.innerHTML = `<div class="card">${emptyState({
      title: "We couldn't load your information", text: err.message,
      button: `<button class="btn btn-primary" data-action="retry">${icon("renew")}Try again</button>`,
    })}</div>`;
  }
  if (drawerCustomerId !== null && $("#drawer").open) loadDrawer(drawerCustomerId);
}

const skeleton = () =>
  `<div class="items">${'<div class="card skeleton-card"><div class="skeleton" style="width:40%"></div><div class="skeleton" style="width:70%"></div></div>'.repeat(4)}</div>`;

function emptyState({ title, text, button = "", image = "empty" }) {
  return `<div class="empty">
    <img src="/static/img/${image}.svg" alt="">
    <h3>${esc(title)}</h3><p>${esc(text)}</p>${button}
  </div>`;
}

/** Big, clearly labelled filter buttons (aria-pressed tells screen readers which is on). */
function segmented(options, current, attr) {
  return `<div class="segmented" role="group" aria-label="Filter">
    ${options.map(([value, label, count]) => `<button type="button" ${attr}="${value}" aria-pressed="${current === value}">
      ${esc(label)}<span class="count">${count}</span></button>`).join("")}
  </div>`;
}

function bindSegmented(attr, onPick) {
  view.querySelectorAll(`[${attr}]`).forEach((b) => b.addEventListener("click", () => {
    view.querySelectorAll(`[${attr}]`).forEach((x) => x.setAttribute("aria-pressed", x === b));
    onPick(b.getAttribute(attr));
  }));
}

/* ---------- 5a. Home ----------------------------------------------------- */

function renderHome(d) {
  const s = d.stats;
  const waiting = s.claims_count.FILED || 0;
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";

  const task = (action, ic, tone, title, text) => `
    <button class="task" data-action="${action}">
      <span class="tile-icon lg tone-${tone}">${icon(ic)}</span>
      <strong>${title}</strong><span class="muted">${text}</span>
      <span class="go">Start ${icon("arrow")}</span>
    </button>`;

  const stat = (label, value, note, ic, tone) => `
    <div class="card stat">
      <div class="stat-top"><span class="stat-label">${label}</span><span class="tile-icon tone-${tone}">${icon(ic)}</span></div>
      <div class="stat-value">${value}</div>
      <div class="stat-note">${note}</div>
    </div>`;

  // "Needs your attention": claims waiting for a decision, then policies due for renewal.
  const pending = d.claims.filter((c) => c.status === "FILED").sort((a, b) => a.id - b.id);
  const due = d.policies.filter((p) => p.renewal_due).sort((a, b) => a.days_left - b.days_left);
  const attention = [
    ...pending.map((c) => {
      const owner = d.ownerOfPolicy(c.policy_id);
      const toLookAt = (d.docsByClaim.get(c.id) || []).filter((doc) => doc.ai_status === "NEEDS_HUMAN").length;
      return `<li><span class="tile-icon tone-amber">${icon("clock")}</span>
        <div class="grow"><div class="title">${money(c.amount)} claim from ${esc(owner?.name || "a customer")}</div>
          <div class="sub">${esc(c.reason)} · filed ${timeAgo(c.created_at)}${toLookAt ? ` · ${plural(toLookAt, "file")} to look at` : ""}</div></div>
        <button class="btn btn-ghost btn-sm" data-action="goto" data-href="#/claims" data-filter="FILED">Review</button></li>`;
    }),
    ...due.map((p) => {
      const owner = d.customerById.get(p.customer_id);
      const when = p.days_left < 0 ? `ended ${plural(-p.days_left, "day")} ago` : `ends in ${plural(p.days_left, "day")}`;
      return `<li><span class="tile-icon tone-red">${icon("renew")}</span>
        <div class="grow"><div class="title">${esc(owner?.name || "A customer")}'s ${esc(p.policy_type)} policy ${when}</div>
          <div class="sub">Policy #${p.id} · renew to stay covered</div></div>
        <button class="btn btn-primary btn-sm" data-action="renew-policy" data-id="${p.id}">Renew</button></li>`;
    }),
  ].slice(0, 6);

  const attentionHtml = attention.length
    ? `<ul class="list">${attention.join("")}</ul>`
    : emptyState({ image: "success", title: "You're all caught up", text: "No claims are waiting and no policies need renewing." });

  const activityHtml = d.activity.length
    ? `<ol class="timeline">${d.activity.map(timelineItem).join("")}</ol>`
    : `<p class="muted">Things you do will be listed here.</p>`;

  // Bar charts
  const bars = (rows, colour) => {
    const max = Math.max(1, ...rows.map((r) => r[1]));
    return rows.map(([label, n, tone]) => `<div class="bar-row">
        <span class="bar-label">${esc(label)}</span>
        <span class="bar-track" role="img" aria-label="${esc(label)}: ${n}"><span class="bar-fill" style="width:${(n / max) * 100}%;background:var(--${tone || colour})"></span></span>
        <span class="bar-value">${n}</span></div>`).join("");
  };
  const mixRows = Object.entries(s.policy_mix).map(([t, n]) => [t, n, typeMeta(t).tone]);
  const claimRows = ["FILED", "APPROVED", "REJECTED"].map((k) => [STATUS[k].label, s.claims_count[k] || 0, STATUS[k].tone]);

  view.innerHTML = `
    <section class="hero">
      <div>
        <h2>${greeting} 👋</h2>
        <p>${plural(s.customers, "customer")} protected by ${plural(s.policies_active, "active policy", "active policies")}.
          ${waiting ? `${plural(waiting, "claim is", "claims are")} waiting for your decision.` : "No claims are waiting."}</p>
        <div class="hero-actions">
          <button class="btn btn-primary btn-lg" data-action="buy-policy">${icon("shield")}Buy a policy</button>
          <button class="btn btn-ghost btn-lg" data-action="file-claim">${icon("file")}File a claim</button>
        </div>
        <div class="hero-badges">
          <span>${icon("zap")}Price shown instantly</span>
          <span>${icon("file")}Zero paperwork</span>
          <span>${icon("bell")}Claims tracked step by step</span>
        </div>
      </div>
      <img src="/static/img/hero.svg" alt="">
    </section>

    <div class="section-head"><h2>What would you like to do?</h2></div>
    <section class="tasks">
      ${task("buy-policy", "shield", "primary", "Buy a policy", "Car, bike or health cover in three easy steps")}
      ${task("file-claim", "file", "amber", "File a claim", "Tell us what happened and how much it cost")}
      ${task("goto-renewals", "renew", "green", "Renew a policy", "Extend cover by one more year")}
      ${task("new-customer", "user-plus", "blue", "Add a customer", "Just a name and an email to start")}
    </section>

    <div class="section-head"><h2>At a glance</h2></div>
    <section class="stats">
      ${stat("Customers", s.customers, "people on the books", "users", "primary")}
      ${stat("Active policies", s.policies_active, `${s.policies_expired} expired · ${s.policies_cancelled} cancelled`, "shield", "green")}
      ${stat("Yearly premium", moneyShort(s.premium_active), "from active policies", "rupee", "blue")}
      ${stat("Claims waiting", waiting, `${moneyShort(s.claims_amount.FILED || 0)} to decide`, "clock", "amber")}
    </section>

    <section class="grid-2" style="margin-top:1rem">
      <div class="card">
        <div class="card-head"><h2>Needs your attention</h2></div>
        <div class="card-body">${attentionHtml}</div>
      </div>
      <div class="card">
        <div class="card-head"><h2>Recent activity</h2></div>
        <div class="card-body">${activityHtml}</div>
      </div>
    </section>

    <section class="grid-2" style="margin-top:1rem">
      <div class="card"><div class="card-head"><h2>Policies by type</h2></div>
        <div class="card-body"><div class="bars">${mixRows.length ? bars(mixRows, "primary") : '<p class="muted">No policies yet.</p>'}</div></div></div>
      <div class="card"><div class="card-head"><h2>Claim decisions</h2>
        <span class="muted small">${moneyShort(s.claims_amount.APPROVED || 0)} approved</span></div>
        <div class="card-body"><div class="bars">${bars(claimRows)}</div></div></div>
    </section>`;
}

function timelineItem(e) {
  const [ic, tone] = EVENT_STYLE[e.kind] || ["info", "gray"];
  return `<li><span class="t-dot tone-${tone}">${icon(ic)}</span>
    <div class="t-text">${esc(e.message)}</div><div class="t-time">${timeAgo(e.created_at)}</div></li>`;
}

/* ---------- 5b. Customers ------------------------------------------------ */

function renderCustomers(d) {
  if (!d.customers.length) {
    view.innerHTML = `<div class="card">${emptyState({
      title: "No customers yet", text: "Add your first customer. Then you can buy them a policy.",
      button: `<button class="btn btn-primary btn-lg" data-action="new-customer">${icon("user-plus")}Add a customer</button>`,
    })}</div>`;
    return;
  }

  view.innerHTML = `
    <div class="toolbar">
      <div class="search">${icon("search")}<input type="search" id="customer-search" placeholder="Search by name, email or phone" aria-label="Search customers" value="${esc(ui.customerQuery)}"></div>
      <span class="spacer"></span>
      <span class="result-count" id="customer-count" aria-live="polite"></span>
    </div>
    <div class="items" id="customer-list"></div>`;

  $("#customer-search").addEventListener("input", (e) => { ui.customerQuery = e.target.value; paint(); });

  function paint() {
    const q = ui.customerQuery.trim().toLowerCase();
    const rows = d.customers.filter((c) =>
      !q || [c.name, c.email, c.phone].some((v) => String(v || "").toLowerCase().includes(q)));
    $("#customer-count").textContent = `Showing ${rows.length} of ${d.customers.length}`;

    if (!rows.length) {
      $("#customer-list").innerHTML = `<div class="card">${emptyState({ title: "No one matches that search", text: "Check the spelling, or search by email or phone number." })}</div>`;
      return;
    }

    $("#customer-list").innerHTML = rows.map((c) => {
      const policies = d.policies.filter((p) => p.customer_id === c.id);
      const active = policies.filter((p) => p.effective_status === "ACTIVE").length;
      const claims = d.claims.filter((cl) => d.policyById.get(cl.policy_id)?.customer_id === c.id).length;
      return `<article class="card item" aria-label="${esc(c.name)}">
        <div class="item-main">
          <div class="item-title">${avatar(c)}<div>
            <div class="item-name">${esc(c.name)}</div>
            <div class="item-sub">Customer since ${fmtDate(c.created_at)}</div></div></div>
          <div><div class="kv-label">Contact</div>
            <div class="item-sub">${esc(c.email)}</div>
            <div class="item-sub">${esc(c.phone || "No phone number")}</div></div>
          <div><div class="kv-label">Cover</div>
            <div class="chips" style="margin-top:.3rem">
              <span class="chip ${active ? "tone-green" : ""}">${icon("shield")}${plural(active, "active policy", "active policies")}</span>
              <span class="chip">${icon("file")}${plural(claims, "claim")}</span></div></div>
        </div>
        <div class="item-actions">
          <button class="btn btn-primary btn-sm" data-action="view-customer" data-id="${c.id}">${icon("eye")}View profile</button>
          <button class="btn btn-ghost btn-sm" data-action="buy-policy" data-customer="${c.id}">${icon("shield")}Buy a policy</button>
          <button class="btn btn-ghost btn-sm" data-action="edit-customer" data-id="${c.id}">${icon("edit")}Edit details</button>
          <span class="spacer"></span>
          <button class="btn btn-text-danger btn-sm" data-action="delete-customer" data-id="${c.id}">${icon("trash")}Delete</button>
        </div>
      </article>`;
    }).join("");
  }
  paint();
}

/* ---------- 5c. Policies ------------------------------------------------- */

function termInfo(p) {
  if (p.effective_status === "CANCELLED") return { pct: 0, text: "Cover has stopped", tone: "" };
  const start = parseDate(p.start_date);
  const total = parseDate(p.end_date) - start;
  const pct = total > 0 ? Math.min(100, Math.max(0, ((Date.now() - start) / total) * 100)) : 100;
  const d = p.days_left;
  const text = d < 0 ? `Ended ${plural(-d, "day")} ago` : d === 0 ? "Ends today" : `${plural(d, "day")} left`;
  return { pct, text, tone: d < 0 ? "red" : p.renewal_due ? "amber" : "" };
}

function renderPolicies(d) {
  if (!d.policies.length) {
    view.innerHTML = `<div class="card">${emptyState({
      title: "No policies yet", text: "Buy car, bike or health cover for one of your customers. It takes three steps.",
      button: `<button class="btn btn-primary btn-lg" data-action="buy-policy">${icon("plus")}Buy a policy</button>`,
    })}</div>`;
    return;
  }

  const count = (fn) => d.policies.filter(fn).length;
  const filters = [
    ["ALL", "All", d.policies.length],
    ["ACTIVE", "Active", count((p) => p.effective_status === "ACTIVE")],
    ["DUE", "Renewal due", count((p) => p.renewal_due)],
    ["EXPIRED", "Expired", count((p) => p.effective_status === "EXPIRED")],
    ["CANCELLED", "Cancelled", count((p) => p.effective_status === "CANCELLED")],
  ];
  const types = [...new Set(d.policies.map((p) => p.policy_type))].sort();

  view.innerHTML = `
    <div class="toolbar">
      <div class="search">${icon("search")}<input type="search" id="policy-search" placeholder="Search by customer or policy number" aria-label="Search policies" value="${esc(ui.policyQuery)}"></div>
      ${segmented(filters, ui.policyFilter, "data-pfilter")}
      <select id="policy-type" aria-label="Type of insurance" style="width:auto;min-width:11rem">
        <option value="ALL">All types</option>
        ${types.map((t) => `<option value="${esc(t)}" ${ui.policyType === t ? "selected" : ""}>${esc(typeMeta(t).label)}</option>`).join("")}
      </select>
    </div>
    <div class="items" id="policy-list"></div>`;

  $("#policy-search").addEventListener("input", (e) => { ui.policyQuery = e.target.value; paint(); });
  $("#policy-type").addEventListener("change", (e) => { ui.policyType = e.target.value; paint(); });
  bindSegmented("data-pfilter", (v) => { ui.policyFilter = v; paint(); });

  function paint() {
    const q = ui.policyQuery.trim().toLowerCase().replace(/^#/, "");
    const rows = d.policies.filter((p) => {
      const owner = d.customerById.get(p.customer_id);
      if (ui.policyFilter === "DUE" && !p.renewal_due) return false;
      if (!["ALL", "DUE"].includes(ui.policyFilter) && p.effective_status !== ui.policyFilter) return false;
      if (ui.policyType !== "ALL" && p.policy_type !== ui.policyType) return false;
      return !q || String(p.id) === q || (owner?.name || "").toLowerCase().includes(q);
    }).sort((a, b) => b.id - a.id);

    if (!rows.length) {
      $("#policy-list").innerHTML = `<div class="card">${emptyState({ title: "No policies match", text: "Try “All” or clear the search box." })}</div>`;
      return;
    }

    $("#policy-list").innerHTML = rows.map((p) => {
      const owner = d.customerById.get(p.customer_id);
      const m = typeMeta(p.policy_type);
      const term = termInfo(p);
      const live = p.effective_status !== "CANCELLED";
      return `<article class="card item" aria-label="${esc(m.label)} number ${p.id}">
        <div class="item-main">
          <div class="item-title"><span class="tile-icon lg tone-${m.tone}">${icon(m.icon)}</span><div>
            <div class="item-name">${esc(m.label)}</div>
            <div class="item-sub">Policy #${p.id} · ${esc(owner?.name || "Unknown customer")}</div></div></div>
          <div><div class="kv-label">Price</div>
            <div class="kv-value big">${money(p.premium)}<span class="muted small"> a year</span></div>
            <div class="item-sub">Covers up to ${money(p.sum_insured)}</div></div>
          <div class="term"><div class="kv-label">Valid until</div>
            <div class="kv-value">${fmtDate(p.end_date)}</div>
            ${live ? `<div class="term-bar ${term.tone}" role="img" aria-label="${Math.round(term.pct)}% of the policy year used"><span style="width:${term.pct}%"></span></div>` : ""}
            <div class="item-sub">${term.text}</div></div>
          <div class="item-status">${badge(p.effective_status)}${p.renewal_due ? ` <span class="badge tone-amber">Renewal due</span>` : ""}</div>
        </div>
        <div class="item-actions">
          <button class="btn ${p.renewal_due || !live ? "btn-primary" : "btn-ghost"} btn-sm" data-action="renew-policy" data-id="${p.id}">${icon("renew")}${live ? "Renew" : "Renew and restart"}</button>
          ${p.effective_status === "ACTIVE" ? `<button class="btn btn-ghost btn-sm" data-action="file-claim" data-id="${p.id}">${icon("file")}File a claim</button>` : ""}
          <button class="btn btn-ghost btn-sm" data-action="certificate" data-id="${p.id}">${icon("award")}Certificate</button>
          <span class="spacer"></span>
          ${live ? `<button class="btn btn-text-danger btn-sm" data-action="cancel-policy" data-id="${p.id}">${icon("ban")}Cancel policy</button>` : ""}
        </div>
      </article>`;
    }).join("");
  }
  paint();
}

/* ---------- 5d. Claims --------------------------------------------------- */

function claimStepper(c) {
  const decided = c.status !== "FILED";
  const last = c.status === "APPROVED" ? ["ok", "Approved", "check"]
    : c.status === "REJECTED" ? ["bad", "Rejected", "x"] : ["", "Decision", "check"];
  return `<ol class="stepper" aria-label="Claim progress">
    <li class="done"><span class="s-dot">${icon("check")}</span>Filed</li>
    <li class="${decided ? "done" : "current"}"><span class="s-dot">${decided ? icon("check") : ""}</span>${decided ? "Reviewed" : "Being reviewed"}</li>
    <li class="${decided ? `done ${last[0]}` : ""}"><span class="s-dot">${decided ? icon(last[2]) : ""}</span>${last[1]}</li>
  </ol>`;
}

/* One uploaded file: preview, name, the automatic check's verdict and why, warnings. */
function docItem(doc) {
  const url = esc(docFileUrl(doc));
  const preview = doc.file_type === "pdf"
    ? `<span class="doc-thumb tile-icon tone-gray">${icon("file")}</span>`
    : `<img class="doc-thumb" src="${url}" alt="" loading="lazy">`;
  // "Check again" only where a re-run can change the result: the AI never answered
  // (rate limit, outage, no key: ai_model is empty), or a check got stuck (e.g. a restart).
  // If the AI did answer "unsure", asking again gives the same answer: a person decides.
  const stuck = doc.ai_status === "PENDING" && Date.now() - parseDate(doc.created_at) > 120_000;
  const canRecheck = (doc.ai_status === "NEEDS_HUMAN" && !doc.ai_model) || stuck;
  return `<li class="doc">
    ${preview}
    <div class="grow">
      <div class="doc-name">${esc(doc.original_name)}</div>
      <div class="item-sub">${esc(FILE_LABEL[doc.file_type] || doc.file_type)} · ${fmtSize(doc.size_bytes)}${doc.ai_document_type ? ` · ${esc(doc.ai_document_type)}` : ""}</div>
      ${doc.ai_reason ? `<p class="doc-reason">${esc(doc.ai_reason)}</p>` : ""}
      ${doc.same_file_in_claims.length ? `<p class="doc-warn">${icon("alert")}<span>The same file was also sent for claim ${doc.same_file_in_claims.map((id) => `#${id}`).join(", ")}.</span></p>` : ""}
    </div>
    <div class="doc-side">
      ${docBadge(doc.ai_status)}
      <a class="btn btn-ghost btn-sm" href="${url}" target="_blank" rel="noopener">${icon("eye")}Open<span class="sr-only"> ${esc(doc.original_name)} (opens in a new tab)</span></a>
      ${canRecheck ? `<button type="button" class="btn btn-ghost btn-sm" data-action="recheck-doc" data-id="${doc.id}">${icon("renew")}Check again</button>` : ""}
    </div>
  </li>`;
}

/** The files of one claim, or a plain message when there are none or the service is down. */
function claimDocsHtml(d, claimId) {
  if (d.documents === null) {
    return `<p class="doc-off">${icon("alert")}<span>Photos and bills can't be shown right now (the documents service is not running).</span></p>`;
  }
  const docs = d.docsByClaim.get(claimId) || [];
  return docs.length ? `<ul class="docs">${docs.map(docItem).join("")}</ul>` : `<p class="item-sub">No photos or bills yet.</p>`;
}

/**
 * Polling: the automatic check runs in the background on the server, so after an upload we
 * ask again every 3 seconds while any file is still "Being checked…". Only the file lists
 * ([data-claim-docs]) are redrawn, so a search box you are typing in is left alone.
 */
let docsPollTimer = null;
function watchPendingDocs(round = 0) {
  clearTimeout(docsPollTimer);
  const pending = (DATA?.documents || []).some((doc) => doc.ai_status === "PENDING");
  if (!pending || round >= 40) return; // give up after ~2 minutes; "Check again" is there
  docsPollTimer = setTimeout(async () => {
    const documents = await loadDocuments();
    if (!DATA || documents === null) return;
    setDocuments(DATA, documents);
    document.querySelectorAll("[data-claim-docs]").forEach((el) => {
      el.innerHTML = claimDocsHtml(DATA, Number(el.dataset.claimDocs));
    });
    watchPendingDocs(round + 1);
  }, 3000);
}

function renderClaims(d) {
  if (!d.claims.length) {
    view.innerHTML = `<div class="card">${emptyState({
      title: "No claims yet", text: "If a customer has an accident or a hospital bill, file the claim here. It takes three steps.",
      button: `<button class="btn btn-primary btn-lg" data-action="file-claim">${icon("plus")}File a claim</button>`,
    })}</div>`;
    return;
  }

  const count = (s) => d.claims.filter((c) => c.status === s).length;
  const filters = [
    ["ALL", "All", d.claims.length],
    ["FILED", "Waiting for decision", count("FILED")],
    ["APPROVED", "Approved", count("APPROVED")],
    ["REJECTED", "Rejected", count("REJECTED")],
  ];

  view.innerHTML = `
    <div class="toolbar">
      <div class="search">${icon("search")}<input type="search" id="claim-search" placeholder="Search by customer, reason or claim number" aria-label="Search claims" value="${esc(ui.claimQuery)}"></div>
      ${segmented(filters, ui.claimFilter, "data-cfilter")}
    </div>
    <div class="items" id="claim-list"></div>`;

  $("#claim-search").addEventListener("input", (e) => { ui.claimQuery = e.target.value; paint(); });
  bindSegmented("data-cfilter", (v) => { ui.claimFilter = v; paint(); });

  function paint() {
    const q = ui.claimQuery.trim().toLowerCase().replace(/^#/, "");
    const rows = d.claims.filter((c) => {
      if (ui.claimFilter !== "ALL" && c.status !== ui.claimFilter) return false;
      const owner = d.ownerOfPolicy(c.policy_id);
      return !q || String(c.id) === q || c.reason.toLowerCase().includes(q) || (owner?.name || "").toLowerCase().includes(q);
    // Claims waiting for a decision first, then newest first.
    }).sort((a, b) => (b.status === "FILED") - (a.status === "FILED") || b.id - a.id);

    if (!rows.length) {
      $("#claim-list").innerHTML = `<div class="card">${emptyState({ title: "No claims match", text: "Try “All” or clear the search box." })}</div>`;
      return;
    }

    $("#claim-list").innerHTML = rows.map((c) => {
      const p = d.policyById.get(c.policy_id);
      const owner = d.ownerOfPolicy(c.policy_id);
      const m = typeMeta(p?.policy_type);
      const pct = p ? Math.round((c.amount / p.sum_insured) * 100) : null;
      const tone = STATUS[c.status]?.tone || "gray";
      return `<article class="card item" aria-label="Claim number ${c.id}">
        <div class="item-main">
          <div class="item-title"><span class="tile-icon lg tone-${tone}">${icon("file")}</span><div>
            <div class="item-name">${money(c.amount)} claim</div>
            <div class="item-sub">Claim #${c.id} · filed ${fmtDate(c.created_at)}</div></div></div>
          <div><div class="kv-label">Customer</div>
            <div class="kv-value">${esc(owner?.name || "—")}</div>
            <div class="item-sub">${esc(m.label)} #${c.policy_id}${pct !== null ? ` · ${pct}% of cover` : ""}</div></div>
          <div><div class="kv-label">What happened</div>
            <div>${esc(c.reason)}</div></div>
          <div class="item-status">${badge(c.status)}</div>
        </div>
        <div class="item-note">${claimStepper(c)}
          ${c.decision_note ? `<p class="note ${c.status === "REJECTED" ? "red" : "green"}" style="margin-top:.9rem"><strong>Note:</strong> ${esc(c.decision_note)}</p>` : ""}
          ${c.decided_at ? `<p class="item-sub" style="margin-top:.5rem">Decided on ${fmtDate(c.decided_at)}</p>` : ""}
          <h4 class="section-title">Photos and bills</h4>
          <div data-claim-docs="${c.id}">${claimDocsHtml(d, c.id)}</div>
        </div>
        ${c.status === "FILED" ? `<div class="item-actions">
          <button class="btn btn-success btn-sm" data-action="approve-claim" data-id="${c.id}">${icon("check")}Approve</button>
          <button class="btn btn-ghost btn-sm" data-action="reject-claim" data-id="${c.id}">${icon("x")}Reject</button>
          ${d.documents !== null ? `<button class="btn btn-ghost btn-sm" data-action="add-docs" data-id="${c.id}">${icon("paperclip")}Add photos or bills</button>` : ""}
          <span class="spacer"></span>
          ${owner ? `<button class="btn btn-ghost btn-sm" data-action="view-customer" data-id="${owner.id}">${icon("eye")}View customer</button>` : ""}
        </div>` : ""}
      </article>`;
    }).join("");
  }
  paint();
}

/* ---------- 5e. How it works --------------------------------------------- */

function renderHelp() {
  const journey = (img, title, steps, action, label) => `
    <article class="card journey">
      <img src="/static/img/${img}.svg" alt="">
      <h3>${title}</h3>
      <ol>${steps.map((s) => `<li>${s}</li>`).join("")}</ol>
      <button class="btn btn-primary" data-action="${action}">${label} ${icon("arrow")}</button>
    </article>`;

  const faq = (q, a) => `<details><summary>${q}</summary><p>${a}</p></details>`;

  view.innerHTML = `
    <section class="journeys">
      ${journey("step-buy", "1. Buy a policy", [
        "Choose who the policy is for.",
        "Pick car, bike or health, and how much cover you want.",
        "See the price straight away, check it, and confirm.",
      ], "buy-policy", "Buy a policy")}
      ${journey("step-renew", "2. Renew every year", [
        "We show which policies end in the next 30 days.",
        "Press <strong>Renew</strong>. Cover is extended by one year.",
        "Renewing early never loses days you already paid for.",
      ], "goto-renewals", "See renewals")}
      ${journey("step-claim", "3. Make a claim", [
        "Choose the policy and say what happened.",
        "Enter how much it cost and add photos or bills.",
        "A quick automatic check looks at each file. A person makes the final decision.",
      ], "file-claim", "File a claim")}
    </section>

    <div class="section-head"><h2>Questions people ask</h2></div>
    <div class="card"><div class="card-body faq">
      ${faq("How is the price worked out?", "The price depends on the type of insurance and the amount of cover. The server works it out and you see it before you confirm. Nothing is charged until you press Buy.")}
      ${faq("What happens if I renew early?", "Your extra year starts from the day your current cover ends, so you never lose days you have already paid for. If the policy has already ended, the new year starts today.")}
      ${faq("What does “Waiting for decision” mean?", "The claim has been received and is being checked. When it is approved or rejected you will see a note explaining why.")}
      ${faq("What happens to my photos and bills?", "Each file gets a quick automatic check: is it readable, and does it fit this claim? A file that clearly doesn't (for example a holiday photo) is marked “Not accepted” with the reason, and you can send a better one. Your claim is never rejected by the automatic check: a person always looks at the claim and makes the decision.")}
      ${faq("Which files can I send?", `Photos (JPG, PNG or WebP) and PDF files${UPLOAD_RULES ? `, up to ${UPLOAD_RULES.max_upload_mb} MB each` : ""}. Please send only made-up sample documents here: this is a demo, and files are checked by an outside AI service.`)}
      ${faq("Can I make the text bigger?", "Yes. Use the <strong>Text size</strong> buttons in the menu on the left: A, a larger A, or the largest A. You can also switch between light and dark colours. Your choice is remembered on this device.")}
      ${faq("Is this real insurance?", "No. Mini ACKO is a learning project that shows how an insurance app works behind the scenes. It is not connected to ACKO and no real policies or payments are made.")}
    </div></div>

    <div class="section-head"><h2>Under the hood</h2><a class="btn btn-ghost btn-sm" href="/docs" target="_blank" rel="noopener">${icon("code")}Open API docs</a></div>
    <section class="tech">
      <div class="card card-body"><h3>Backend</h3><p class="muted" style="margin-top:.4rem">FastAPI with routers, dependency injection and response models. Every button on this site calls an endpoint such as <code>POST /policies</code> or <code>POST /claims/{id}/decision</code>.</p></div>
      <div class="card card-body"><h3>Database</h3><p class="muted" style="margin-top:.4rem">SQLite in a file on disk. Foreign keys, a UNIQUE email, transactions, a small migration and an audit log in the <code>events</code> table.</p></div>
      <div class="card card-body"><h3>Frontend</h3><p class="muted" style="margin-top:.4rem">Plain HTML, CSS and JavaScript, served by FastAPI. No framework and no build step: <code>fetch()</code>, a hash router and native <code>&lt;dialog&gt;</code>.</p></div>
      <div class="card card-body"><h3>Documents service</h3><p class="muted" style="margin-top:.4rem">A second, separate service (a microservice) with its own database and files. It checks file types by their first bytes, limits size, and asks an AI model for a first opinion in the background. It talks to the main service over HTTP only.</p>
        ${DOCS_URL ? `<a class="btn btn-ghost btn-sm" style="margin-top:.8rem" href="${esc(DOCS_URL)}/docs" target="_blank" rel="noopener">${icon("code")}Its API docs</a>` : ""}</div>
    </section>`;
}

/* ---------- 6a. Flow modal (one engine for every form) ------------------- */

const modal = $("#modal");
const modalForm = $("#modal-form");
const modalBody = $("#modal-body");
const btnSubmit = $("#modal-submit");
const btnBack = $("#modal-back");
const btnCancel = $("#modal-cancel");
const KEEP_OPEN = Symbol("keep-open");

let flow = null;

/**
 * Open a form in the modal. One step = a simple form; several steps = a guided flow.
 *
 *   title         shown above the steps
 *   steps         [{ title, render(state) -> html, onShow?(body, state), save?(values, state) }]
 *   finish(state) async; does the API call. Throw to stay on the step and show the error.
 *   done(result)  optional; html for a "Done!" screen shown after finish succeeds
 *   submitLabel   text (or function of state) for the last step's button
 *   tone          "primary" | "danger" | "success" (colour of that button)
 */
function openFlow(cfg) {
  flow = { submitLabel: "Save", tone: "primary", cancelLabel: "Cancel", state: {}, ...cfg, index: 0, finished: false };
  renderStep();
  if (!modal.open) modal.showModal();
  focusFirstField();
}

function renderStep() {
  const steps = flow.steps;
  const step = steps[flow.index];
  const multi = steps.length > 1;
  const last = flow.index === steps.length - 1;

  $("#modal-step").hidden = !multi;
  $("#modal-step").textContent = `${flow.title} · Step ${flow.index + 1} of ${steps.length}`;
  $("#modal-title").textContent = multi ? step.title : flow.title;
  $("#modal-progress").hidden = !multi;
  $("#modal-progress").innerHTML = steps.map((_, i) => `<li class="${i <= flow.index ? "done" : ""}"></li>`).join("");

  // Each step gets a fresh wrapper element. Listeners a step adds in onShow live on that
  // wrapper, so they disappear with it instead of piling up when you go Back and Next.
  const wrap = document.createElement("div");
  wrap.innerHTML = step.render(flow.state);
  modalBody.replaceChildren(wrap);
  hydrateIcons(wrap);

  btnBack.hidden = flow.index === 0;
  btnCancel.hidden = false;
  btnCancel.textContent = flow.cancelLabel;
  const label = typeof flow.submitLabel === "function" ? flow.submitLabel(flow.state) : flow.submitLabel;
  btnSubmit.className = `btn btn-${last ? flow.tone : "primary"}`;
  btnSubmit.innerHTML = last ? esc(label) : `Next ${icon("arrow")}`;
  step.onShow?.(wrap, flow.state);
}

function focusFirstField() {
  const first = modalBody.querySelector("input:not([type=radio]):not([type=hidden]), select, textarea, input[type=radio]:checked");
  (first || btnSubmit).focus();
}

function saveStep() {
  flow.steps[flow.index].save?.(Object.fromEntries(new FormData(modalForm)), flow.state, modalBody);
}

modalForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!flow) return;
  if (flow.finished) { modal.close(); return; }

  saveStep();
  if (flow.index < flow.steps.length - 1) {
    flow.index++;
    renderStep();
    focusFirstField();
    return;
  }

  const label = btnSubmit.innerHTML;
  btnSubmit.disabled = true;
  btnSubmit.textContent = "Please wait…";
  try {
    const result = await flow.finish(flow.state);
    if (result === KEEP_OPEN) return;
    refresh(); // repaint the page behind the modal
    if (flow.done) showDone(flow.done(result, flow.state));
    else modal.close();
  } catch (err) {
    toast(err.message, "error");
  } finally {
    btnSubmit.disabled = false;
    if (flow && !flow.finished) btnSubmit.innerHTML = label;
  }
});

btnBack.addEventListener("click", () => {
  saveStep();
  flow.index--;
  renderStep();
  focusFirstField();
});

function showDone(html) {
  flow.finished = true;
  $("#modal-step").hidden = true;
  $("#modal-title").textContent = "All done";
  $("#modal-progress").innerHTML = flow.steps.map(() => '<li class="done"></li>').join("");
  modalBody.innerHTML = html;
  hydrateIcons(modalBody);
  btnBack.hidden = true;
  btnCancel.hidden = true;
  btnSubmit.className = "btn btn-primary";
  btnSubmit.textContent = "Done";
  btnSubmit.focus();
}

modal.addEventListener("close", () => { flow = null; });

/** A one-step "Are you sure?" dialog. */
function confirmFlow({ title, message, extra = "", confirmLabel, tone = "primary", onConfirm, onShow }) {
  openFlow({
    title, tone, submitLabel: confirmLabel, cancelLabel: "No, go back",
    steps: [{ render: () => `<p class="confirm-text">${message}</p>${extra}`, onShow }],
    finish: onConfirm,
  });
}

// Close buttons close their dialog. A click on the dark backdrop closes the drawer, but not
// the modal: losing a half-filled form by a stray click is frustrating.
document.querySelectorAll("dialog").forEach((dlg) => {
  dlg.addEventListener("click", (e) => {
    if (e.target.closest("[data-close]") || (e.target === dlg && dlg.id === "drawer")) dlg.close();
  });
});

/* ---------- 6b. Toasts --------------------------------------------------- */

function toast(message, type = "success") {
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  el.setAttribute("role", type === "error" ? "alert" : "status");
  el.innerHTML = `${icon(type === "error" ? "alert" : "check-circle")}<div>${esc(message)}</div>
    <button class="t-close" aria-label="Dismiss message">×</button>`;
  const remove = () => { el.classList.add("leaving"); setTimeout(() => el.remove(), 250); };
  el.querySelector(".t-close").addEventListener("click", remove);
  $("#toasts").appendChild(el);
  setTimeout(remove, type === "error" ? 9000 : 5000); // errors stay longer: more to read
}

/* ---------- 6c. Customer drawer ------------------------------------------ */

let drawerCustomerId = null;

async function openCustomerDrawer(id) {
  drawerCustomerId = id;
  $("#drawer-body").innerHTML = `<div class="skeleton-card"><div class="skeleton" style="height:4rem;width:4rem;border-radius:50%"></div>
    <div class="skeleton" style="width:60%"></div><div class="skeleton" style="width:40%"></div></div>`;
  if (!$("#drawer").open) $("#drawer").showModal();
  await loadDrawer(id);
}

async function loadDrawer(id) {
  try {
    const [s, history] = await Promise.all([
      api("GET", `/customers/${id}/summary`),
      api("GET", `/activity?customer_id=${id}&limit=10`),
    ]);
    const c = s.customer;
    const hasActive = s.policies.some((p) => p.effective_status === "ACTIVE");
    $("#drawer-body").innerHTML = `
      <div class="profile">${avatar(c, "lg")}
        <div><h3>${esc(c.name)}</h3>
          <div class="muted">Customer #${c.id} · since ${fmtDate(c.created_at)}</div></div>
      </div>
      <div class="chips" style="margin-bottom:1.1rem">
        <span class="chip">${icon("mail")}${esc(c.email)}</span>
        <span class="chip">${icon("phone")}${esc(c.phone || "No phone number")}</span>
      </div>
      <div class="kv-cards">
        <div class="card"><div class="kv-label">Premium paid</div><div class="v">${money(s.total_premium_paid)}</div></div>
        <div class="card"><div class="kv-label">Claims made</div><div class="v">${s.total_claims}</div></div>
      </div>
      <div class="button-row">
        <button class="btn btn-primary btn-sm" data-action="buy-policy" data-customer="${c.id}">${icon("shield")}Buy a policy</button>
        ${hasActive ? `<button class="btn btn-ghost btn-sm" data-action="file-claim" data-customer="${c.id}">${icon("file")}File a claim</button>` : ""}
        <button class="btn btn-ghost btn-sm" data-action="edit-customer" data-id="${c.id}">${icon("edit")}Edit details</button>
      </div>

      <h4 class="section-title">Policies (${s.policies.length})</h4>
      ${s.policies.length ? s.policies.map((p) => {
        const m = typeMeta(p.policy_type);
        return `<div class="mini">
          <span class="tile-icon tone-${m.tone}">${icon(m.icon)}</span>
          <div class="grow"><div style="font-weight:700">${esc(m.label)} · #${p.id}</div>
            <div class="item-sub">${money(p.premium)} a year · until ${fmtDate(p.end_date)}</div></div>
          ${badge(p.effective_status)}
        </div>`;
      }).join("") : `<p class="muted">No policies yet.</p>`}

      <h4 class="section-title">History</h4>
      ${history.length ? `<ol class="timeline">${history.map(timelineItem).join("")}</ol>` : `<p class="muted">Nothing yet.</p>`}`;
  } catch (err) {
    $("#drawer-body").innerHTML = emptyState({ title: "We couldn't load this customer", text: err.message });
  }
}
$("#drawer").addEventListener("close", () => { drawerCustomerId = null; });

/* ---------- 7. Actions --------------------------------------------------- */

function openCustomerForm(customer) {
  const editing = Boolean(customer);
  openFlow({
    title: editing ? "Edit customer details" : "Add a customer",
    submitLabel: editing ? "Save changes" : "Add customer",
    steps: [{
      render: () => `
        <div class="field"><label for="f-name">Full name</label>
          <input id="f-name" name="name" autocomplete="name" placeholder="For example: Riya Sharma" value="${esc(customer?.name)}"></div>
        <div class="field"><label for="f-email">Email address</label>
          <input id="f-email" name="email" type="email" autocomplete="email" placeholder="riya@example.com" value="${esc(customer?.email)}">
          <span class="hint">Each customer needs a different email.</span></div>
        <div class="field"><label for="f-phone">Phone number <span class="hint">(optional)</span></label>
          <input id="f-phone" name="phone" type="tel" autocomplete="tel" placeholder="98765 43210" value="${esc(customer?.phone)}"></div>`,
      save: (v, s) => Object.assign(s, { name: v.name.trim(), email: v.email.trim(), phone: v.phone.trim() || null }),
    }],
    finish: async (s) => {
      const saved = editing
        ? await api("PUT", `/customers/${customer.id}`, s)
        : await api("POST", "/customers", s);
      if (editing) toast(`${saved.name}'s details are saved`);
      return saved;
    },
    done: editing ? undefined : (c) => `<div class="success">
      <img src="/static/img/success.svg" alt="">
      <h3>${esc(c.name)} is now a customer</h3>
      <p>Next, you can buy them their first policy.</p>
      <button type="button" class="btn btn-ghost" data-action="buy-policy" data-customer="${c.id}">${icon("shield")}Buy a policy for ${esc(c.name.split(" ")[0])}</button>
    </div>`,
  });
}

function deleteCustomer(c) {
  const policies = DATA.policies.filter((p) => p.customer_id === c.id);
  const claims = DATA.claims.filter((cl) => policies.some((p) => p.id === cl.policy_id));
  confirmFlow({
    title: `Delete ${c.name}?`,
    message: `This permanently deletes <strong>${esc(c.name)}</strong>, their ${plural(policies.length, "policy", "policies")} and ${plural(claims.length, "claim")}.`,
    extra: `<div class="callout warn">${icon("alert")}<div>This cannot be undone. A record that it happened is kept in the activity history.</div></div>`,
    confirmLabel: "Yes, delete for good",
    tone: "danger",
    onConfirm: async () => {
      await api("DELETE", `/customers/${c.id}`);
      if (drawerCustomerId === c.id) $("#drawer").close();
      toast(`${c.name} has been deleted`);
    },
  });
}

/* BUY: three steps (who, what, confirm) then a "done" screen. */
function openBuyPolicy(presetCustomerId) {
  if (!DATA.customers.length) {
    toast("First add a customer. Then you can buy them a policy.", "error");
    openCustomerForm();
    return;
  }
  const many = DATA.customers.length > 6;

  openFlow({
    title: "Buy a policy",
    state: { customerId: presetCustomerId || DATA.customers[0].id, type: "car", cover: 500000 },
    submitLabel: (s) => (s.premium ? `Buy for ${money(s.premium)} a year` : "Buy policy"),
    steps: [
      {
        title: "Who is the policy for?",
        render: (s) => `
          ${many ? `<div class="field" style="margin-bottom:.8rem"><label for="f-find">Find a customer</label>
            <input id="f-find" type="search" placeholder="Type a name"></div>` : ""}
          <div class="choices list-mode" role="radiogroup" aria-label="Customer">
            ${DATA.customers.map((c) => `<div class="choice" data-name="${esc(c.name.toLowerCase())}">
              <input type="radio" name="customer_id" id="c-${c.id}" value="${c.id}" ${c.id === s.customerId ? "checked" : ""}>
              <label for="c-${c.id}">${avatar(c)}<div><div>${esc(c.name)}</div><div class="hint">${esc(c.email)}</div></div><span class="tick">${icon("check")}</span></label>
            </div>`).join("")}
          </div>`,
        onShow: (body) => {
          body.querySelector("#f-find")?.addEventListener("input", (e) => {
            const q = e.target.value.toLowerCase();
            body.querySelectorAll(".choice").forEach((el) => { el.hidden = !el.dataset.name.includes(q); });
          });
          body.querySelector("input[type=radio]:checked")?.scrollIntoView({ block: "nearest" });
        },
        save: (v, s) => { s.customerId = Number(v.customer_id); },
      },
      {
        title: "Choose the cover",
        render: (s) => `
          <div class="field"><span class="label" id="type-label">Type of insurance</span>
            <div class="choices" role="radiogroup" aria-labelledby="type-label">
              ${Object.entries(TYPES).map(([t, m]) => `<div class="choice">
                <input type="radio" name="policy_type" id="t-${t}" value="${t}" ${s.type === t ? "checked" : ""}>
                <label for="t-${t}"><span class="tile-icon lg tone-${m.tone}">${icon(m.icon)}</span>
                  <div><div>${esc(cap(t))}</div><div class="hint">${esc(m.tagline)}</div></div></label>
              </div>`).join("")}
            </div></div>
          <div class="field"><label for="f-cover">How much cover?</label>
            <div class="input-prefix"><span>₹</span><input id="f-cover" name="sum_insured" type="number" inputmode="numeric" step="1000" value="${s.cover}"></div>
            <span class="hint">The most that can be paid out for a claim. Tap an amount or type your own.</span>
            <div class="quick-picks" id="cover-picks"></div></div>
          <div class="quote" aria-live="polite">
            <div><div class="label">Price</div><div class="hint">Worked out by the server as you choose</div></div>
            <div class="amount"><span id="quote-amount">…</span><span class="per"> a year</span></div>
          </div>`,
        onShow: (body, s) => {
          const coverInput = body.querySelector("#f-cover");
          const currentType = () => body.querySelector("[name=policy_type]:checked").value;

          const drawPicks = () => {
            body.querySelector("#cover-picks").innerHTML = typeMeta(currentType()).covers.map((n) =>
              `<button type="button" data-cover="${n}" aria-pressed="${Number(coverInput.value) === n}">${moneyShort(n)}</button>`).join("");
          };

          // Ask the server for the price, so pricing rules live only in services.py.
          let requestNo = 0;
          const updateQuote = debounce(async () => {
            const out = body.querySelector("#quote-amount");
            const cover = Number(coverInput.value);
            s.premium = undefined;
            if (!cover) { out.textContent = "—"; return; }
            const mine = ++requestNo;
            try {
              const q = await api("GET", `/policies/quote?policy_type=${encodeURIComponent(currentType())}&sum_insured=${cover}`);
              if (mine !== requestNo || !out.isConnected) return; // a newer request or step is showing
              out.textContent = money(q.premium);
              s.premium = q.premium;
            } catch { out.textContent = "—"; }
          }, 200);

          body.addEventListener("change", (e) => { if (e.target.name === "policy_type") { drawPicks(); updateQuote(); } });
          coverInput.addEventListener("input", () => { drawPicks(); updateQuote(); });
          body.querySelector("#cover-picks").addEventListener("click", (e) => {
            const b = e.target.closest("[data-cover]");
            if (!b) return;
            coverInput.value = b.dataset.cover;
            drawPicks();
            updateQuote();
          });
          drawPicks();
          updateQuote();
        },
        save: (v, s) => { s.type = v.policy_type; s.cover = Number(v.sum_insured); },
      },
      {
        title: "Check and confirm",
        render: (s) => {
          const c = DATA.customerById.get(s.customerId);
          return `<dl class="review">
              <dt>Customer</dt><dd>${esc(c?.name)}</dd>
              <dt>Insurance</dt><dd>${esc(typeMeta(s.type).label)}</dd>
              <dt>Cover up to</dt><dd>${money(s.cover)}</dd>
              <dt>Lasts</dt><dd>1 year from today</dd>
              <dt>Price</dt><dd class="total"><span id="review-price">${s.premium ? money(s.premium) : "…"}</span> a year</dd>
            </dl>
            <div class="callout">${icon("info")}<div>You can renew or cancel at any time from the Policies page.</div></div>`;
        },
        onShow: async (body, s) => {
          // Re-check the price in case the last quote had not arrived yet.
          const q = await api("GET", `/policies/quote?policy_type=${encodeURIComponent(s.type)}&sum_insured=${s.cover}`).catch(() => null);
          if (q && flow && body.querySelector("#review-price")) {
            s.premium = q.premium;
            body.querySelector("#review-price").textContent = money(q.premium);
            btnSubmit.textContent = `Buy for ${money(q.premium)} a year`;
          }
        },
      },
    ],
    finish: (s) => api("POST", "/policies", { customer_id: s.customerId, policy_type: s.type, sum_insured: s.cover }),
    done: (p) => {
      const c = DATA.customerById.get(p.customer_id);
      return `<div class="success">
        <img src="/static/img/success.svg" alt="">
        <h3>Policy #${p.id} is active</h3>
        <p>${esc(c?.name || "The customer")} is covered up to ${money(p.sum_insured)} until ${fmtDate(p.end_date)}.</p>
        <button type="button" class="btn btn-ghost" data-action="certificate" data-id="${p.id}">${icon("award")}View the certificate</button>
      </div>`;
    },
  });
}

/* CLAIM: four steps (which policy, what happened, photos and bills, confirm) then "done". */
function openFileClaim(presetPolicyId, presetCustomerId) {
  let eligible = DATA.policies.filter((p) => p.effective_status === "ACTIVE");
  if (presetCustomerId) eligible = eligible.filter((p) => p.customer_id === presetCustomerId);
  if (!eligible.length) {
    toast("There is no active policy to claim against. Buy or renew a policy first.", "error");
    return;
  }
  const policyLabel = (p) => `${typeMeta(p.policy_type).label} #${p.id}`;

  openFlow({
    title: "File a claim",
    state: { policyId: eligible.some((p) => p.id === presetPolicyId) ? presetPolicyId : eligible[0].id, amount: "", reason: "", files: [] },
    submitLabel: "File the claim",
    steps: [
      {
        title: "Which policy is the claim for?",
        render: (s) => `<div class="choices list-mode" role="radiogroup" aria-label="Policy">
          ${eligible.map((p) => {
            const m = typeMeta(p.policy_type);
            return `<div class="choice">
              <input type="radio" name="policy_id" id="p-${p.id}" value="${p.id}" ${p.id === s.policyId ? "checked" : ""}>
              <label for="p-${p.id}"><span class="tile-icon tone-${m.tone}">${icon(m.icon)}</span>
                <div><div>${esc(policyLabel(p))}</div><div class="hint">${esc(DATA.customerById.get(p.customer_id)?.name)} · covers up to ${money(p.sum_insured)}</div></div>
                <span class="tick">${icon("check")}</span></label>
            </div>`;
          }).join("")}</div>`,
        save: (v, s) => { s.policyId = Number(v.policy_id); },
      },
      {
        title: "Tell us what happened",
        render: (s) => {
          const p = DATA.policyById.get(s.policyId);
          const reasons = typeMeta(p.policy_type).reasons;
          return `
            <div class="field"><label for="f-reason">What happened?</label>
              ${reasons.length ? `<div class="quick-picks" id="reason-picks" style="margin:0 0 .4rem">${reasons.map((r) =>
                `<button type="button" data-reason="${esc(r)}">${esc(r)}</button>`).join("")}</div>` : ""}
              <textarea id="f-reason" name="reason" placeholder="Describe it in your own words">${esc(s.reason)}</textarea></div>
            <div class="field"><label for="f-amount">How much did it cost?</label>
              <div class="input-prefix"><span>₹</span><input id="f-amount" name="amount" type="number" inputmode="numeric" step="500" placeholder="25000" value="${esc(s.amount)}"></div>
              <span class="hint">This policy covers up to ${money(p.sum_insured)}.</span></div>`;
        },
        onShow: (body) => {
          body.querySelector("#reason-picks")?.addEventListener("click", (e) => {
            const b = e.target.closest("[data-reason]");
            if (!b) return;
            const box = body.querySelector("#f-reason");
            box.value = b.dataset.reason;
            box.focus();
          });
        },
        save: (v, s) => { s.reason = v.reason.trim(); s.amount = v.amount; },
      },
      {
        title: "Add photos or bills",
        render: () => (DATA.documents !== null && UPLOAD_RULES
          ? `<p class="confirm-text">Photos of the damage, a repair bill or a hospital bill help a person decide faster. <span class="hint">(optional)</span></p>
             ${filePickerHtml()}`
          : `<div class="callout warn">${icon("alert")}<div>Files can't be added right now. You can still file the claim, and add photos or bills later from the Claims page.</div></div>`),
        onShow: (body, s) => bindFilePicker(body, s),
      },
      {
        title: "Check and file",
        render: (s) => {
          const p = DATA.policyById.get(s.policyId);
          return `<dl class="review">
              <dt>Policy</dt><dd>${esc(policyLabel(p))}</dd>
              <dt>Customer</dt><dd>${esc(DATA.customerById.get(p.customer_id)?.name)}</dd>
              <dt>What happened</dt><dd>${esc(s.reason || "—")}</dd>
              <dt>Photos and bills</dt><dd>${s.files.length ? plural(s.files.length, "file") : "None"}</dd>
              <dt>Amount</dt><dd class="total">${money(s.amount)}</dd>
            </dl>
            <div class="callout">${icon("info")}<div>After filing, you can follow the claim step by step on the Claims page.</div></div>`;
        },
      },
    ],
    // Two services, in order: core creates the claim, then the documents service gets its
    // files. If the files fail, the claim still exists, so we never throw after step one.
    finish: async (s) => {
      const claim = await api("POST", "/claims", { policy_id: s.policyId, amount: Number(s.amount), reason: s.reason });
      const uploads = await uploadFiles(claim.id, s.files, showUploadProgress);
      return { claim, uploads };
    },
    done: ({ claim: c, uploads }) => `<div class="success">
        <img src="/static/img/success.svg" alt="">
        <h3>Claim #${c.id} is filed</h3>
        <p>${money(c.amount)} for “${esc(c.reason)}”. It is now waiting for a decision.</p>
        <div style="margin-top:1.2rem">${claimStepper(c)}</div>
      </div>
      ${uploads.length ? uploadReportHtml(c.id, uploads) : ""}
      <div class="success"><button type="button" class="btn btn-ghost" data-action="goto" data-href="#/claims" data-filter="FILED">${icon("eye")}Follow it on the Claims page</button></div>`,
  });
}

/* ADD FILES to an existing claim: one step, then a report of what was sent. */
function openAddDocuments(claimId) {
  if (DATA.documents === null || !UPLOAD_RULES) {
    toast("Files can't be added right now: the documents service is not running.", "error");
    return;
  }
  openFlow({
    title: `Add photos or bills to claim #${claimId}`,
    state: { files: [] },
    submitLabel: "Send files",
    steps: [{ render: () => filePickerHtml(), onShow: (body, s) => bindFilePicker(body, s) }],
    finish: (s) => uploadFiles(claimId, s.files, showUploadProgress),
    done: (uploads) => {
      const sent = uploads.filter((u) => u.doc).length;
      return `<div class="success">
          <img src="/static/img/success.svg" alt="">
          <h3>${sent ? `${plural(sent, "file")} sent` : "No files were sent"}</h3>
          <p>${sent ? "Each file gets a quick automatic check. A person still makes the final decision on the claim." : "Choose a photo or bill to send one."}</p>
        </div>
        ${uploads.length ? uploadReportHtml(claimId, uploads) : ""}`;
    },
  });
}

/* The file picker used in both flows. A hidden <input type="file"> opened by a big button. */
function filePickerHtml() {
  return `<input type="file" id="f-files" multiple accept="${esc(UPLOAD_RULES.accept)}" hidden>
    <button type="button" class="btn btn-ghost btn-lg" id="pick-files">${icon("paperclip")}Choose photos or bills</button>
    <p class="hint" style="margin-top:.5rem">Photos (JPG, PNG, WebP) or PDF files, up to ${UPLOAD_RULES.max_upload_mb} MB each.</p>
    <p class="doc-warn" id="pick-error" hidden></p>
    <ul class="docs" id="picked-files" style="margin-top:.8rem"></ul>`;
}

function bindFilePicker(body, s) {
  const input = body.querySelector("#f-files");
  if (!input) return; // the documents service is down: nothing to bind
  const list = body.querySelector("#picked-files");
  const errorBox = body.querySelector("#pick-error");
  const maxBytes = UPLOAD_RULES.max_upload_mb * 1048576;
  let previewUrls = [];

  const draw = () => {
    previewUrls.forEach(URL.revokeObjectURL); // free the memory of old previews
    previewUrls = s.files.map((f) => (f.type.startsWith("image/") ? URL.createObjectURL(f) : null));
    list.innerHTML = s.files.map((f, i) => `<li class="doc">
        ${previewUrls[i] ? `<img class="doc-thumb" src="${previewUrls[i]}" alt="">` : `<span class="doc-thumb tile-icon tone-gray">${icon("file")}</span>`}
        <div class="grow"><div class="doc-name">${esc(f.name)}</div><div class="item-sub">${fmtSize(f.size)}</div></div>
        <button type="button" class="btn btn-ghost btn-sm" data-remove="${i}">${icon("x")}Remove<span class="sr-only"> ${esc(f.name)}</span></button>
      </li>`).join("");
  };

  body.querySelector("#pick-files").addEventListener("click", () => input.click());
  input.addEventListener("change", () => {
    // Size is checked here only so nobody waits for an upload that will fail.
    // The documents service checks again; that check is the one that counts.
    const tooBig = [...input.files].filter((f) => f.size > maxBytes);
    s.files.push(...[...input.files].filter((f) => f.size <= maxBytes));
    errorBox.hidden = !tooBig.length;
    errorBox.innerHTML = tooBig.length
      ? `${icon("alert")}<span>${esc(tooBig.map((f) => f.name).join(", "))}: bigger than ${UPLOAD_RULES.max_upload_mb} MB, so not added.</span>`
      : "";
    input.value = ""; // lets you pick the same file again after removing it
    draw();
  });
  list.addEventListener("click", (e) => {
    const b = e.target.closest("[data-remove]");
    if (!b) return;
    s.files.splice(Number(b.dataset.remove), 1);
    draw();
  });
  draw();
}

// A preview that can't be drawn (e.g. a text file named ".jpg") becomes a plain file icon
// instead of a broken-image symbol. "error" events don't bubble, so listen in the capture phase.
document.addEventListener("error", (e) => {
  if (!(e.target instanceof HTMLImageElement) || !e.target.classList.contains("doc-thumb")) return;
  const fallback = document.createElement("span");
  fallback.className = "doc-thumb tile-icon tone-gray";
  fallback.innerHTML = icon("file");
  e.target.replaceWith(fallback);
}, true);

/* While files upload, the submit button shows which file and how far along it is. */
function showUploadProgress(n, total, pct) {
  btnSubmit.textContent = total > 1 ? `Sending file ${n} of ${total}… ${pct}%` : `Sending file… ${pct}%`;
}

/* After uploading: files that failed (with the reason), then the live list of sent files. */
function uploadReportHtml(claimId, uploads) {
  const failed = uploads.filter((u) => u.error);
  const sent = uploads.filter((u) => u.doc).map((u) => u.doc);
  return `${failed.length ? `<div class="callout warn">${icon("alert")}<div><strong>${plural(failed.length, "file was", "files were")} not sent:</strong>
        <ul class="plain">${failed.map((u) => `<li>${esc(u.file.name)}: ${esc(u.error)}</li>`).join("")}</ul></div></div>` : ""}
    ${sent.length ? `<h4 class="section-title">Automatic check</h4>
      <div data-claim-docs="${claimId}"><ul class="docs">${sent.map(docItem).join("")}</ul></div>` : ""}`;
}

function renewPolicy(p) {
  const owner = DATA.customerById.get(p.customer_id);
  const from = p.days_left < 0 ? "today, because it has already ended" : `the day it ends now (${fmtDate(p.end_date)})`;
  confirmFlow({
    title: `Renew policy #${p.id}?`,
    message: `${esc(owner?.name || "The customer")}'s ${esc(typeMeta(p.policy_type).label.toLowerCase())} will be extended by <strong>one year</strong>, starting from ${from}.`,
    extra: `<dl class="review" style="margin-top:1rem">
        <dt>Cover up to</dt><dd>${money(p.sum_insured)}</dd>
        <dt>New price</dt><dd class="total"><span id="renew-price">…</span> a year</dd></dl>
      ${p.effective_status === "CANCELLED" ? `<div class="callout">${icon("info")}<div>This policy was cancelled. Renewing makes it active again.</div></div>` : ""}`,
    confirmLabel: "Yes, renew for one year",
    onShow: async (body) => {
      // Renewal is re-priced at today's rates; ask the server what that is.
      const q = await api("GET", `/policies/quote?policy_type=${encodeURIComponent(p.policy_type)}&sum_insured=${p.sum_insured}`).catch(() => null);
      const el = body.querySelector("#renew-price");
      if (el) el.textContent = q ? money(q.premium) : "—";
    },
    onConfirm: async () => {
      const updated = await api("POST", `/policies/${p.id}/renew`);
      toast(`Policy #${p.id} is renewed. It now runs until ${fmtDate(updated.end_date)}.`);
    },
  });
}

function cancelPolicy(p) {
  confirmFlow({
    title: `Cancel policy #${p.id}?`,
    message: "Cover stops now. The policy and its claims stay on record, and you can renew it later to restart cover.",
    confirmLabel: "Yes, cancel this policy",
    tone: "danger",
    onConfirm: async () => {
      await api("POST", `/policies/${p.id}/cancel`);
      toast(`Policy #${p.id} is cancelled`);
    },
  });
}

/*
 * HUMAN IN THE LOOP: this is where a person decides the claim. The automatic check only
 * said whether each FILE looked relevant; the reviewer sees those verdicts and the files
 * themselves, and makes the call.
 */
function decideClaim(id, approve) {
  const c = DATA.claims.find((x) => x.id === id);
  const owner = DATA.ownerOfPolicy(c.policy_id);
  const docs = DATA.docsByClaim.get(id) || [];
  const noUsableFile = DATA.documents !== null && !docs.some((doc) => doc.ai_status === "PASSED" || doc.ai_status === "NEEDS_HUMAN");
  openFlow({
    title: approve ? `Approve claim #${id}?` : `Reject claim #${id}?`,
    tone: approve ? "success" : "danger",
    submitLabel: approve ? `Approve ${money(c.amount)}` : "Reject the claim",
    cancelLabel: "No, go back",
    steps: [{
      render: () => `
        <p class="confirm-text">${money(c.amount)} for <strong>${esc(owner?.name || "the customer")}</strong>: “${esc(c.reason)}”.</p>
        <h4 class="section-title">Photos and bills</h4>
        <div data-claim-docs="${id}">${claimDocsHtml(DATA, id)}</div>
        ${approve && noUsableFile ? `<div class="callout warn">${icon("alert")}<div>No photo or bill for this claim has passed the automatic check. You can still approve it if you are sure.</div></div>` : ""}
        <div class="callout">${icon("info")}<div>The automatic check only says whether a file looks relevant and readable. <strong>You</strong> decide whether the claim is genuine.</div></div>
        <div class="field" style="margin-top:1.1rem"><label for="f-note">${approve ? "Message for the customer" : "Why is it being rejected?"} <span class="hint">(${approve ? "optional" : "the customer will see this"})</span></label>
          <textarea id="f-note" name="note" placeholder="${approve ? "For example: Approved. The money will be paid within 2 days." : "For example: Wear and tear is not covered by this policy."}"></textarea></div>`,
      save: (v, s) => { s.note = v.note.trim() || null; },
    }],
    finish: async (s) => {
      await api("POST", `/claims/${id}/decision`, { approve, note: s.note });
      toast(`Claim #${id} is ${approve ? "approved" : "rejected"}`);
    },
  });
}

/* A printable certificate built from the policy data. Clearly marked as a demo. */
function openCertificate(policyId) {
  const p = DATA.policyById.get(policyId);
  const c = DATA.customerById.get(p.customer_id);
  const row = (k, v) => `<div><div class="kv-label">${k}</div><div class="v">${v}</div></div>`;
  openFlow({
    title: `Certificate for policy #${p.id}`,
    submitLabel: "Print certificate",
    cancelLabel: "Close",
    steps: [{
      render: () => `<div class="certificate">
        <div class="cert-head"><span class="brand-mark" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 2l8 3v6c0 5.5-3.6 9.3-8 11-4.4-1.7-8-5.5-8-11V5z"/></svg></span>
          <div><div class="cert-title">Certificate of insurance</div><div class="muted small">Mini ACKO · demo document</div></div></div>
        <div class="cert-grid">
          ${row("Policy number", `#${p.id}`)}
          ${row("Status", badge(p.effective_status))}
          ${row("Insured person", esc(c?.name))}
          ${row("Email", esc(c?.email))}
          ${row("Insurance", esc(typeMeta(p.policy_type).label))}
          ${row("Cover up to", money(p.sum_insured))}
          ${row("Yearly premium", money(p.premium))}
          ${row("Valid", `${fmtDate(p.start_date)} to ${fmtDate(p.end_date)}`)}
        </div>
        <p class="cert-foot">Generated by Mini ACKO, a learning project. This is not a real insurance document and is not issued by ACKO.</p>
      </div>`,
    }],
    finish: () => { window.print(); return KEEP_OPEN; },
  });
}

/* ---------- 8. Wiring ---------------------------------------------------- */

/* One click handler for every [data-action] button on the page (event delegation). */
const ACTIONS = {
  "retry": () => navigate(),
  "goto": (_id, el) => {
    if (el.dataset.filter) { ui.claimFilter = el.dataset.filter; }
    if (modal.open) modal.close();
    if (location.hash === el.dataset.href) navigate(); else location.hash = el.dataset.href;
  },
  "goto-renewals": () => {
    ui.policyFilter = "DUE";
    if (location.hash === "#/policies") navigate(); else location.hash = "#/policies";
  },
  "new-customer": () => openCustomerForm(),
  "edit-customer": (id) => openCustomerForm(DATA.customerById.get(id)),
  "delete-customer": (id) => deleteCustomer(DATA.customerById.get(id)),
  "view-customer": (id) => openCustomerDrawer(id),
  "buy-policy": (_id, el) => openBuyPolicy(Number(el.dataset.customer) || undefined),
  "renew-policy": (id) => renewPolicy(DATA.policyById.get(id)),
  "cancel-policy": (id) => cancelPolicy(DATA.policyById.get(id)),
  "certificate": (id) => openCertificate(id),
  "file-claim": (id, el) => openFileClaim(id, Number(el.dataset.customer) || undefined),
  "approve-claim": (id) => decideClaim(id, true),
  "reject-claim": (id) => decideClaim(id, false),
  "add-docs": (id) => openAddDocuments(id),
  "recheck-doc": (id) => recheckDocument(id),
};

/* Ask the documents service to run the automatic check again (202 Accepted), then poll. */
async function recheckDocument(id) {
  try {
    await docsApi("POST", `/documents/${id}/recheck`);
    toast("Checking the file again. This takes a few seconds.");
    const documents = await loadDocuments();
    if (documents !== null) setDocuments(DATA, documents);
    document.querySelectorAll("[data-claim-docs]").forEach((el) => {
      el.innerHTML = claimDocsHtml(DATA, Number(el.dataset.claimDocs));
    });
    watchPendingDocs();
  } catch (err) {
    toast(err.message, "error");
  }
}

document.addEventListener("click", (e) => {
  const el = e.target.closest("[data-action]");
  if (!el || !ACTIONS[el.dataset.action]) return;
  if (!DATA && el.dataset.action !== "retry") return; // data not loaded yet
  e.preventDefault();
  if (el.dataset.action === "goto" || el.dataset.action === "goto-renewals") $("#drawer").close();
  ACTIONS[el.dataset.action](el.dataset.id ? Number(el.dataset.id) : undefined, el);
});

// Display settings buttons
document.addEventListener("click", (e) => {
  const size = e.target.closest("[data-text-size]");
  const theme = e.target.closest("[data-theme-choice]");
  if (size) localStorage.setItem("acko.textSize", size.dataset.textSize);
  if (theme) localStorage.setItem("acko.theme", theme.dataset.themeChoice);
  if (size || theme) applyPrefs();
});

/* Mobile menu */
function closeMenu() {
  $("#sidebar").classList.remove("open");
  $("#scrim").hidden = true;
  $("#menu-btn").setAttribute("aria-expanded", "false");
}
$("#menu-btn").addEventListener("click", () => {
  $("#sidebar").classList.add("open");
  $("#scrim").hidden = false;
  $("#menu-btn").setAttribute("aria-expanded", "true");
});
$("#scrim").addEventListener("click", closeMenu);
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeMenu(); });

/* Connection check: GET /health of BOTH services every 30 seconds */
async function checkHealth() {
  const el = $("#health");
  try {
    await api("GET", "/health");
    el.className = "health ok";
    el.querySelector(".health-text").textContent = "Connected";
  } catch {
    el.className = "health down";
    el.querySelector(".health-text").textContent = "Can't reach the server";
  }

  const docsEl = $("#health-docs");
  try {
    if (!DOCS_URL) DOCS_URL = (await api("GET", "/config")).documents_service_url;
    const h = await docsApi("GET", "/health");
    docsEl.className = "health ok";
    docsEl.querySelector(".health-text").textContent = h.ai_check === "on" ? "File checks: on" : "Files: on · AI check off";
  } catch {
    docsEl.className = "health down";
    docsEl.querySelector(".health-text").textContent = "File service not running";
  }
}

/* Start-up */
hydrateIcons();
applyPrefs();
window.addEventListener("hashchange", navigate);
navigate();
checkHealth();
setInterval(checkHealth, 30_000);
