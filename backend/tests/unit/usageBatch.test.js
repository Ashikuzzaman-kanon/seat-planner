const test = require("node:test");
const assert = require("node:assert/strict");

const {
  SCHEMA_VERSION,
  MAX_EVENT_BYTES,
  REJECT,
  TALLY_FIELDS,
  isEpochMs,
  envelopeProblem,
  judge,
  lifted,
  detailOf,
  tallyOf,
  runPart,
} = require("../../src/utils/usageBatch");

/**
 * A batch of app usage, judged against the app team's contract (schema 1):
 * the envelope alone, then each event on its own — its time put right, what
 * is lifted out of it, and what it says about a booking run.
 */

const RECEIVED = new Date("2026-12-16T06:00:00.000Z"); // noon in Dhaka
const SENT = RECEIVED.getTime() - 90_000; // the device's clock is 90 s behind
const KEEP = { receivedAt: RECEIVED, sentAt: SENT, keepDays: 30 };

let n = 0;
const uuid = () => `5e2d9a41-7c3b-4f1e-8a6d-${String(++n).padStart(12, "0")}`;
const journey = { from: "Dhaka", to: "Sylhet", date: "2026-12-20", train: "773", cls: "S_CHAIR", seats: 2 };

const event = (type, data, extra = {}) => ({
  id: uuid(),
  type,
  at: SENT - 60_000,
  seq: n,
  v: "1.8.5",
  build: null,
  line: "main",
  session: "k2x9q7a1",
  win: 1,
  acct: "…123",
  data,
  ...extra,
});

const batch = (events, extra = {}) => ({
  schema: 1,
  batch: uuid(),
  sentAt: SENT,
  tz: 360,
  deviceId: "458c70e0bd45dc3676dc6d83c5ccec4e",
  platform: "windows",
  installId: uuid(),
  dropped: 0,
  events,
  ...extra,
});

test("the schema read here is 1", () => {
  assert.equal(SCHEMA_VERSION, 1);
});

test("a time is milliseconds from 2020 to 2100", () => {
  assert.equal(isEpochMs(SENT), true);
  assert.equal(isEpochMs(1e20), false);
  assert.equal(isEpochMs("1797403265120"), false);
  assert.equal(isEpochMs(1000), false);
});

test("the envelope is checked without looking into the events", () => {
  assert.equal(envelopeProblem(batch([event("app.open", { firstRun: false })])), null);
  // A bad event does not make a bad envelope: it is judged on its own.
  assert.equal(envelopeProblem(batch([{ id: "not-an-event" }])), null);
  assert.match(envelopeProblem(batch([], {})), /events/);
  assert.match(envelopeProblem({ schema: 1 }), /batch/);
  assert.match(envelopeProblem(batch([event("app.open", { firstRun: true })], { platform: "ios" })), /platform/);
  assert.match(envelopeProblem(batch([event("app.open", { firstRun: true })], { tz: 9999 })), /tz/);
  assert.match(envelopeProblem(batch(Array.from({ length: 501 }, () => event("ui.tab", { tab: "run" })))), /events/);
});

test("a good event is kept, its time put right by the device's clock", () => {
  const e = event("app.open", { firstRun: false, prevVersion: "1.8.4" });
  const { reason, row, day, detail } = judge(e, KEEP);
  assert.equal(reason, undefined);
  assert.equal(row.eventId, e.id);
  assert.equal(row.atDevice.getTime(), e.at);
  assert.equal(row.at.getTime(), e.at + 90_000);
  assert.equal(row.receivedAt, RECEIVED);
  assert.equal(row.acct, "…123");
  assert.equal(day, "2026-12-16");
  assert.equal(detail, "");
  assert.deepEqual(row.data, e.data);
});

test("a corrected time is never later than the event arrived", () => {
  const e = event("app.open", { firstRun: false }, { at: SENT + 3_600_000 });
  assert.equal(judge(e, KEEP).row.at.getTime(), RECEIVED.getTime());
});

