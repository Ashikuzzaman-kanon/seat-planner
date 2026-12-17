const { Op } = require("sequelize");
const {
  sequelize,
  User,
  UserSubscription,
  UsageEvent,
  UsageRun,
  UsageUpload,
  UsageAccount,
} = require("../models");
const { SUBSCRIPTION_STATUS } = require("../models/UserSubscription");
const ApiError = require("../utils/ApiError");
const rules = require("../utils/subscriptionDevices");
const batch = require("../utils/usageBatch");
const { createLimiter } = require("../utils/rateLimiter");
const { AUDIT_ACTIONS } = require("../constants/auditActions");
const settings = require("./settingService");
const appTokens = require("./appTokenService");
const audit = require("./auditService");
const signIns = require("./usageLoginService");

/**
 * App usage: what a subscriber's app does, recorded on the device and sent
 * here in batches (POST /subscriptions/usage). The app team's contract, schema
 * 1, is in data/usage/usage-events.schema.json.
 *
 * Whose usage is recorded is the server's choice alone (setting
 * `usage.recording`): nobody, the accounts picked on the Usage tab, or every
 * subscriber — and only while the account has a subscription running, or one
 * that ended a few days ago (`usage.grace_days`). The app learns it from the
 * `usage` block in the check's answer and in every upload's answer, so the
 * subscriber never does anything: no setting, no new sign-in, no new device.
 *
 * An upload is signed in with the app's token from the check, which says the
 * account and the device; the body must name the same device. Every event is
 * judged on its own (utils/usageBatch) — one bad event never costs the rest —
 * and stored once, however often it is sent. As events are stored they are
 * added to each day's counts and to the booking runs they belong to, which
 * outlive the events themselves.
 *
 * Refusals answer the contract's codes. What lay behind one — a token that ran
 * out or an account restricted, an account not picked — is for staff: it goes
 * in the audit log (usage.refused) and on the upload's row, never to the app.
 */

const DAY_MS = 86_400_000;
const SIGN_IN_AGAIN = appTokens.SIGN_IN_AGAIN;

const MODES = Object.freeze({ OFF: "off", CHOSEN: "chosen", EVERYONE: "everyone" });

/** The codes the app acts on (the contract's section 3.5). */
const CODES = Object.freeze({
  TOKEN: "token-invalid",
  DISABLED: "usage-disabled",
  DEVICE: "device-mismatch",
  ENVELOPE: "bad-envelope",
  SCHEMA: "schema-unsupported",
  TOO_LARGE: "too-large",
  RATE: "rate-limited",
});

/** An answer the app reads by its code. */
function refusal(status, code, message, retryAfterSeconds) {
  const error = new ApiError(status, message);
  error.code = code;
  if (retryAfterSeconds > 0) error.retryAfterSeconds = Math.ceil(retryAfterSeconds);
  return error;
}

/* ------------------------------------------------------------------ *
 * Who is recorded
 * ------------------------------------------------------------------ */

/**
 * Whether this account's app records its usage now, and if not, why — the
 * reason is for staff. Needs the setting to allow it, the account picked when
 * only picked ones are, and a subscription that runs or ended no more than
 * `usage.grace_days` ago.
 */
async function standing(user, now = new Date()) {
  const mode = settings.get("usage.recording");
  if (mode === MODES.OFF) return { recorded: false, reason: "recording_off" };
  if (mode === MODES.CHOSEN && !(await UsageAccount.findByPk(user.id))) return { recorded: false, reason: "not_chosen" };

  const since = new Date(now.getTime() - settings.get("usage.grace_days") * DAY_MS);
  const subscribed = await UserSubscription.count({
    where: {
      userId: user.id,
      startsAt: { [Op.ne]: null },
      status: [SUBSCRIPTION_STATUS.ACTIVE, SUBSCRIPTION_STATUS.EXPIRED, SUBSCRIPTION_STATUS.CANCELLED],
      expiresAt: { [Op.gt]: since },
      [Op.or]: [{ endedAt: null }, { endedAt: { [Op.gt]: since } }],
    },
  });
  return subscribed ? { recorded: true } : { recorded: false, reason: "no_subscription" };
}

/** The block the app reads: whether to record, and how to send. */
const block = (enabled) => ({
  enabled,
  flushSeconds: settings.get("usage.flush_seconds"),
  maxBatch: settings.get("usage.max_batch"),
  maxBytes: settings.get("usage.max_bytes"),
  gzip: settings.get("usage.gzip"),
  scanRows: settings.get("usage.scan_rows"),
});

