// The Usage tab (Subscriptions → Usage, subscription:usage): what subscribers'
// apps sent, counted for a span of days and narrowed by platform, version,
// account or subscription — the figures, each device, the booking runs one by
// one and step by step, an account's events, and the accounts staff can pick.
// The data goes in the way an app sends it: POST /subscriptions/usage.
const BACKEND = require("path").resolve(__dirname, "../../..");
const { User, UserDevice } = require(`${BACKEND}/src/models`);
const { todayInDhaka, addDays } = require(`${BACKEND}/src/utils/dhakaTime`);

const BASE = process.env.API_BASE;
const PASSWORD = "UnitTest123!";

let pass = 0, fail = 0;
const check = (label, ok, detail = "") => {
  ok ? pass++ : fail++;
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${label}${ok ? "" : `  -- ${detail}`}`);
};

async function call(method, path, { token, body } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  let json = null;
  try { json = await res.json(); } catch {}
  return { status: res.status, body: json };
}

const say = (r) => `${r.status} ${JSON.stringify(r.body).slice(0, 400)}`;
const login = async (email) => (await call("POST", "/auth/login", { body: { email, password: PASSWORD } })).body?.accessToken;
const qs = (params) => new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null)).toString();

const USER = "unittest-user@example.com";
const D1 = "458c70e0bd45dc3676dc6d83c5ccec4e";

let n = 0;
const uuid = () => `7b3e9f1c-2a4d-4e8b-9c6f-${(++n).toString(16).padStart(12, "0")}`;
const journey = { from: "Dhaka", to: "Sylhet", date: "2026-12-20", train: "773", cls: "S_CHAIR", seats: 2 };
const event = (type, data, ago = 120_000) => ({
  id: uuid(), type, at: Date.now() - ago, seq: n, v: "1.8.5", build: null, line: "main", session: "k2x9q7a1", win: 1, acct: "…123", data,
});

(async () => {
  const st = await login("unittest-super1@example.com");
  const admin = await login("unittest-admin@example.com");
  const ut = await login(USER);
  const user = await User.findOne({ where: { email: USER } });
  const today = todayInDhaka();

  const made = (await call("POST", "/subscriptions", { token: st, body: { name: "Usage Tab Gold" } })).body.subscription;
  const asked = (await call("POST", `/subscriptions/${made.id}/requests`, { token: ut, body: { devices: { windows: 1 } } })).body.subscription;
  await call("POST", `/subscriptions/members/${asked.id}/approve`, { token: st, body: { days: 30 } });
  const token = (await call("POST", "/subscriptions/check", { body: { email: USER, password: PASSWORD, deviceId: D1, platform: "windows", version: "1.8.5" } })).body.token;
  await call("PUT", "/subscriptions/usage/recording", { token: st, body: { mode: "everyone" } });
  const device = await UserDevice.findOne({ where: { userId: user.id, deviceId: D1 } });
  await call("PATCH", `/subscriptions/devices/${device.id}`, { token: st, body: { note: "Office laptop" } });

  const sent = await call("POST", "/subscriptions/usage", {
    token,
    body: {
      schema: 1, batch: uuid(), sentAt: Date.now() - 90_000, tz: 360, deviceId: D1, platform: "windows",
      installId: "c2a91f0e-3b7d-4e58-a1c6-5d9e2f7b8a14", dropped: 2, client: { os: "Windows 11", model: "", engine: "Electron 39" },
      events: [
        event("app.open", { firstRun: false }, 600_000),
        event("app.signin", { method: "token", ok: true, ms: 840 }, 590_000),
        event("run.start", { run: "run-one-01", journey, method: "form", armed: true, bookAt: "08:00:00" }, 500_000),
        event("run.end", { run: "run-one-01", outcome: "otp", reason: "otp-page", phase: "hold", journey, held: 2, need: 2, timings: { total: 90000, book: 1830, afterOpen: 312 } }, 400_000),
        event("purchase.done", { run: "run-one-01", journey, seats: ["GHA-3", "GHA-4"], fare: 810 }, 300_000),
        event("run.start", { run: "run-two-02", journey: { ...journey, train: "701" }, method: "url", armed: false }, 290_000),
        event("run.end", { run: "run-two-02", outcome: "failed", reason: "throttled", phase: "search", journey: { ...journey, train: "701" }, timings: { total: 30000, afterOpen: -150 } }, 280_000),
        event("error", { source: "railway-api", op: "search", status: 429, code: "throttle", message: "Too many requests", count: 1 }, 285_000),
        event("plan.open", { view: "6d9e2f3a-4b5c-4d6e-9f7a-8b9c0d1e2f3a", journey, source: "own", status: "ok", http: 200, ms: 640 }, 270_000),
        event("seatmap.read", { journey, status: "ok", via: "answer", coaches: 4, free: 5 }, 260_000),
        event("scan.end", { scan: "8f1a2b3c-4d5e-4f6a-b7c8-d9e0f1a2b3c4", outcome: "done", searched: 10, total: 10 }, 250_000),
        event("app.lock", { reason: "idle" }, 240_000),
        event("api.tally", { from: Date.now() - 900_000, to: Date.now() - 200_000, api: { railway: { search: 14, seatMap: 2 }, backend: { seatPlan: 1 }, errors: { 429: 1 } } }, 200_000),
      ],
    },
  });
  check("the app's batch is taken", sent.status === 200 && sent.body.accepted === 13, say(sent));
  const refused = await call("POST", "/subscriptions/usage", { token, body: { schema: 1, deviceId: "someone-else-01", platform: "windows" } });
  check("and one upload is turned away", refused.status === 403, say(refused));

  console.log("\n== who may see it ==");
  check("not a subscriber", (await call("GET", "/subscriptions/usage/overview", { token: ut })).status === 403);
  check("the admin role holds it", (await call("GET", "/subscriptions/usage/overview", { token: admin })).status === 200);
  check("a day that is not one is refused", (await call("GET", "/subscriptions/usage/overview?from=17/12/2026", { token: st })).status === 400);

  console.log("\n== the figures ==");
  const o = (await call("GET", "/subscriptions/usage/overview", { token: st })).body;
  check("says whom the apps record now", o.recording === "everyone", o.recording);
  check("the last 30 days by default", o.range.to === today && o.range.from === addDays(today, -29) && o.days.points.length === 30, JSON.stringify(o.range));
  check("accounts, devices, opens, scans, errors",
    o.totals.accounts === 1 && o.totals.devices === 1 && o.totals.opens === 1 && o.totals.scans === 1 && o.totals.errors === 1 && o.totals.events === 13,
    JSON.stringify(o.totals));
  check("railway calls from the tallies", o.totals.searches === 14 && o.totals.seatMaps === 2 && o.totals.throttled === 1 && o.totals.seatPlanCalls === 1);
  check("runs, how they ended, and how many reached the OTP step",
    o.runs.ended === 2 && o.runs.reachedOtp === 1 && o.runs.outcomes.length === 2 && o.runs.outcomes.every((r) => r.runs === 1), JSON.stringify(o.runs));
  check("tickets bought and what they cost", o.runs.purchases === 1 && o.runs.fares === 810);
  check("the middle booking time and how soon after opening", o.runs.medianBookMs === 1830 && o.runs.medianAfterOpenMs === 81, JSON.stringify(o.runs));
  // The runs happened five to eight minutes ago, so just after midnight in
  // Dhaka they sit on yesterday's bar, or across two bars; add the days up.
  const busy = o.days.points.filter((p) => p.runs > 0);
  check("each day's runs, for the chart", busy.reduce((s, p) => s + p.runs, 0) === 2 &&
    o.days.points.reduce((s, p) => s + p.otp, 0) === 1 && busy.every((p) => p.devices === 1), JSON.stringify(busy));
  check("app versions in use", o.versions.length === 1 && o.versions[0].version === "1.8.5" && o.versions[0].devices === 1);
  check("errors by source and code", o.errors[0]?.detail === "railway-api:throttle" && o.errors[0].events === 1);
  check("seat plans opened, and from where", o.planOpens[0]?.detail === "own:ok");
  check("seat maps read", o.seatmapReads[0]?.detail === "answer:ok");
  check("scans and locks", o.scans[0]?.detail === "done" && o.locks[0]?.detail === "idle");
  const mine = (await call("GET", `/subscriptions/usage/overview?userId=${user.id}`, { token: st })).body;
  check("the app's sign-in through the check is counted too", mine.logins.passed >= 1 && mine.days.points.some((p) => p.logins >= 1), JSON.stringify(mine.logins).slice(0, 200));
  check("uploads, turned away and lost events", o.uploads.total === 2 && o.uploads.refused === 1 && o.uploads.dropped === 2, JSON.stringify(o.uploads));
  const last = o.uploads.recentRefusals[0];
  check("the latest refusal, with who and the reason", last?.code === "device-mismatch" && last.reason === "device_mismatch" && last.user?.email === USER, JSON.stringify(last));
  check("how much room it takes", o.storage.tables.map((t) => t.name).sort().join() === "usage_accounts,usage_days,usage_events,usage_login_days,usage_logins,usage_runs,usage_uploads" &&
    o.storage.databaseBytes > 0, JSON.stringify(o.storage).slice(0, 300));

  console.log("\n== narrowing ==");
  const totalsOf = async (params) => (await call("GET", `/subscriptions/usage/overview?${qs(params)}`, { token: st })).body;
  check("another platform: nothing", (await totalsOf({ platform: "android" })).totals.events === 0);
  check("another version: nothing", (await totalsOf({ version: "9.9.9" })).totals.events === 0);
  check("the subscription: all of it", (await totalsOf({ subscriptionId: made.id })).totals.events === 13);
  check("the account: all of it", (await totalsOf({ userId: user.id })).runs.ended === 2);
  check("another account: nothing", (await totalsOf({ userId: 1 })).runs.ended === 0);
  check("days before any of it: nothing", (await totalsOf({ from: "2026-01-01", to: "2026-01-31" })).totals.events === 0);
  const swapped = (await totalsOf({ from: today, to: addDays(today, -5) })).range;
  check("a span the wrong way round is cut to its end", swapped.from === swapped.to, JSON.stringify(swapped));
  check("at most 400 days", (await totalsOf({ from: "2020-01-01", to: today })).days.points.length === 400);

  console.log("\n== each device ==");
  const devices = (await call("GET", "/subscriptions/usage/devices", { token: st })).body.devices;
  const d = devices[0];
  check("one row for the device, with its account and the note staff keep",
    devices.length === 1 && d.user.email === USER && d.deviceId === D1 && d.note === "Office laptop" && !d.isBlocked, JSON.stringify(d));
  check("its runs, errors and opens", d.runs === 2 && d.otp === 1 && d.errors === 1 && d.opens === 1 && d.events === 13);
  check("its last upload: version, clock gap, what the app runs on",
    d.appVersion === "1.8.5" && d.skewMs >= 89_000 && d.client?.engine === "Electron 39" && d.lastUploadAt && d.lastDay === today, JSON.stringify(d));
  check("lost events and uploads turned away", d.dropped === 2 && d.refused === 1 && d.uploads === 2);
  check("a subscriber cannot see it", (await call("GET", "/subscriptions/usage/devices", { token: ut })).status === 403);

  console.log("\n== booking runs ==");
  const runs = (await call("GET", "/subscriptions/usage/runs", { token: st })).body;
  check("newest first", runs.runs.length === 2 && runs.runs[0].runId === "run-two-02" && runs.pagination.total === 2, say({ status: 200, body: runs }));
  const one = runs.runs.find((r) => r.runId === "run-one-01");
  check("each with its journey, ending, timings and purchase",
    one.journey.train === "773" && one.outcome === "otp" && one.bookMs === 1830 && one.fare === 810 && one.purchasedAt && one.user.email === USER, JSON.stringify(one));
  check("narrowed to one ending", (await call("GET", "/subscriptions/usage/runs?outcome=failed", { token: st })).body.runs.map((r) => r.runId).join() === "run-two-02");
  const paged = (await call("GET", "/subscriptions/usage/runs?limit=1&page=2", { token: st })).body;
  check("a page at a time", paged.runs.length === 1 && paged.runs[0].runId === "run-one-01" && paged.pagination.pages === 2);
  const detail = (await call("GET", `/subscriptions/usage/runs/${one.id}`, { token: st })).body;
  check("one run, step by step", detail.events.map((e) => e.type).join() === "run.start,run.end,purchase.done" && detail.run.detail?.start?.bookAt === "08:00:00",
    JSON.stringify(detail.events?.map((e) => e.type)));
  check("a run that is not there", (await call("GET", "/subscriptions/usage/runs/99999999", { token: st })).status === 404);

  console.log("\n== an account's events ==");
  check("the account must be named", (await call("GET", "/subscriptions/usage/events", { token: st })).status === 400);
  const ev = (await call("GET", `/subscriptions/usage/events?userId=${user.id}&limit=5`, { token: st })).body;
  check("newest first, a page at a time", ev.pagination.total === 13 && ev.events.length === 5 && ev.events[0].type === "api.tally" && ev.user.email === USER, say({ status: 200, body: ev }));
  check("with how many of each kind", ev.types.find((t) => t.type === "run.end")?.events === 2);
  const ends = (await call("GET", `/subscriptions/usage/events?userId=${user.id}&type=run.end&deviceId=${D1}&platform=windows`, { token: st })).body;
  check("narrowed to one kind on one device", ends.events.length === 2 && ends.events.every((e) => e.type === "run.end" && e.runId && e.journey.from === "Dhaka"));

  console.log("\n== accounts staff can pick ==");
  check("not for a subscriber", (await call("GET", "/subscriptions/usage/recording/candidates?search=Unit", { token: ut })).status === 403);
  check("but for whoever reads the tab, to narrow it to one account",
    (await call("GET", "/subscriptions/usage/recording/candidates?search=unittest-user", { token: admin })).body?.accounts?.some((a) => a.email === USER));
  const found = (await call("GET", "/subscriptions/usage/recording/candidates?search=unittest-user", { token: st })).body.accounts;
  check("anyone who has held a subscription, by name or email", found.length === 1 && found[0].email === USER && found[0].picked === false, JSON.stringify(found));
  await call("POST", "/subscriptions/usage/recording/accounts", { token: st, body: { userId: user.id } });
  check("and whether they are picked", (await call("GET", "/subscriptions/usage/recording/candidates?search=Unit%20Test%20User", { token: st })).body.accounts[0]?.picked === true);
  check("nobody else matches", (await call("GET", "/subscriptions/usage/recording/candidates?search=nobody-like-this", { token: st })).body.accounts.length === 0);

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