test("the day is Dhaka's", () => {
  // 19:30 UTC is 01:30 the next morning in Dhaka.
  const late = { receivedAt: new Date("2026-12-16T19:30:00Z"), sentAt: Date.parse("2026-12-16T19:30:00Z"), keepDays: 30 };
  assert.equal(judge(event("app.open", { firstRun: false }, { at: late.sentAt }), late).day, "2026-12-17");
});

test("an event that fails the contract is invalid", () => {
  assert.equal(judge(event("run.end", { run: "m4k2x9ab3c" }), KEEP).reason, REJECT.INVALID);
  assert.equal(judge(event("app.open", { firstRun: false }, { id: "not-a-uuid" }), KEEP).reason, REJECT.INVALID);
  assert.equal(judge(event("app.open", { firstRun: false }, { acct: "0123" }), KEEP).reason, REJECT.INVALID);
  assert.equal(judge("app.open", KEEP).reason, REJECT.INVALID);
  assert.equal(judge(null, KEEP).reason, REJECT.INVALID);
});

test("a run's phases are the contract's: loading and reading belong to the grid's seat-map reader", () => {
  const ended = (phase, timeline) =>
    event("run.end", { run: "m4k2x9ab3c", outcome: "stopped", reason: "user", phase, journey, ...(timeline ? { timeline } : {}) });
  assert.ok(judge(ended("hold", [["armed", 0], ["search", 120040], ["hold", 121360]]), KEEP).row);
  for (const phase of ["load", "read"]) {
    assert.equal(judge(ended(phase), KEEP).reason, REJECT.INVALID, phase);
    assert.equal(judge(ended("seats", [["armed", 0], [phase, 118000]]), KEEP).reason, REJECT.INVALID, `${phase} in the timeline`);
  }
});

test("a type the contract does not know yet is kept as it is", () => {
  const e = event("plan.share", { to: "friend", journey });
  const { row, detail } = judge(e, KEEP);
  assert.equal(row.type, "plan.share");
  assert.deepEqual(row.data, e.data);
  assert.equal(row.fromStation, "Dhaka");
  assert.equal(detail, "");
});

test("an event over 64 KB is too large", () => {
  const e = event("ui.tab", { tab: "run", padding: "x".repeat(MAX_EVENT_BYTES) });
  assert.equal(judge(e, KEEP).reason, REJECT.TOO_LARGE);
});

test("an event older than the days kept is too old", () => {
  const old = event("app.open", { firstRun: false }, { at: SENT - 31 * 86_400_000 });
  assert.equal(judge(old, KEEP).reason, REJECT.TOO_OLD);
  assert.equal(judge(old, { ...KEEP, keepDays: 60 }).reason, undefined);
});

test("the journey, run, scan and outcome are lifted out wherever they are", () => {
  assert.deepEqual(lifted(event("run.end", { run: "m4k2x9ab3c", outcome: "otp", journey })), {
    runId: "m4k2x9ab3c",
    scanId: null,
    outcome: "otp",
    fromStation: "Dhaka",
    toStation: "Sylhet",
    journeyDate: "2026-12-20",
    train: "773",
    classCode: "S_CHAIR",
  });
  const fromError = lifted(event("error", { source: "app", op: "scan", code: "script", ctx: { run: null, scan: "8f1a2b3c-4d5e-4f6a-b7c8-d9e0f1a2b3c4", journey } }));
  assert.equal(fromError.scanId, "8f1a2b3c-4d5e-4f6a-b7c8-d9e0f1a2b3c4");
  assert.equal(fromError.toStation, "Sylhet");
  assert.equal(lifted(event("suggest.pick", { ride: journey, tier: 3, legs: [journey] })).classCode, "S_CHAIR");
  // Whatever an unknown type holds, only text of the right length is lifted.
  const odd = lifted(event("odd", { run: 42, journey: { from: "x".repeat(100), date: "20 Dec", train: 773 } }));
  assert.equal(odd.runId, null);
  assert.equal(odd.fromStation.length, 60);
  assert.equal(odd.journeyDate, null);
  assert.equal(odd.train, null);
  assert.deepEqual(lifted({ type: "odd", data: null }).runId, null);
});