/** The `usage` block of the check's answer, for this account. */
async function blockFor(user, now = new Date()) {
  return block((await standing(user, now)).recorded);
}

/* ------------------------------------------------------------------ *
 * Receiving a batch
 * ------------------------------------------------------------------ */

const limiter = createLimiter();

/**
 * One upload at a time per device, so two copies of a batch — the app sending
 * again after a slow answer — cannot both find an event new. Per process, like
 * the rate limits; there is one.
 */
const queues = new Map();
async function oneAtATime(key, work) {
  const run = (queues.get(key) || Promise.resolve()).then(work);
  // What the next one waits for: this one finished, whether it worked or not.
  const finished = run.catch(() => {});
  queues.set(key, finished);
  try {
    return await run;
  } finally {
    if (queues.get(key) === finished) queues.delete(key);
  }
}

const text = (value, max) => (typeof value === "string" && value ? value.slice(0, max) : null);
const count = (value) => (Number.isInteger(value) && value >= 0 ? value : 0);

/** What an upload's row records of its envelope — whatever shape it came in. */
function described(body, receivedAt) {
  if (!batch.isObject(body)) return {};
  const events = Array.isArray(body.events) ? body.events : [];
  const sentAt = batch.isEpochMs(body.sentAt) ? body.sentAt : null;
  const client = batch.isObject(body.client) ? body.client : null;
  return {
    batchId: text(body.batch, 36),
    installId: text(body.installId, 36),
    appVersion: text(events[events.length - 1]?.v, 20),
    sentAt: sentAt && new Date(sentAt),
    skewMs: sentAt && receivedAt.getTime() - sentAt,
    tz: Number.isInteger(body.tz) && Math.abs(body.tz) <= 900 ? body.tz : null,
    events: events.length,
    dropped: count(body.dropped),
    client: client && { os: text(client.os, 200), model: text(client.model, 200), engine: text(client.engine, 200) },
  };
}

const REFUSED_WORDS = {
  token_not_valid: "the app's sign-in token is not valid any more",
  account_restricted: "the account is restricted",
  recording_off: "app usage is not recorded for anyone",
  not_chosen: "the account is not one of those picked to be recorded",
  no_subscription: "the account has no subscription running, nor one that ended in the last few days",
  device_mismatch: "the upload named another device than the one the app signed in from",
};

async function auditRefusal(user, reason, code, detail = {}) {
  await audit.record({
    action: AUDIT_ACTIONS.USAGE_REFUSED,
    actor: { id: user?.id ?? null, email: user?.email ?? null },
    entity: { type: "user", id: user?.id ?? null, label: user?.fullName ?? null },
    after: { reason, code, ...detail },
    outcome: "failure",
    message: `app usage refused: ${REFUSED_WORDS[reason]}`,
  });
}

const snake = (field) => field.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
const COUNTED = ["events", ...batch.TALLY_FIELDS.map(snake)];

/** Add the new events to their days' counts: one line per day, version, type and detail. */
async function addToDays(fresh, device, transaction) {
  const lines = new Map();
  for (const { row, day, detail, tally } of fresh) {
    const appVersion = row.appVersion || "";
    const key = [day, appVersion, row.type, detail].join("\u0001");
    if (!lines.has(key)) {
      lines.set(key, { day, appVersion, type: row.type, detail, events: 0, ...Object.fromEntries(batch.TALLY_FIELDS.map((f) => [f, 0])) });
    }
    const line = lines.get(key);
    line.events += 1;
    for (const field of batch.TALLY_FIELDS) line[field] += tally[field];
  }
  if (!lines.size) return;

  const columns = ["day", "user_id", "device_id", "platform", "app_version", "type", "detail", ...COUNTED];
  const values = [];
  const replacements = [];
  for (const line of lines.values()) {
    values.push(`(${columns.map(() => "?").join(", ")}, UTC_TIMESTAMP(), UTC_TIMESTAMP())`);
    replacements.push(line.day, device.userId, device.deviceId, device.platform, line.appVersion, line.type, line.detail, line.events);
    replacements.push(...batch.TALLY_FIELDS.map((f) => line[f]));
  }
  await sequelize.query(
    `INSERT INTO usage_days (${columns.join(", ")}, created_at, updated_at) VALUES ${values.join(", ")}
     ON DUPLICATE KEY UPDATE ${COUNTED.map((c) => `${c} = ${c} + VALUES(${c})`).join(", ")}, updated_at = UTC_TIMESTAMP()`,
    { replacements, transaction }
  );
}

