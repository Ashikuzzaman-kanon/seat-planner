/**
 * A batch of app usage, as pure functions: checking it against the app team's
 * contract, putting each event's time right, and taking out of each event
 * what is stored beside it — the columns the Usage tab filters on, the line
 * of a day's counts it adds to, and what it says about a booking run.
 *
 * The contract is the app team's JSON Schema (draft-07), kept here unchanged:
 * data/usage/usage-events.schema.json, "schema 1". Nothing in this file
 * touches the database; services/usageService does that.
 */
const Ajv = require("ajv");
const SCHEMA = require("../data/usage/usage-events.schema.json");
const { todayInDhaka } = require("./dhakaTime");

/** The only `schema` this server reads. Another is "schema-unsupported", and the app keeps its queue. */
const SCHEMA_VERSION = 1;

/** One event's JSON may be at most this many bytes (the contract's 64 KB). */
const MAX_EVENT_BYTES = 64 * 1024;

const DAY_MS = 86_400_000;

/** Why one event of a batch was not kept — the contract's words. */
const REJECT = Object.freeze({ INVALID: "invalid", TOO_OLD: "too-old", TOO_LARGE: "too-large" });

const ajv = new Ajv({ allErrors: false });
ajv.addSchema(SCHEMA);
const eventValid = ajv.getSchema(`${SCHEMA.$id}#/definitions/event`);

// The batch without looking into its events: those are judged one by one, so
// one bad event never costs the others.
const envelopeValid = ajv.compile({
  ...SCHEMA,
  $id: SCHEMA.$id.replace(/\.json$/, "-envelope.json"),
  properties: { ...SCHEMA.properties, events: { ...SCHEMA.properties.events, items: { type: "object" } } },
});

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

/** A time in ms as the contract allows one: from 2020 to 2100. */
const EPOCH = SCHEMA.definitions.epochMs;
const isEpochMs = (value) => Number.isInteger(value) && value >= EPOCH.minimum && value <= EPOCH.maximum;

/** The first thing wrong with a batch's envelope, in a few words, or null. */
function envelopeProblem(body) {
  if (envelopeValid(body)) return null;
  const [first] = envelopeValid.errors;
  return `${first.instancePath || "the batch"} ${first.message}`.trim();
}

/** Text of at most `max` characters, or null. */
const text = (value, max) => (typeof value === "string" && value.length ? value.slice(0, max) : null);
const whole = (value) => (Number.isInteger(value) ? value : null);
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** The journey an event is about: a run's or scan's, a suggestion's ride, an error's context. */
function journeyOf(data) {
  const journey = [data.journey, data.ride, isObject(data.ctx) ? data.ctx.journey : null].find(isObject);
  return {
    fromStation: text(journey?.from, 60),
    toStation: text(journey?.to, 60),
    journeyDate: typeof journey?.date === "string" && DATE.test(journey.date) ? journey.date : null,
    train: text(journey?.train, 20),
    classCode: text(journey?.cls, 20),
  };
}

/** What is lifted out of `data` into columns, for filtering. Works on any type, known or not. */
function lifted(event) {
  const data = isObject(event.data) ? event.data : {};
  const ctx = isObject(data.ctx) ? data.ctx : {};
  return {
    runId: text(data.run, 40) ?? text(ctx.run, 40),
    scanId: text(data.scan, 36) ?? text(ctx.scan, 36),
    outcome: text(data.outcome, 20),
    ...journeyOf(data),
  };
}

/**
 * How an event's day count is split, where how it went matters. Only types
 * the contract knows, so their fields have been checked.
 */
const DETAIL = Object.freeze({
  "run.end": (d) => d.outcome,
  "scan.end": (d) => d.outcome,
  "suggest.stage": (d) => d.outcome,
  error: (d) => `${d.source}:${d.code}`,
  "plan.open": (d) => `${d.source}:${d.status}`,
  "seatmap.read": (d) => `${d.via || "-"}:${d.status}`,
  "app.signin": (d) => (d.ok ? "ok" : "refused"),
  "app.lock": (d) => d.reason,
  "rail.logout": (d) => d.cause,
});

function detailOf(event) {
  const pick = DETAIL[event.type];
  return pick ? text(String(pick(event.data) ?? ""), 60) || "" : "";
}

/**
 * The calls an api.tally reports. The contract counts calls only here: the
 * `api` inside run.end and scan.end is part of these, and adding it would count
 * those calls twice.
 */
