import api from "@/lib/api";
import { REFUSAL_WORDS } from "@/lib/subscriptions";

/**
 * App usage: what subscribers' apps send about what they do, and whose apps
 * send it. The Usage tab of Subscriptions reads it (`subscription:usage`); the
 * choice of whom to record belongs to whoever manages subscriptions.
 *
 * A scope is `{ from, to }` — Dhaka days, YYYY-MM-DD — narrowed by any of
 * `platform`, `subscriptionId`, `version`, `userId`, `deviceId`.
 */

/** Leave out what is not set, so the address carries only the narrowing asked for. */
const paramsOf = (values) =>
  Object.fromEntries(Object.entries(values).filter(([, v]) => v !== null && v !== undefined && v !== ""));

/* ---------------- Whom to record ---------------- */

/** `{ mode, graceDays, accounts: [{ id, name, email, addedAt, addedBy }] }` */
export async function fetchUsageRecording() {
  const { data } = await api.get("/subscriptions/usage/recording");
  return data;
}

/** "off", "chosen" or "everyone". Answers as `fetchUsageRecording`. */
export async function setUsageRecording(mode) {
  const { data } = await api.put("/subscriptions/usage/recording", { mode });
  return data;
}

export async function pickUsageAccount(userId) {
  const { data } = await api.post("/subscriptions/usage/recording/accounts", { userId });
  return data;
}

export async function unpickUsageAccount(userId) {
  const { data } = await api.delete(`/subscriptions/usage/recording/accounts/${userId}`);
  return data;
}

/** Accounts that have held a subscription, by name or email: `[{ id, name, email, picked }]`. */
export async function findUsageCandidates(search) {
  const { data } = await api.get("/subscriptions/usage/recording/candidates", { params: paramsOf({ search }) });
  return data.accounts;
}

/* ---------------- The Usage tab ---------------- */

export async function fetchUsageOverview(scope) {
  const { data } = await api.get("/subscriptions/usage/overview", { params: paramsOf(scope) });
  return data;
}

export async function fetchUsageDevices(scope) {
  const { data } = await api.get("/subscriptions/usage/devices", { params: paramsOf(scope) });
  return data.devices;
}

export async function fetchUsageRuns(scope, { page = 1, limit = 25, outcome } = {}) {
  const { data } = await api.get("/subscriptions/usage/runs", { params: paramsOf({ ...scope, page, limit, outcome }) });
  return data;
}

/** One booking run with its events, step by step: `{ run, events, keepDays }`. */
export async function fetchUsageRun(id) {
  const { data } = await api.get(`/subscriptions/usage/runs/${id}`);
  return data;
}

/** One account's events (one device's, with `deviceId`), newest first. */
export async function fetchUsageEvents(scope, { page = 1, limit = 50, type } = {}) {
  const { data } = await api.get("/subscriptions/usage/events", { params: paramsOf({ ...scope, page, limit, type }) });
  return data;
}

/* ---------------- Words ----------------
 *
 * The app team's contract names everything in short codes; these are what the
 * screen says instead. A code the app sends later that is not here yet is
 * shown as it came.
 */

export const RECORDING_MODES = [
  { value: "off", label: "Nobody" },
  { value: "chosen", label: "Picked accounts" },
  { value: "everyone", label: "Every subscriber" },
];

/** How a booking run ended — a status, so a severity and an icon with each. */
export const OUTCOMES = {
  otp: { label: "Reached OTP", severity: "success", icon: "pi pi-check-circle" },
  held: { label: "Held, short of OTP", severity: "warning", icon: "pi pi-pause-circle" },
  failed: { label: "Failed", severity: "danger", icon: "pi pi-times-circle" },
  stopped: { label: "Stopped", severity: "secondary", icon: "pi pi-stop-circle" },
  abandoned: { label: "App closed mid-run", severity: "secondary", icon: "pi pi-power-off" },
};
export const outcomeOf = (outcome) => OUTCOMES[outcome] || { label: outcome || "Not ended", severity: "info", icon: "pi pi-circle" };

export const REASONS = {
  "otp-page": "Reached the OTP page",
  partial: "Held fewer seats than wanted",
  "held-check": "Held, waiting for Continue",
  "continue-missing": "No Continue button",
  "no-otp-page": "The OTP page never came",
  "max-attempts": "Ran out of attempts",
  "train-missing": "The train was not listed",
  "class-missing": "The class was not listed",
  throttled: "The railway slowed it down",
  "session-ended": "The railway session ended",
  "logged-out": "Logged out of the railway",
  "seat-map-missing": "No seat map",
  "continue-failed": "Continue did not go through",
  error: "An error",
  user: "Stop pressed",
  "app-locked": "The app locked",
  "app-closed": "The app closed",
};