/** Fill in the booking runs the new events belong to, oldest event first. */
async function addToRuns(fresh, device, transaction) {
  for (const { row, run } of fresh) {
    if (!run) continue;
    const where = { userId: device.userId, platform: device.platform, deviceId: device.deviceId, runId: row.runId };
    const [found] = await UsageRun.findOrCreate({ where, defaults: where, transaction });
    const change = {};
    for (const [key, value] of Object.entries({ appVersion: row.appVersion, win: row.win, acct: row.acct, ...run })) {
      if (key !== "detail" && value !== null && value !== undefined) change[key] = value;
    }
    change.detail = { ...(found.detail || {}), ...run.detail };
    await found.update(change, { transaction });
  }
}

/** Store what is new of the events kept, with the upload's row; how many were new and how many seen before. */
async function store(device, upload, kept) {
  return oneAtATime(`${device.userId}:${device.platform}:${device.deviceId}`, () =>
    sequelize.transaction(async (transaction) => {
      const ids = [...new Set(kept.map((k) => k.row.eventId))];
      const seen = new Set(
        ids.length
          ? (await UsageEvent.findAll({ attributes: ["eventId"], where: { eventId: ids }, transaction })).map((e) => e.eventId)
          : []
      );
      const fresh = [];
      for (const k of kept) {
        if (seen.has(k.row.eventId)) continue;
        seen.add(k.row.eventId);
        fresh.push(k);
      }
      if (fresh.length) {
        await UsageEvent.bulkCreate(
          fresh.map((k) => ({ ...k.row, userId: device.userId, deviceId: device.deviceId, platform: device.platform, installId: upload.installId })),
          { transaction }
        );
      }
      await addToDays(fresh, device, transaction);
      await addToRuns(fresh, device, transaction);
      const answer = { accepted: fresh.length, duplicates: kept.length - fresh.length };
      await UsageUpload.create({ ...upload, status: 200, ...answer }, { transaction });
      return answer;
    })
  );
}

/**
 * Take one upload: `bearer` is the app's token, `body` the batch as parsed,
 * `bytes` its size as sent. Answers `{ accepted, duplicates, rejected, usage }`
 * or throws the refusal the app acts on.
 */
async function receive({ bearer, body, bytes = null }, now = new Date()) {
  if (!bearer) throw refusal(401, CODES.TOKEN, SIGN_IN_AGAIN);
  let found;
  try {
    found = await appTokens.resolve(bearer, now);
  } catch (err) {
    if (!(err instanceof ApiError)) throw err;
    await auditRefusal(null, err.statusCode === 403 ? "account_restricted" : "token_not_valid", CODES.TOKEN);
    throw refusal(401, CODES.TOKEN, SIGN_IN_AGAIN);
  }

  const { user } = found;
  const device = { userId: user.id, deviceId: found.device.deviceId, platform: found.device.platform };
  const upload = { ...device, receivedAt: now, bytes: Number.isInteger(bytes) ? bytes : null, ...described(body, now) };
  const turnAway = async (status, code, reason, message, { audited = false, retryAfter } = {}) => {
    await UsageUpload.create({ ...upload, status, code, reason });
    if (audited) await auditRefusal(user, reason, code, { deviceId: device.deviceId, platform: device.platform });
    throw refusal(status, code, message, retryAfter);
  };

  const pace = limiter.hit(
    `${device.userId}:${device.platform}:${device.deviceId}`,
    settings.get("usage.uploads_per_minute"),
    60_000,
    now.getTime()
  );
  if (!pace.ok) await turnAway(429, CODES.RATE, "rate_limited", "Too many uploads. Wait, then send again.", { retryAfter: pace.retryAfterSeconds });

  const recorded = await standing(user, now);
  if (!recorded.recorded) await turnAway(403, CODES.DISABLED, recorded.reason, "App usage is not recorded for this account.", { audited: true });

  if (!batch.isObject(body)) await turnAway(400, CODES.ENVELOPE, "bad_envelope", "The upload is not a batch of events.");
  if (rules.cleanDeviceId(body.deviceId).id !== device.deviceId || rules.cleanPlatformValue(body.platform) !== device.platform) {
    await turnAway(403, CODES.DEVICE, "device_mismatch", "The upload names another device than the one the app signed in from.", { audited: true });
  }
  if (Number.isInteger(body.schema) && body.schema !== batch.SCHEMA_VERSION) {
    await turnAway(400, CODES.SCHEMA, "schema_unsupported", `Schema ${body.schema} is not read here; this server reads schema ${batch.SCHEMA_VERSION}.`);
  }
  const problem = batch.envelopeProblem(body);
  if (problem) await turnAway(400, CODES.ENVELOPE, "bad_envelope", `The batch is not well-formed: ${problem}`);

  const keepDays = settings.get("usage.keep_days");
  const kept = [];
  const rejected = [];
  for (const event of body.events) {
    const judged = batch.judge(event, { receivedAt: now, sentAt: body.sentAt, keepDays });
    if (judged.reason) rejected.push({ id: typeof event?.id === "string" ? event.id.slice(0, 36) : null, reason: judged.reason });
    else kept.push(judged);
  }

  const answer = await store(device, { ...upload, rejected: rejected.length }, kept);
  return { ...answer, rejected, usage: block(true) };
}