const TALLY = Object.freeze({
  railwaySearch: ["railway", "search"],
  railwaySeatMap: ["railway", "seatMap"],
  railwayPage: ["railway", "page"],
  railwayOther: ["railway", "other"],
  backendCheck: ["backend", "check"],
  backendSeatPlan: ["backend", "seatPlan"],
  backendUsage: ["backend", "usage"],
});
const TALLY_FIELDS = Object.freeze([...Object.keys(TALLY), "callErrors", "callsThrottled"]);

function tallyOf(event) {
  const zero = Object.fromEntries(TALLY_FIELDS.map((f) => [f, 0]));
  if (event.type !== "api.tally") return zero;
  const api = event.data.api || {};
  for (const [field, [group, key]] of Object.entries(TALLY)) zero[field] = whole(api[group]?.[key]) || 0;
  const errors = isObject(api.errors) ? api.errors : {};
  zero.callErrors = Object.values(errors).reduce((sum, n) => sum + (whole(n) || 0), 0);
  zero.callsThrottled = whole(errors["429"]) || 0;
  return zero;
}

/**
 * What an event says about its booking run, to be merged into the run's row;
 * null if it says nothing. run.start and run.end always name their run;
 * purchase.done only sometimes.
 */
function runPart(event, at) {
  const { type, data } = event;
  if (!["run.start", "run.end", "purchase.done"].includes(type) || !text(data.run, 40)) return null;
  const { journey, run, ...rest } = data;
  const common = { ...journeyOf(data), seatsWanted: whole(journey?.seats) };
  if (type === "run.start") {
    return {
      ...common,
      method: text(data.method, 10),
      armed: typeof data.armed === "boolean" ? data.armed : null,
      bookAt: text(data.bookAt, 8),
      startedAt: at,
      detail: { start: rest },
    };
  }
  if (type === "run.end") {
    const timings = isObject(data.timings) ? data.timings : {};
    return {
      ...common,
      endedAt: at,
      outcome: text(data.outcome, 20),
      reason: text(data.reason, 30),
      phase: text(data.phase, 20),
      held: whole(data.held),
      need: whole(data.need),
      attempts: whole(data.attempts),
      totalMs: whole(timings.total),
      bookMs: whole(timings.book),
      afterOpenMs: whole(timings.afterOpen),
      toOtpMs: whole(timings.toOtp),
      detail: { end: rest },
    };
  }
  return {
    ...common,
    purchasedAt: at,
    fare: typeof data.fare === "number" ? data.fare : null,
    detail: { purchase: rest },
  };
}

/**
 * One event of a batch, judged: `{ reason }` when it is not kept, otherwise
 * `{ row }` — what is stored for it.
 *
 * Its time is put right by how far the device's clock was off when it sent
 * the batch: at + (received − sentAt), never later than it was received. An
 * event older than `keepDays` by that time is too old: it would have been
 * deleted already, so a copy sent again could no longer be told apart.
 */
function judge(event, { receivedAt, sentAt, keepDays }) {
  if (!isObject(event)) return { reason: REJECT.INVALID };
  if (Buffer.byteLength(JSON.stringify(event)) > MAX_EVENT_BYTES) return { reason: REJECT.TOO_LARGE };
  if (!eventValid(event)) return { reason: REJECT.INVALID };

  const received = receivedAt.getTime();
  const at = new Date(Math.min(event.at + (received - sentAt), received));
  if (at.getTime() < received - keepDays * DAY_MS) return { reason: REJECT.TOO_OLD };

  return {
    row: {
      eventId: event.id,
      type: event.type,
      appVersion: event.v,
      build: event.build ?? null,
      line: event.line,
      session: event.session,
      win: event.win,
      acct: event.acct ?? null,
      seq: event.seq,
      atDevice: new Date(event.at),
      receivedAt,
      at,
      ...lifted(event),
      data: event.data,
    },
    day: todayInDhaka(at),
    detail: detailOf(event),
    tally: tallyOf(event),
    run: runPart(event, at),
  };
}

module.exports = {
  SCHEMA,
  SCHEMA_VERSION,
  MAX_EVENT_BYTES,
  REJECT,
  TALLY_FIELDS,
  isObject,
  isEpochMs,
  envelopeProblem,
  judge,
  lifted,
  detailOf,
  tallyOf,
  runPart,
};