export const PHASES = {
  armed: "Waiting for the opening time",
  search: "Searching",
  results: "Results",
  retry: "Trying again",
  hold: "Holding seats",
  book: "BOOK NOW",
  seats: "Picking seats",
  continue: "Continue",
  idle: "Idle",
};

const ERROR_SOURCES = {
  "railway-api": "Railway API",
  "railway-page": "Railway page",
  backend: "Our server",
  app: "The app",
  network: "Network",
};
const ERROR_CODES = {
  throttle: "slowed down (429)",
  session: "logged out",
  timeout: "timed out",
  network: "no connection",
  http: "an HTTP error",
  parse: "answer not understood",
  missing: "something missing on the page",
  refused: "refused",
  script: "the app’s own error",
  unknown: "unknown",
};
const PLAN_SOURCES = { own: "Our seat plan", cache: "A saved copy", railway: "The railway’s plan" };
const PLAN_STATUSES = { ok: "shown", none: "none for the train", refused: "refused", error: "failed" };
const MAP_VIA = { answer: "from the search answer", page: "from the page", cache: "from a saved copy", "-": "" };
const MAP_STATUSES = { ok: "Read", none: "No seats", error: "Failed" };
const SCAN_OUTCOMES = { done: "Finished", stopped: "Stopped", error: "Failed", throttled: "Slowed down by the railway", abandoned: "App closed mid-scan" };
const LOCK_REASONS = {
  "time-limit": "Time limit reached",
  idle: "Left idle",
  "signed-out": "Signed out",
  refused: "Turned away by the check",
  "token-expired": "Sign-in ran out",
};
/**
 * How a sign-in from the tool went — every call to the check, counted by the
 * server whatever the recording setting. Only "ok" passed.
 */
export const LOGIN_OUTCOMES = {
  ok: { label: "Let in", severity: "success", icon: "pi pi-check-circle" },
  not_let_in: { label: "Signed in, not let in", severity: "warning", icon: "pi pi-ban" },
  wrong_password: { label: "Wrong password", severity: "danger", icon: "pi pi-key" },
  no_account: { label: "No account with that email", severity: "danger", icon: "pi pi-user-minus" },
  paused: { label: "Paused after wrong passwords", severity: "danger", icon: "pi pi-hourglass" },
  restricted: { label: "Account restricted", severity: "danger", icon: "pi pi-lock" },
  unverified: { label: "Email not verified", severity: "warning", icon: "pi pi-envelope" },
  token_invalid: { label: "Saved sign-in no longer works", severity: "warning", icon: "pi pi-history" },
  bad_version: { label: "Sent a version that is not one", severity: "danger", icon: "pi pi-exclamation-triangle" },
};
export const loginOutcomeOf = (outcome) => LOGIN_OUTCOMES[outcome] || { label: outcome || "—", severity: "info", icon: "pi pi-circle" };

/** Why a signed-in account was not let in on the device — as on the account's devices. */
const NOT_LET_IN = { ...REFUSAL_WORDS, no_subscription: "No subscription running" };
export const loginWhy = (outcome, detail) => (outcome === "not_let_in" && detail ? NOT_LET_IN[detail] || detail : null);

/** How the app signed in: with the password, or the sign-in it saved. */
export const VIA_WORDS = { password: "password", token: "saved sign-in" };
export const viaWords = (via) => VIA_WORDS[via] || via || "—";

const pair = (detail) => String(detail || "").split(/[:|]/);

/** What each breakdown's `detail` means, in words. */
export const DETAIL_WORDS = {
  errors: (d) => {
    const [source, code] = pair(d);
    return `${ERROR_SOURCES[source] || source}: ${ERROR_CODES[code] || code || "—"}`;
  },
  planOpens: (d) => {
    const [source, status] = pair(d);
    return `${PLAN_SOURCES[source] || source} — ${PLAN_STATUSES[status] || status}`;
  },
  seatmapReads: (d) => {
    const [via, status] = String(d || "").split(/[|:]/);
    const how = MAP_VIA[via] ?? via;
    return `${MAP_STATUSES[status] || status}${how ? ` ${how}` : ""}`;
  },
  scans: (d) => SCAN_OUTCOMES[d] || d,
  locks: (d) => LOCK_REASONS[d] || d,
};