test("a day's count is split where how it went matters", () => {
  assert.equal(detailOf(event("run.end", { outcome: "held" })), "held");
  assert.equal(detailOf(event("scan.end", { outcome: "throttled" })), "throttled");
  assert.equal(detailOf(event("error", { source: "railway-api", code: "throttle" })), "railway-api:throttle");
  assert.equal(detailOf(event("plan.open", { source: "own", status: "ok" })), "own:ok");
  assert.equal(detailOf(event("seatmap.read", { status: "none" })), "-:none");
  assert.equal(detailOf(event("app.signin", { ok: false })), "refused");
  assert.equal(detailOf(event("app.signin", { ok: true })), "ok");
  assert.equal(detailOf(event("app.lock", { reason: "idle" })), "idle");
  assert.equal(detailOf(event("rail.logout", { cause: "site" })), "site");
  assert.equal(detailOf(event("suggest.stage", { outcome: "done" })), "done");
  assert.equal(detailOf(event("ui.tab", { tab: "run" })), "");
});

test("calls are counted from api.tally alone", () => {
  const tally = tallyOf(
    event("api.tally", {
      from: SENT - 900_000,
      to: SENT,
      api: { railway: { search: 12, seatMap: 1, page: 3 }, backend: { seatPlan: 2, usage: 4 }, errors: { 429: 2, timeout: 1 } },
    })
  );
  assert.deepEqual(tally, {
    railwaySearch: 12,
    railwaySeatMap: 1,
    railwayPage: 3,
    railwayOther: 0,
    backendCheck: 0,
    backendSeatPlan: 2,
    backendUsage: 4,
    callErrors: 3,
    callsThrottled: 2,
  });
  assert.deepEqual(Object.keys(tally), TALLY_FIELDS);
  // A run's own calls are part of the tallies already.
  const run = tallyOf(event("run.end", { api: { railway: { search: 5 } } }));
  assert.equal(run.railwaySearch, 0);
  assert.equal(tallyOf(event("api.tally", { from: 1, to: 2, api: {} })).callErrors, 0);
});

test("a run is put together from its start, its end and its purchase", () => {
  const at = new Date(SENT);
  const start = runPart(event("run.start", { run: "m4k2x9ab3c", journey, method: "form", armed: true, bookAt: "08:00:00", retrySec: 2 }), at);
  assert.equal(start.startedAt, at);
  assert.equal(start.method, "form");
  assert.equal(start.armed, true);
  assert.equal(start.bookAt, "08:00:00");
  assert.equal(start.seatsWanted, 2);
  assert.equal(start.train, "773");
  assert.deepEqual(start.detail, { start: { method: "form", armed: true, bookAt: "08:00:00", retrySec: 2 } });

  const end = runPart(
    event("run.end", {
      run: "m4k2x9ab3c",
      outcome: "stopped",
      reason: "user",
      phase: "seats",
      journey,
      held: 1,
      need: 2,
      attempts: 1,
      timings: { total: 121840, afterOpen: -312, book: null },
      message: "Stopped.",
    }),
    at
  );
  assert.equal(end.endedAt, at);
  assert.equal(end.outcome, "stopped");
  assert.equal(end.reason, "user");
  assert.equal(end.held, 1);
  assert.equal(end.totalMs, 121840);
  assert.equal(end.afterOpenMs, -312);
  assert.equal(end.bookMs, null);
  assert.equal(end.detail.end.message, "Stopped.");

  const bought = runPart(event("purchase.done", { run: "m4k2x9ab3c", journey, seats: ["GHA-3"], fare: 810 }), at);
  assert.equal(bought.purchasedAt, at);
  assert.equal(bought.fare, 810);
  assert.equal(bought.toStation, "Sylhet");
  assert.deepEqual(bought.detail, { purchase: { seats: ["GHA-3"], fare: 810 } });

  assert.equal(runPart(event("purchase.done", { run: null, journey }), at), null);
  assert.equal(runPart(event("app.open", { firstRun: true }), at), null);
});
