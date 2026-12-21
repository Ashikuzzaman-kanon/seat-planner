// App usage: a subscriber's app sends what it did, in batches, signed in with
// the token from its check (POST /subscriptions/usage, the app team's contract,
// schema 1). Whose usage is recorded is the server's choice — nobody, picked
// accounts, every subscriber — told to the app in the check's answer, so the
// subscriber does nothing. Every answer the contract names, each event judged
// on its own, stored once however often it is sent, counted by day, runs put
// together, and the clean-up.
const zlib = require("zlib");
const BACKEND = require("path").resolve(__dirname, "../../..");
const { sequelize, User, UserSubscription, UsageEvent, UsageRun, UsageDay, UsageUpload } = require(`${BACKEND}/src/models`);
const settings = require(`${BACKEND}/src/services/settingService`);
const usageService = require(`${BACKEND}/src/services/usageService`);

const BASE = process.env.API_BASE;
const PASSWORD = "UnitTest123!";

let pass = 0, fail = 0;
const check = (label, ok, detail = "") => {
  ok ? pass++ : fail++;
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${label}${ok ? "" : `  -- ${detail}`}`);
};

async function call(method, path, { token, body, raw, headers = {} } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
    ...(raw !== undefined ? { body: raw } : body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  let json = null;
  try { json = await res.json(); } catch {}
  return { status: res.status, body: json, headers: res.headers };
}

const say = (r) => `${r.status} ${JSON.stringify(r.body).slice(0, 300)}`;
const codeOf = (r) => r.body?.error?.code;
const login = async (email) => (await call("POST", "/auth/login", { body: { email, password: PASSWORD } })).body?.accessToken;
const setting = (st, key, value) => call("PUT", `/settings/${key}`, { token: st, body: { value } });

const USER = "unittest-user@example.com";
const D1 = "458c70e0bd45dc3676dc6d83c5ccec4e";
const D2 = "9f1e2d3c4b5a69788766554433221100";

let n = 0;
const uuid = () => `0b8f3c52-6c1e-4f3a-9d2b-${(++n).toString(16).padStart(12, "0")}`;
const journey = { from: "Dhaka", to: "Sylhet", date: "2026-12-20", train: "773", cls: "S_CHAIR", seats: 2 };

const event = (type, data, extra = {}) => ({
  id: uuid(), type, at: Date.now() - 120_000, seq: n, v: "1.8.5", build: null, line: "main", session: "k2x9q7a1", win: 1, acct: "…123", data, ...extra,
});
const batchOf = (events, extra = {}) => ({
  schema: 1, batch: uuid(), sentAt: Date.now() - 90_000, tz: 360, deviceId: D1, platform: "windows", installId: "c2a91f0e-3b7d-4e58-a1c6-5d9e2f7b8a14",
  dropped: 2, client: { os: "Windows 11", model: "", engine: "Electron 39" }, events, ...extra,
});
const send = (token, body, options = {}) => call("POST", "/subscriptions/usage", { token, body, ...options });
const oneEvent = (extra) => batchOf([event("ui.tab", { tab: "run" })], extra);

(async () => {
  await settings.loadSettings();
  const st = await login("unittest-super1@example.com");
  const ut = await login(USER);
  const user = await User.findOne({ where: { email: USER } });

  const made = (await call("POST", "/subscriptions", { token: st, body: { name: "Usage Gold" } })).body.subscription;
  const asked = (await call("POST", `/subscriptions/${made.id}/requests`, { token: ut, body: { devices: { windows: 2 } } })).body.subscription;
  await call("POST", `/subscriptions/members/${asked.id}/approve`, { token: st, body: { days: 30 } });
  const signIn = async (deviceId) =>
    call("POST", "/subscriptions/check", { body: { email: USER, password: PASSWORD, deviceId, platform: "windows", version: "1.8.5" } });

  console.log("== nothing is recorded until staff say so ==");
  const first = await signIn(D1);
  const T1 = first.body?.token;
  check("the check's answer carries the usage block", JSON.stringify(first.body?.usage) ===
    JSON.stringify({ enabled: false, flushSeconds: 60, maxBatch: 200, maxBytes: 262144, gzip: false, scanRows: false }), say(first));
  check("and is otherwise as before", Boolean(T1) && first.body.subscriptions.some((s) => s.code === made.code && s.valid));
  const off = await send(T1, oneEvent());
  check("an upload is turned away: usage-disabled", off.status === 403 && codeOf(off) === "usage-disabled", say(off));
  check("the reason is kept for staff, not told", !/off|nobody|chosen/i.test(off.body.error.message) &&
    (await UsageUpload.findOne({ where: { userId: user.id }, order: [["id", "DESC"]] }))?.reason === "recording_off");

  check("a subscriber cannot turn it on", (await call("PUT", "/subscriptions/usage/recording", { token: ut, body: { mode: "everyone" } })).status === 403);
  check("a mode that is not one is refused", (await call("PUT", "/subscriptions/usage/recording", { token: st, body: { mode: "sometimes" } })).status === 400);
  const on = await call("PUT", "/subscriptions/usage/recording", { token: st, body: { mode: "everyone" } });
  check("staff turn it on for every subscriber", on.status === 200 && on.body.mode === "everyone", say(on));
  const told = await call("POST", "/subscriptions/check", { token: T1, body: { version: "1.8.5" } });
  check("the app hears it at its next check — nothing for the subscriber to do", told.body?.usage?.enabled === true, say(told));
  check("the setting shows in Settings, as a choice", (await call("GET", "/settings", { token: st })).body.settings.find((s) => s.key === "usage.recording")?.options?.length === 3);

  console.log("\n== the token decides who and which device ==");
  const none = await send(null, oneEvent());
  check("no token: token-invalid", none.status === 401 && codeOf(none) === "token-invalid", say(none));
  const junk = await send("spa_not-a-real-token", oneEvent());
  check("a token that is not one: token-invalid", junk.status === 401 && codeOf(junk) === "token-invalid", say(junk));
  const other = await send(T1, oneEvent({ deviceId: D2 }));
  check("a body naming another device: device-mismatch", other.status === 403 && codeOf(other) === "device-mismatch", say(other));
  const otherPlatform = await send(T1, oneEvent({ platform: "android" }));
  check("or another platform", otherPlatform.status === 403 && codeOf(otherPlatform) === "device-mismatch", say(otherPlatform));

  console.log("\n== the envelope ==");
  const notJson = await send(T1, undefined, { raw: "{ this is not json" });
  check("a body that is not JSON: bad-envelope", notJson.status === 400 && codeOf(notJson) === "bad-envelope", say(notJson));
  const list = await send(T1, [oneEvent()]);
  check("a list, not a batch: bad-envelope", list.status === 400 && codeOf(list) === "bad-envelope", say(list));
  const schema2 = await send(T1, oneEvent({ schema: 2 }));
  check("another schema: schema-unsupported", schema2.status === 400 && codeOf(schema2) === "schema-unsupported", say(schema2));
  const noBatch = oneEvent();
  delete noBatch.batch;
  const missing = await send(T1, noBatch);
  check("a field missing: bad-envelope, saying which", missing.status === 400 && codeOf(missing) === "bad-envelope" && /batch/.test(missing.body.error.message), say(missing));
  const empty = await send(T1, batchOf([]));
  check("no events: bad-envelope", empty.status === 400 && codeOf(empty) === "bad-envelope", say(empty));

  console.log("\n== a batch: each event judged on its own ==");
  const open = event("app.open", { firstRun: false, prevVersion: "1.8.4" });
  const start = event("run.start", { run: "m4k2x9ab3c", journey, method: "form", armed: true, bookAt: "08:00:00" });
  const end = event("run.end", {
    run: "m4k2x9ab3c", outcome: "otp", reason: "otp-page", phase: "hold", journey, held: 2, need: 2, seats: ["GHA-3", "GHA-4"],
    timings: { total: 121840, book: 1830, afterOpen: 312, toOtp: 2400 }, attempts: 1, message: "OTP page reached.",
  });
  const tally = event("api.tally", { from: Date.now() - 900_000, to: Date.now() - 120_000, api: { railway: { search: 12, seatMap: 1 }, errors: { 429: 1 } } });
  const error = event("error", { source: "railway-api", op: "search", status: 429, code: "throttle", message: "Too many requests", count: 1 });
  const unknown = event("plan.share", { to: "friend", journey });
  const invalid = event("run.end", { run: "x1y2z3w4" });
  const old = event("app.open", { firstRun: false }, { at: Date.now() - 40 * 86_400_000 });
  const large = event("ui.tab", { tab: "run", padding: "x".repeat(70_000) });
  const twice = { ...open };
  const body = batchOf([open, start, end, tally, error, unknown, invalid, old, large, twice]);
  const got = await send(T1, body);
  check("the good ones are taken", got.status === 200 && got.body.accepted === 6, say(got));
  check("an event twice in one batch is a duplicate", got.body.duplicates === 1);
  check("the bad ones are listed by id, with the contract's reasons",
    JSON.stringify(got.body.rejected) === JSON.stringify([
      { id: invalid.id, reason: "invalid" }, { id: old.id, reason: "too-old" }, { id: large.id, reason: "too-large" },
    ]), JSON.stringify(got.body.rejected));
  check("every event is accounted for", got.body.accepted + got.body.duplicates + got.body.rejected.length === body.events.length);
  check("the answer carries the usage block too", got.body.usage?.enabled === true && got.body.usage.maxBatch === 200);
  check("and is not cached", got.headers.get("cache-control") === "no-store");

  const stored = await UsageEvent.findAll({ where: { userId: user.id }, order: [["id", "ASC"]] });
  check("stored, each once", stored.length === 6, `${stored.length}`);
  const storedEnd = stored.find((e) => e.eventId === end.id);
  check("with the device and install", storedEnd?.deviceId === D1 && storedEnd.platform === "windows" && storedEnd.installId === body.installId);
  check("the run, outcome and journey lifted out",
    storedEnd?.runId === "m4k2x9ab3c" && storedEnd.outcome === "otp" && storedEnd.fromStation === "Dhaka" && storedEnd.train === "773" &&
      storedEnd.classCode === "S_CHAIR" && storedEnd.journeyDate === "2026-12-20" && storedEnd.acct === "…123");
  const gap = storedEnd ? new Date(storedEnd.at) - new Date(storedEnd.atDevice) : 0;
  check("its time put right by the device's clock (sent 90 s ago by it)", gap >= 89_000 && gap < 100_000, `${gap}`);
  check("a type this server does not know yet, kept as it came", stored.find((e) => e.type === "plan.share")?.data?.to === "friend");

  const run = await UsageRun.findOne({ where: { userId: user.id, runId: "m4k2x9ab3c" } });
  check("the run is put together from its start and its end",
    run && run.startedAt && run.endedAt && run.outcome === "otp" && run.method === "form" && run.armed === true && run.bookMs === 1830 &&
      run.afterOpenMs === 312 && run.seatsWanted === 2 && run.detail?.end?.message === "OTP page reached." && run.detail?.start?.bookAt === "08:00:00",
    JSON.stringify(run?.toJSON()).slice(0, 400));
  const days = await UsageDay.findAll({ where: { userId: user.id } });
  const line = (type, detail = "") => days.find((d) => d.type === type && d.detail === detail);
  check("each day's counts are added to", line("run.end", "otp")?.events === 1 && line("app.open")?.events === 1 && line("plan.share")?.events === 1,
    JSON.stringify(days.map((d) => [d.type, d.detail, d.events])));
  check("errors by source and code", line("error", "railway-api:throttle")?.events === 1);
  check("calls from api.tally", line("api.tally")?.railwaySearch === 12 && line("api.tally").railwaySeatMap === 1 && line("api.tally").callsThrottled === 1);
  const row = await UsageUpload.findOne({ where: { userId: user.id, batchId: body.batch } });
  check("the upload is on record",
    row?.status === 200 && row.accepted === 6 && row.duplicates === 1 && row.rejected === 3 && row.dropped === 2 && row.events === 10 &&
      row.tz === 360 && row.skewMs >= 89_000 && row.appVersion === "1.8.5" && row.client?.engine === "Electron 39" && row.bytes > 70_000,
    JSON.stringify(row?.toJSON()));

  const again = await send(T1, body);
  check("the same batch again: all duplicates, nothing stored twice",
    again.status === 200 && again.body.accepted === 0 && again.body.duplicates === 7 && again.body.rejected.length === 3 &&
      (await UsageEvent.count({ where: { userId: user.id } })) === 6, say(again));
  check("and nothing counted twice", (await UsageDay.findOne({ where: { userId: user.id, type: "run.end", detail: "otp" } })).events === 1);

  const bought = await send(T1, batchOf([event("purchase.done", { run: "m4k2x9ab3c", journey, seats: ["GHA-3", "GHA-4"], fare: 810, payMs: 40000 })]));
  await run.reload();
  check("a purchase fills in its run", bought.body?.accepted === 1 && run.purchasedAt && Number(run.fare) === 810 && run.outcome === "otp", say(bought));

  console.log("\n== size ==");
  const zipped = zlib.gzipSync(JSON.stringify(batchOf([event("ui.tab", { tab: "search" }), event("ui.tab", { tab: "run" })])));
  const gz = await send(T1, undefined, { raw: zipped, headers: { "Content-Encoding": "gzip" } });
  check("a zipped upload is read", gz.status === 200 && gz.body.accepted === 2, say(gz));
  await setting(st, "usage.max_bytes", 16384);
  const filler = (i) => event("ui.tab", { tab: "run", note: `${i}`.padEnd(900, "-") });
  const big = batchOf(Array.from({ length: 20 }, (_, i) => filler(i)));
  const tooBig = await send(T1, big);
  check("over the largest upload: 413", tooBig.status === 413 && codeOf(tooBig) === "too-large", say(tooBig));
  const zippedBig = await send(T1, undefined, { raw: zlib.gzipSync(JSON.stringify(big)), headers: { "Content-Encoding": "gzip" } });
  check("counted unzipped, so zipping does not get round it", zippedBig.status === 413, say(zippedBig));
  const halves = await send(T1, batchOf(big.events.slice(0, 10)));
  check("half of it goes through, as the app sends it again", halves.status === 200 && halves.body.accepted === 10, say(halves));
  await setting(st, "usage.max_bytes", 262144);

  console.log("\n== pace ==");
  const T2 = (await signIn(D2)).body?.token;
  await setting(st, "usage.uploads_per_minute", 1);
  const quick = [];
  for (let i = 0; i < 3; i++) quick.push(await send(T2, oneEvent({ deviceId: D2 })));
  const slowed = quick.find((r) => r.status === 429);
  check("too many from one device: 429 with Retry-After", slowed && codeOf(slowed) === "rate-limited" && Number(slowed.headers.get("retry-after")) > 0,
    quick.map((r) => r.status).join(","));
  check("and the upload is on record as slowed", (await UsageUpload.count({ where: { userId: user.id, deviceId: D2, status: 429 } })) >= 1);
  await setting(st, "usage.uploads_per_minute", 60);

  console.log("\n== only the accounts picked ==");
  await call("PUT", "/subscriptions/usage/recording", { token: st, body: { mode: "chosen" } });
  const notPicked = await send(T1, oneEvent());
  check("an account not picked is turned away", notPicked.status === 403 && codeOf(notPicked) === "usage-disabled", say(notPicked));
  check("and its app is told not to record", (await call("POST", "/subscriptions/check", { token: T1, body: { version: "1.8.5" } })).body.usage.enabled === false);
  check("a subscriber cannot pick", (await call("POST", "/subscriptions/usage/recording/accounts", { token: ut, body: { userId: user.id } })).status === 403);
  check("an account that does not exist cannot be picked", (await call("POST", "/subscriptions/usage/recording/accounts", { token: st, body: { userId: 99999999 } })).status === 404);
  const picked = await call("POST", "/subscriptions/usage/recording/accounts", { token: st, body: { userId: user.id } });
  check("staff pick the account", picked.status === 201 && picked.body.accounts.some((a) => a.id === user.id && a.email === USER && a.addedBy?.id), say(picked));
  check("not twice", (await call("POST", "/subscriptions/usage/recording/accounts", { token: st, body: { userId: user.id } })).status === 409);
  check("now it is taken", (await send(T1, oneEvent())).status === 200);
  const listed = await call("GET", "/subscriptions/usage/recording", { token: st });
  check("the list says who and by whom", listed.body.mode === "chosen" && listed.body.graceDays === 7 && listed.body.accounts.length === 1, say(listed));
  check("a subscriber cannot see it", (await call("GET", "/subscriptions/usage/recording", { token: ut })).status === 403);
  check("unpicked", (await call("DELETE", `/subscriptions/usage/recording/accounts/${user.id}`, { token: st })).status === 200);
  check("not twice", (await call("DELETE", `/subscriptions/usage/recording/accounts/${user.id}`, { token: st })).status === 404);
  check("and turned away again", (await send(T1, oneEvent())).status === 403);
  await call("PUT", "/subscriptions/usage/recording", { token: st, body: { mode: "everyone" } });

  console.log("\n== after the subscription ends ==");
  await call("POST", `/subscriptions/members/${asked.id}/cancel`, { token: st, body: { reason: "Testing app usage" } });
  check("cancelled, it is still taken for a few days, so the app can empty its queue", (await send(T1, oneEvent())).status === 200);
  await setting(st, "usage.grace_days", 0);
  const ended = await send(T1, oneEvent());
  check("after them, usage-disabled", ended.status === 403 && codeOf(ended) === "usage-disabled", say(ended));
  check("with the reason for staff", (await UsageUpload.findOne({ where: { userId: user.id }, order: [["id", "DESC"]] })).reason === "no_subscription");
  await setting(st, "usage.grace_days", 7);
  await UserSubscription.update({ endedAt: new Date(Date.now() - 8 * 86_400_000), expiresAt: new Date(Date.now() - 8 * 86_400_000) }, { where: { id: asked.id } });
  check("and so with the days passed", (await send(T1, oneEvent())).status === 403);

  console.log("\n== from any origin ==");
  const preflight = await fetch(BASE + "/subscriptions/usage", {
    method: "OPTIONS",
    headers: { Origin: "https://example.org", "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "authorization,content-type,content-encoding" },
  });
  check("an upload may come from any origin, zipped", preflight.headers.get("access-control-allow-origin") === "*" &&
    /content-encoding/i.test(preflight.headers.get("access-control-allow-headers") || ""), `${preflight.status} ${[...preflight.headers].join(" ")}`);

  console.log("\n== the clean-up ==");
  const before = { days: await UsageDay.count(), runs: await UsageRun.count() };
  await sequelize.query("UPDATE usage_events SET at = DATE_SUB(UTC_TIMESTAMP(), INTERVAL 40 DAY) WHERE event_id = ?", { replacements: [open.id] });
  await sequelize.query("UPDATE usage_uploads SET received_at = DATE_SUB(UTC_TIMESTAMP(), INTERVAL 40 DAY) WHERE batch_id = ?", { replacements: [body.batch] });
  await sequelize.query("UPDATE usage_runs SET updated_at = DATE_SUB(UTC_TIMESTAMP(), INTERVAL 800 DAY) WHERE run_id = 'm4k2x9ab3c'");
  await settings.loadSettings();
  const pruned = await usageService.prune();
  check("events and uploads past the days kept go, and runs past theirs", pruned.events === 1 && pruned.uploads >= 1 && pruned.runs === 1, JSON.stringify(pruned));
  check("each day's counts stay", (await UsageDay.count()) === before.days);
  check("the other events stay", (await UsageEvent.count({ where: { userId: user.id } })) > 0);

  console.log("\n== in the audit log, when there is one ==");
  const logged = (await call("GET", "/audit?action=usage.refused&limit=50", { token: st })).body;
  if (logged?.available === false) console.log("  (no document store here — skipped)");
  else {
    const reasons = (logged?.events || []).map((e) => e.after?.reason);
    check("refusals are recorded with their reasons", ["recording_off", "token_not_valid", "device_mismatch", "not_chosen", "no_subscription"].every((r) => reasons.includes(r)),
      JSON.stringify(reasons));
    const picks = (await call("GET", "/audit?action=usage.recording&limit=10", { token: st })).body;
    check("and picking an account, and unpicking it", (picks?.pagination?.total || 0) >= 2);
  }

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