/** An upload's answer: stored, or why not. */
const UPLOAD_ANSWERS = {
  "token-invalid": "Sign-in token not valid",
  "usage-disabled": "Account not recorded",
  "device-mismatch": "Sent from another device than the token’s",
  "bad-envelope": "Not understood",
  "schema-unsupported": "A schema we do not know",
  "too-large": "Too large",
  "rate-limited": "Too many uploads",
};
export const uploadAnswer = (status, code) => (status === 200 ? "Stored" : UPLOAD_ANSWERS[code] || code || `Answered ${status}`);

/** Why an account was not recorded — kept for staff; the app is told only that it is not. Other reasons restate the answer. */
const NOT_RECORDED = {
  recording_off: "No app recorded then",
  not_chosen: "Not among the picked accounts",
  no_subscription: "No subscription then",
};
export const refusalReason = (reason) => NOT_RECORDED[reason] || null;

/** What an event is, in a few words. */
const EVENT_TYPES = {
  "app.open": "App opened",
  "app.signin": "Signed in to the app",
  "app.lock": "App locked",
  "app.close": "App closed",
  "ui.tab": "Tab shown",
  "window.open": "Booking window opened",
  "window.close": "Booking window closed",
  "rail.login": "Railway login",
  "rail.logout": "Railway logout",
  "rail.fill": "Login filled in",
  "run.start": "Booking run started",
  "run.end": "Booking run ended",
  "purchase.done": "Ticket bought",
  "plan.open": "Seat plan opened",
  "plan.close": "Seat plan closed",
  "search.open": "Search opened",
  "scan.start": "Scan started",
  "scan.rows": "Scan rows",
  "scan.end": "Scan ended",
  "grid.open": "Grid shown",
  "grid.image": "Grid saved as an image",
  "seatmap.read": "Seat map read",
  "seatmap.use": "Seat map used in a run",
  "suggest.stage": "Suggestion stage",
  "suggest.list": "Suggestions listed",
  "suggest.pick": "Suggestion picked",
  error: "Error",
  "api.tally": "Calls counted",
};
export const eventWords = (type) => EVENT_TYPES[type] || type;

/* ---------------- Numbers ---------------- */

export const count = (x) => Number(x || 0).toLocaleString("en-GB");

/** "1 error", "3 errors" — `many` when it is not the singular plus s. */
export const counted = (x, one, many = `${one}s`) => `${count(x)} ${Number(x) === 1 ? one : many}`;

/** 312 ms, 1.8 s, 2 min 01 s — and, with `early`, "150 ms before" for a BOOK NOW clicked before the opening. */
export function duration(ms, { early = false } = {}) {
  if (ms === null || ms === undefined) return "—";
  const value = Math.abs(Number(ms));
  const said =
    value < 1000
      ? `${Math.round(value)} ms`
      : value < 60_000
        ? `${(value / 1000).toFixed(value < 10_000 ? 1 : 0)} s`
        : `${Math.floor(value / 60_000)} min ${String(Math.round((value % 60_000) / 1000)).padStart(2, "0")} s`;
  return early && ms < 0 ? `${said} before` : said;
}

export function bytes(n) {
  const value = Number(n || 0);
  if (value < 1024) return `${value} B`;
  if (value < 1024 ** 2) return `${(value / 1024).toFixed(0)} KB`;
  if (value < 1024 ** 3) return `${(value / 1024 ** 2).toFixed(value < 10 * 1024 ** 2 ? 1 : 0)} MB`;
  return `${(value / 1024 ** 3).toFixed(2)} GB`;
}

/** Taka, as the railway shows fares. */
export const taka = (x) => `Tk ${Number(x || 0).toLocaleString("en-GB", { maximumFractionDigits: 2 })}`;

/** How far a device's clock was off at its last upload, when that is worth saying (over a minute). */
export function clockGap(skewMs) {
  if (skewMs === null || skewMs === undefined || Math.abs(skewMs) < 60_000) return null;
  // received − sent: positive when the device's clock is behind.
  return `clock ${duration(skewMs)} ${skewMs > 0 ? "behind" : "ahead"}`;
}

/** "Dhaka → Sylhet, 20 Dec · 773 S_CHAIR" */
export function journeyText(journey) {
  if (!journey) return "—";
  const { from, to, date, train, cls } = journey;
  const route = from || to ? `${from || "?"} → ${to || "?"}` : null;
  const day = date ? new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }) : null;
  const which = [train, cls].filter(Boolean).join(" ");
  return [[route, day].filter(Boolean).join(", "), which].filter(Boolean).join(" · ") || "—";
}