/* ------------------------------------------------------------------ *
 * Choosing whom to record (staff)
 * ------------------------------------------------------------------ */

const personOf = (user) => (user ? { id: user.id, name: user.fullName, email: user.email } : null);

/** The setting, and the accounts picked — which count only while the setting is "chosen". */
async function recording() {
  const rows = await UsageAccount.findAll({
    include: [
      { model: User, as: "user", attributes: ["id", "fullName", "email"] },
      { model: User, as: "addedBy", attributes: ["id", "fullName", "email"] },
    ],
    order: [["createdAt", "ASC"]],
  });
  return {
    mode: settings.get("usage.recording"),
    graceDays: settings.get("usage.grace_days"),
    accounts: rows.map((r) => ({ ...personOf(r.user), addedAt: r.createdAt, addedBy: personOf(r.addedBy) })),
  };
}

/** Change whom to record. The settings service checks the value and audits the change. */
async function setMode(mode, actor) {
  await settings.set({ key: "usage.recording", value: mode, actingUser: actor });
  return recording();
}

async function addAccount(userId, actor) {
  const user = await User.findByPk(userId, { attributes: ["id", "fullName", "email"] });
  if (!user) throw ApiError.notFound("No such account");
  const [, made] = await UsageAccount.findOrCreate({ where: { userId: user.id }, defaults: { userId: user.id, addedById: actor.id } });
  if (!made) throw ApiError.conflict(`${user.fullName} is already picked`);
  await audit.record({
    action: AUDIT_ACTIONS.USAGE_RECORDING,
    entity: { type: "user", id: user.id, label: user.fullName },
    after: { picked: true },
    message: `${user.fullName} picked to have their app usage recorded`,
  });
  return recording();
}

async function removeAccount(userId) {
  const row = await UsageAccount.findByPk(userId, { include: [{ model: User, as: "user", attributes: ["id", "fullName"] }] });
  if (!row) throw ApiError.notFound("That account is not picked");
  await row.destroy();
  await audit.record({
    action: AUDIT_ACTIONS.USAGE_RECORDING,
    entity: { type: "user", id: row.userId, label: row.user?.fullName ?? null },
    before: { picked: true },
    after: { picked: false },
    message: `${row.user?.fullName ?? "An account"} no longer picked to have their app usage recorded`,
  });
  return recording();
}

/* ------------------------------------------------------------------ *
 * The daily clean-up
 * ------------------------------------------------------------------ */

const PRUNE_CHUNK = 5000;

/**
 * Delete events, uploads and sign-in attempts older than `usage.keep_days`, and booking runs
 * not touched for `usage.keep_run_days`. Each day's counts stay. Events go in
 * chunks, so the table is never locked for long.
 */
async function prune(now = new Date()) {
  const before = new Date(now.getTime() - settings.get("usage.keep_days") * DAY_MS);
  let events = 0;
  for (;;) {
    const gone = await UsageEvent.destroy({ where: { at: { [Op.lt]: before } }, limit: PRUNE_CHUNK });
    events += gone;
    if (gone < PRUNE_CHUNK) break;
  }
  const uploads = await UsageUpload.destroy({ where: { receivedAt: { [Op.lt]: before } } });
  const logins = await signIns.prune(before);
  const runs = await UsageRun.destroy({
    where: { updatedAt: { [Op.lt]: new Date(now.getTime() - settings.get("usage.keep_run_days") * DAY_MS) } },
  });
  return { events, uploads, logins, runs };
}

module.exports = {
  MODES,
  CODES,
  refusal,
  standing,
  blockFor,
  receive,
  recording,
  setMode,
  addAccount,
  removeAccount,
  prune,
};
