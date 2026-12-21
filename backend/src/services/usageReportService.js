const { QueryTypes } = require("sequelize");
const { sequelize, User, UsageEvent, UsageRun } = require("../models");
const ApiError = require("../utils/ApiError");
const { todayInDhaka, addDays } = require("../utils/dhakaTime");
const settings = require("./settingService");
const { OUTCOME: LOGIN } = require("../utils/usageLogins");

/**
 * What the Usage tab shows (Subscriptions → Usage, `subscription:usage`): how
 * subscribers' apps are used, for a span of days in Dhaka, narrowed to one
 * platform, app version, account, device or subscription.
 *
 * Counts come from usage_days and booking runs from usage_runs, which outlive
 * the events; one device's events, and a run's step by step, come from
 * usage_events and so only go back `usage.keep_days`. Sign-ins from the tool
 * — every check call, whoever made it — come from usage_login_days, and the
 * latest failed ones from usage_logins.
 */

const DAY_MS = 86_400_000;
const LONGEST_SPAN = 400;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A day's first moment in Dhaka, as MySQL's UTC text. Never a Date: raw queries would write it in local time. */
const startOf = (day) => new Date(`${day}T00:00:00+06:00`).toISOString().slice(0, 19).replace("T", " ");
const n = (value) => Number(value || 0);
/** A DATE column as YYYY-MM-DD, whether the driver gave text or a Date at local midnight. */
const dayText = (value) => {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") return value.slice(0, 10);
  const d = new Date(value);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
/** An instant as ISO text, for sorting and sending. */
const iso = (value) => (value ? new Date(value).toISOString() : null);
const isDay = (value) => typeof value === "string" && DAY.test(value) && !Number.isNaN(Date.parse(value));

/**
 * The span and the narrowing asked for. Without a span: the last 30 days. At
 * most 400 days, ending on `to`.
 */
function scopeOf(query = {}) {
  const today = todayInDhaka();
  const to = isDay(query.to) ? query.to : today;
  let from = isDay(query.from) ? query.from : addDays(to, -29);
  if (from > to) from = to;
  if ((Date.parse(to) - Date.parse(from)) / DAY_MS >= LONGEST_SPAN) from = addDays(to, -(LONGEST_SPAN - 1));
  const id = (value) => (Number.isInteger(Number(value)) && Number(value) > 0 ? Number(value) : null);
  const text = (value, max) => (typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null);
  return {
    from,
    to,
    start: startOf(from),
    end: startOf(addDays(to, 1)),
    userId: id(query.userId),
    subscriptionId: id(query.subscriptionId),
    platform: text(query.platform, 40),
    deviceId: text(query.deviceId, 128),
    version: text(query.version, 20),
  };
}

/** The narrowing as SQL, for a table with user_id, platform, device_id and app_version. */
function narrowed(scope, alias = "") {
  const at = alias ? `${alias}.` : "";
  const sql = [];
  if (scope.userId) sql.push(`${at}user_id = :userId`);
  if (scope.platform) sql.push(`${at}platform = :platform`);
  if (scope.deviceId) sql.push(`${at}device_id = :deviceId`);
  if (scope.version) sql.push(`${at}app_version = :version`);
  if (scope.subscriptionId) {
    sql.push(`${at}user_id IN (SELECT user_id FROM user_subscriptions WHERE subscription_id = :subscriptionId AND starts_at IS NOT NULL)`);
  }
  return sql.map((s) => ` AND ${s}`).join("");
}

const select = (sql, scope) => sequelize.query(sql, { replacements: scope, type: QueryTypes.SELECT });
const json = (value) => (typeof value === "string" ? JSON.parse(value) : value);

const median = (sorted) => {
  if (!sorted.length) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : Math.round((sorted[middle - 1] + sorted[middle]) / 2);
};

const DAYS = "day BETWEEN :from AND :to";
const RUN_TIME = "COALESCE(ended_at, started_at) >= :start AND COALESCE(ended_at, started_at) < :end";
const DEVICE_KEY = "CONCAT(user_id, ':', platform, ':', device_id)";

/** Each type split by its detail, biggest first: [{ detail, events }]. */
function splitOf(rows, type) {
  return rows
    .filter((r) => r.type === type)
    .map((r) => ({ detail: r.detail, events: n(r.events) }))
    .sort((a, b) => b.events - a.events);
}

/** How big the usage tables are, and the whole database, as MySQL last measured them. */
async function storage() {
  const tables = await sequelize.query(
    `SELECT TABLE_NAME AS name, COALESCE(DATA_LENGTH, 0) + COALESCE(INDEX_LENGTH, 0) AS bytes, TABLE_ROWS AS row_count
       FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()`,
    { type: QueryTypes.SELECT }
  );
  const usage = tables.filter((t) => t.name.startsWith("usage_")).sort((a, b) => a.name.localeCompare(b.name));
  return {
    databaseBytes: tables.reduce((sum, t) => sum + n(t.bytes), 0),
    usageBytes: usage.reduce((sum, t) => sum + n(t.bytes), 0),
    tables: usage.map((t) => ({ name: t.name, bytes: n(t.bytes), rows: n(t.row_count) })),
  };
}

/** The tab's figures and charts for a span. */
async function overview(query) {
  const scope = scopeOf(query);
  const where = `${DAYS}${narrowed(scope)}`;

  const [[totals], byDetail, perDay, versions, runOutcomes, [bought], booked, uploads, recent, loginLines, loginDays, loginFailures] = await Promise.all([
    select(
      `SELECT COUNT(DISTINCT user_id) AS accounts, COUNT(DISTINCT ${DEVICE_KEY}) AS devices, SUM(events) AS events,
              SUM(CASE WHEN type = 'app.open' THEN events ELSE 0 END) AS opens,
              SUM(CASE WHEN type = 'scan.end' THEN events ELSE 0 END) AS scans,
              SUM(CASE WHEN type = 'error' THEN events ELSE 0 END) AS errors,
              SUM(railway_search) AS searches, SUM(railway_seat_map) AS seat_maps, SUM(calls_throttled) AS throttled,
              SUM(call_errors) AS call_errors, SUM(backend_seat_plan) AS seat_plan_calls
         FROM usage_days WHERE ${where}`,
      scope
    ),
    select(
      `SELECT type, detail, SUM(events) AS events FROM usage_days
        WHERE ${where} AND type IN ('run.end', 'scan.end', 'error', 'plan.open', 'seatmap.read', 'app.lock')
        GROUP BY type, detail`,
      scope
    ),
    select(
      `SELECT day, SUM(events) AS events, COUNT(DISTINCT ${DEVICE_KEY}) AS devices,
              SUM(CASE WHEN type = 'run.end' THEN events ELSE 0 END) AS runs,
              SUM(CASE WHEN type = 'run.end' AND detail = 'otp' THEN events ELSE 0 END) AS otp
         FROM usage_days WHERE ${where} GROUP BY day`,
      scope
    ),
    select(
      `SELECT app_version AS version, COUNT(DISTINCT ${DEVICE_KEY}) AS devices, SUM(events) AS events
         FROM usage_days WHERE ${where} GROUP BY app_version ORDER BY devices DESC, events DESC`,
      scope
    ),
    select(`SELECT outcome, COUNT(*) AS runs FROM usage_runs WHERE ended_at >= :start AND ended_at < :end${narrowed(scope)} GROUP BY outcome`, scope),
    select(`SELECT COUNT(*) AS purchases, SUM(fare) AS fares FROM usage_runs WHERE purchased_at >= :start AND purchased_at < :end${narrowed(scope)}`, scope),
    select(
      `SELECT book_ms, after_open_ms FROM usage_runs
        WHERE ended_at >= :start AND ended_at < :end AND (book_ms IS NOT NULL OR after_open_ms IS NOT NULL)${narrowed(scope)}`,
      scope
    ),
    select(
      `SELECT status, code, COUNT(*) AS uploads, SUM(dropped) AS dropped FROM usage_uploads
        WHERE received_at >= :start AND received_at < :end${narrowed(scope)} GROUP BY status, code`,
      scope
    ),
    select(
      `SELECT id, user_id, platform, device_id, received_at, status, code, reason FROM usage_uploads
        WHERE received_at >= :start AND received_at < :end AND status <> 200${narrowed(scope)}
        ORDER BY id DESC LIMIT 20`,
      scope
    ),
    select(
      `SELECT outcome, via, detail, SUM(attempts) AS attempts FROM usage_login_days
        WHERE ${where} GROUP BY outcome, via, detail`,
      scope
    ),
    select(
      `SELECT day, SUM(attempts) AS logins, SUM(CASE WHEN outcome <> 'ok' THEN attempts ELSE 0 END) AS failed
         FROM usage_login_days WHERE ${where} GROUP BY day`,
      scope
    ),
    select(
      `SELECT id, at, user_id, email, via, platform, device_id, app_version, outcome, detail FROM usage_logins
        WHERE at >= :start AND at < :end AND outcome <> 'ok'${narrowed(scope)}
        ORDER BY id DESC LIMIT 20`,
      scope
    ),
  ]);

  const byDay = new Map(perDay.map((d) => [dayText(d.day), d]));
  const loginsByDay = new Map(loginDays.map((d) => [dayText(d.day), d]));
  const points = [];
  for (let day = scope.from; day <= scope.to; day = addDays(day, 1)) {
    const d = byDay.get(day);
    const l = loginsByDay.get(day);
    points.push({
      at: day,
      events: n(d?.events),
      devices: n(d?.devices),
      runs: n(d?.runs),
      otp: n(d?.otp),
      logins: n(l?.logins),
      loginsFailed: n(l?.failed),
    });
  }

  const outcomes = runOutcomes.map((r) => ({ outcome: r.outcome || "unknown", runs: n(r.runs) })).sort((a, b) => b.runs - a.runs);
  const ended = outcomes.reduce((sum, r) => sum + r.runs, 0);
  const sortedOf = (key) => booked.map((r) => r[key]).filter((v) => v !== null).map(Number).sort((a, b) => a - b);
  const people = await namesOf([...recent.map((r) => r.user_id), ...loginFailures.map((r) => r.user_id)]);
  const loginOutcomes = loginLines
    .map((l) => ({ outcome: l.outcome, via: l.via, detail: l.detail || null, attempts: n(l.attempts) }))
    .sort((a, b) => b.attempts - a.attempts);
  const loginsPassed = loginOutcomes.filter((l) => l.outcome === LOGIN.OK).reduce((sum, l) => sum + l.attempts, 0);

  return {
    range: { from: scope.from, to: scope.to },
    // Whom the apps record now — so whoever only reads the tab knows why nothing new arrives.
    recording: settings.get("usage.recording"),
    keepDays: settings.get("usage.keep_days"),
    totals: {
      accounts: n(totals.accounts),
      devices: n(totals.devices),
      events: n(totals.events),
      opens: n(totals.opens),
      scans: n(totals.scans),
      errors: n(totals.errors),
      searches: n(totals.searches),
      seatMaps: n(totals.seat_maps),
      throttled: n(totals.throttled),
      callErrors: n(totals.call_errors),
      seatPlanCalls: n(totals.seat_plan_calls),
    },
    runs: {
      ended,
      reachedOtp: outcomes.find((r) => r.outcome === "otp")?.runs || 0,
      outcomes,
      purchases: n(bought.purchases),
      fares: n(bought.fares),
      medianBookMs: median(sortedOf("book_ms")),
      medianAfterOpenMs: median(sortedOf("after_open_ms")),
    },
    days: { size: "day", points },
    versions: versions.map((v) => ({ version: v.version || null, devices: n(v.devices), events: n(v.events) })),
    errors: splitOf(byDetail, "error"),
    scans: splitOf(byDetail, "scan.end"),
    planOpens: splitOf(byDetail, "plan.open"),
    seatmapReads: splitOf(byDetail, "seatmap.read"),
    locks: splitOf(byDetail, "app.lock"),
    logins: {
      passed: loginsPassed,
      failed: loginOutcomes.reduce((sum, l) => sum + l.attempts, 0) - loginsPassed,
      outcomes: loginOutcomes,
      recentFailures: loginFailures.map((l) => ({
        id: l.id,
        at: iso(l.at),
        user: l.user_id ? people.get(l.user_id) || { id: l.user_id, name: null, email: null } : null,
        email: l.email,
        via: l.via,
        platform: l.platform || null,
        deviceId: l.device_id || null,
        version: l.app_version || null,
        outcome: l.outcome,
        detail: l.detail || null,
      })),
    },
    uploads: {
      total: uploads.reduce((sum, u) => sum + n(u.uploads), 0),
      refused: uploads.filter((u) => u.status !== 200).reduce((sum, u) => sum + n(u.uploads), 0),
      dropped: uploads.reduce((sum, u) => sum + n(u.dropped), 0),
      byAnswer: uploads.map((u) => ({ status: u.status, code: u.code, uploads: n(u.uploads) })).sort((a, b) => b.uploads - a.uploads),
      recentRefusals: recent.map((r) => ({
        id: r.id,
        at: iso(r.received_at),
        user: people.get(r.user_id) || null,
        platform: r.platform,
        deviceId: r.device_id,
        status: r.status,
        code: r.code,
        reason: r.reason,
      })),
    },
    storage: await storage(),
  };
}

/** Accounts' names and emails, by id. */
async function namesOf(ids) {
  const unique = [...new Set(ids.filter(Boolean))];
  if (!unique.length) return new Map();
  const users = await User.findAll({ where: { id: unique }, attributes: ["id", "fullName", "email"] });
  return new Map(users.map((u) => [u.id, { id: u.id, name: u.fullName, email: u.email }]));
}

/**
 * Each account's devices that sent anything in the span: how much, the runs
 * and how many reached the OTP step, errors, the app version and clock gap of
 * its last upload, events it says it lost, and uploads turned away — with the
 * note staff keep on the device.
 */
async function devices(query) {
  const scope = scopeOf(query);
  const [counted, uploaded, last, signedIn, lastSignIn] = await Promise.all([
    select(
      `SELECT user_id, platform, device_id, SUM(events) AS events, MAX(day) AS last_day,
              SUM(CASE WHEN type = 'app.open' THEN events ELSE 0 END) AS opens,
              SUM(CASE WHEN type = 'run.end' THEN events ELSE 0 END) AS runs,
              SUM(CASE WHEN type = 'run.end' AND detail = 'otp' THEN events ELSE 0 END) AS otp,
              SUM(CASE WHEN type = 'error' THEN events ELSE 0 END) AS errors
         FROM usage_days WHERE ${DAYS}${narrowed(scope)} GROUP BY user_id, platform, device_id`,
      scope
    ),
    select(
      `SELECT user_id, platform, device_id, COUNT(*) AS uploads, SUM(status <> 200) AS refused, SUM(dropped) AS dropped,
              MAX(received_at) AS last_upload
         FROM usage_uploads WHERE received_at >= :start AND received_at < :end${narrowed(scope)}
        GROUP BY user_id, platform, device_id`,
      scope
    ),
    select(
      `SELECT u.user_id, u.platform, u.device_id, u.app_version, u.skew_ms, u.client FROM usage_uploads u
         JOIN (SELECT MAX(id) AS id FROM usage_uploads WHERE status = 200${narrowed(scope)} GROUP BY user_id, platform, device_id) newest
           ON newest.id = u.id`,
      scope
    ),
    select(
      `SELECT user_id, platform, device_id, SUM(attempts) AS logins,
              SUM(CASE WHEN outcome <> 'ok' THEN attempts ELSE 0 END) AS failed, MAX(day) AS last_day
         FROM usage_login_days WHERE ${DAYS} AND user_id <> 0${narrowed(scope)} GROUP BY user_id, platform, device_id`,
      scope
    ),
    select(
      `SELECT user_id, platform, device_id, MAX(at) AS last_at FROM usage_logins
        WHERE at >= :start AND at < :end AND user_id IS NOT NULL${narrowed(scope)} GROUP BY user_id, platform, device_id`,
      scope
    ),
  ]);

  const rows = new Map();
  const rowOf = (r) => {
    const key = `${r.user_id}:${r.platform}:${r.device_id}`;
    if (!rows.has(key)) rows.set(key, { userId: r.user_id, platform: r.platform, deviceId: r.device_id });
    return rows.get(key);
  };
  for (const r of counted) {
    Object.assign(rowOf(r), {
      events: n(r.events),
      opens: n(r.opens),
      runs: n(r.runs),
      otp: n(r.otp),
      errors: n(r.errors),
      lastDay: dayText(r.last_day),
    });
  }
  for (const r of uploaded) {
    Object.assign(rowOf(r), { uploads: n(r.uploads), refused: n(r.refused), dropped: n(r.dropped), lastUploadAt: iso(r.last_upload) });
  }
  for (const r of signedIn) {
    const row = rowOf(r);
    Object.assign(row, { logins: n(r.logins), loginsFailed: n(r.failed) });
    if (!row.lastDay || dayText(r.last_day) > row.lastDay) row.lastDay = dayText(r.last_day);
  }
  for (const r of lastSignIn) {
    if (rows.has(`${r.user_id}:${r.platform}:${r.device_id}`)) rowOf(r).lastLoginAt = iso(r.last_at);
  }
  for (const r of last) {
    if (rows.has(`${r.user_id}:${r.platform}:${r.device_id}`)) {
      Object.assign(rowOf(r), { appVersion: r.app_version, skewMs: r.skew_ms === null ? null : n(r.skew_ms), client: json(r.client) });
    }
  }

  const list = [...rows.values()];
  const people = await namesOf(list.map((r) => r.userId));
  const notes = list.length
    ? await sequelize.query(
        `SELECT d.user_id, p.value AS platform, d.device_id, d.note, d.is_blocked FROM user_devices d
           JOIN subscription_platforms p ON p.id = d.platform_id WHERE d.user_id IN (:ids)`,
        { replacements: { ids: [...new Set(list.map((r) => r.userId))] }, type: QueryTypes.SELECT }
      )
    : [];
  const noteOf = new Map(notes.map((d) => [`${d.user_id}:${d.platform}:${d.device_id}`, d]));

  return {
    range: { from: scope.from, to: scope.to },
    devices: list
      .map((r) => {
        const device = noteOf.get(`${r.userId}:${r.platform}:${r.deviceId}`);
        return {
          user: people.get(r.userId) || { id: r.userId, name: null, email: null },
          platform: r.platform,
          deviceId: r.deviceId,
          note: device?.note || null,
          isBlocked: Boolean(device?.is_blocked),
          events: r.events || 0,
          opens: r.opens || 0,
          runs: r.runs || 0,
          otp: r.otp || 0,
          errors: r.errors || 0,
          lastDay: r.lastDay || null,
          uploads: r.uploads || 0,
          refused: r.refused || 0,
          dropped: r.dropped || 0,
          lastUploadAt: r.lastUploadAt || null,
          logins: r.logins || 0,
          loginsFailed: r.loginsFailed || 0,
          lastLoginAt: r.lastLoginAt || null,
          appVersion: r.appVersion || null,
          skewMs: r.skewMs ?? null,
          client: r.client || null,
        };
      })
      .sort((a, b) => latestOf(b).localeCompare(latestOf(a)) || b.events - a.events),
  };
}

/** A device's latest sign of life: an upload, a sign-in, or the day of either. */
const latestOf = (r) => [r.lastUploadAt, r.lastLoginAt, r.lastDay].filter(Boolean).sort().pop() || "";

const journeyOut = (r) => ({ from: r.fromStation, to: r.toStation, date: r.journeyDate, train: r.train, cls: r.classCode });

function runOut(run, people, { detail = false } = {}) {
  return {
    id: run.id,
    user: people.get(run.userId) || { id: run.userId, name: null, email: null },
    platform: run.platform,
    deviceId: run.deviceId,
    runId: run.runId,
    appVersion: run.appVersion,
    win: run.win,
    acct: run.acct,
    journey: journeyOut(run),
    seatsWanted: run.seatsWanted,
    method: run.method,
    armed: run.armed,
    bookAt: run.bookAt,
    startedAt: run.startedAt,
    endedAt: run.endedAt,
    outcome: run.outcome,
    reason: run.reason,
    phase: run.phase,
    held: run.held,
    need: run.need,
    attempts: run.attempts,
    totalMs: run.totalMs,
    bookMs: run.bookMs,
    afterOpenMs: run.afterOpenMs,
    toOtpMs: run.toOtpMs,
    purchasedAt: run.purchasedAt,
    fare: run.fare === null ? null : Number(run.fare),
    ...(detail ? { detail: run.detail } : {}),
  };
}

const OUTCOMES = new Set(["otp", "held", "failed", "stopped", "abandoned"]);

/** Booking runs in the span, newest first, a page at a time; `outcome` narrows to one ending. */
async function runs(query) {
  const scope = scopeOf(query);
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(query.limit, 10) || 25));
  const outcome = OUTCOMES.has(query.outcome) ? query.outcome : null;
  const where = `${RUN_TIME}${narrowed(scope)}${outcome ? " AND outcome = :outcome" : ""}`;
  const replacements = { ...scope, outcome, limit, offset: (page - 1) * limit };
  const [[{ total }], ids] = await Promise.all([
    select(`SELECT COUNT(*) AS total FROM usage_runs WHERE ${where}`, replacements),
    select(`SELECT id FROM usage_runs WHERE ${where} ORDER BY COALESCE(ended_at, started_at) DESC, id DESC LIMIT :limit OFFSET :offset`, replacements),
  ]);
  const found = ids.length ? await UsageRun.findAll({ where: { id: ids.map((r) => r.id) } }) : [];
  const order = new Map(ids.map((r, i) => [String(r.id), i]));
  found.sort((a, b) => order.get(String(a.id)) - order.get(String(b.id)));
  const people = await namesOf(found.map((r) => r.userId));
  return {
    range: { from: scope.from, to: scope.to },
    runs: found.map((r) => runOut(r, people)),
    pagination: { page, limit, total: n(total), pages: Math.ceil(n(total) / limit) },
  };
}

const eventOut = (e) => ({
  id: e.id,
  eventId: e.eventId,
  type: e.type,
  at: e.at,
  atDevice: e.atDevice,
  seq: e.seq === null ? null : Number(e.seq),
  appVersion: e.appVersion,
  session: e.session,
  win: e.win,
  acct: e.acct,
  runId: e.runId,
  scanId: e.scanId,
  outcome: e.outcome,
  journey: journeyOut(e),
  data: e.data,
});

/** One booking run, with everything the app sent about it, step by step — while its events are kept. */
async function run(id) {
  const found = await UsageRun.findByPk(id);
  if (!found) throw ApiError.notFound("No such booking run");
  const events = await UsageEvent.findAll({
    where: { userId: found.userId, platform: found.platform, deviceId: found.deviceId, runId: found.runId },
    order: [["at", "ASC"], ["seq", "ASC"]],
    limit: 500,
  });
  return {
    run: runOut(found, await namesOf([found.userId]), { detail: true }),
    events: events.map(eventOut),
    keepDays: settings.get("usage.keep_days"),
  };
}

/** One account's events (or one device's), newest first, a page at a time — `type` narrows to one kind. */
async function events(query) {
  const scope = scopeOf(query);
  if (!scope.userId) throw ApiError.badRequest("Name the account: userId");
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const limit = Math.min(200, Math.max(1, Number.parseInt(query.limit, 10) || 50));
  const type = typeof query.type === "string" && /^[a-z0-9.-]{1,40}$/.test(query.type) ? query.type : null;
  const where = `at >= :start AND at < :end${narrowed(scope)}${type ? " AND type = :type" : ""}`;
  const replacements = { ...scope, type, limit, offset: (page - 1) * limit };
  const [[{ total }], ids, types] = await Promise.all([
    select(`SELECT COUNT(*) AS total FROM usage_events WHERE ${where}`, replacements),
    select(`SELECT id FROM usage_events WHERE ${where} ORDER BY at DESC, seq DESC LIMIT :limit OFFSET :offset`, replacements),
    select(`SELECT type, COUNT(*) AS events FROM usage_events WHERE at >= :start AND at < :end${narrowed(scope)} GROUP BY type ORDER BY events DESC`, replacements),
  ]);
  const found = ids.length ? await UsageEvent.findAll({ where: { id: ids.map((r) => r.id) } }) : [];
  const order = new Map(ids.map((r, i) => [String(r.id), i]));
  found.sort((a, b) => order.get(String(a.id)) - order.get(String(b.id)));
  return {
    range: { from: scope.from, to: scope.to },
    keepDays: settings.get("usage.keep_days"),
    user: (await namesOf([scope.userId])).get(scope.userId) || null,
    types: types.map((t) => ({ type: t.type, events: n(t.events) })),
    events: found.map(eventOut),
    pagination: { page, limit, total: n(total), pages: Math.ceil(n(total) / limit) },
  };
}

/**
 * Accounts that could be picked to be recorded — anyone who has held a
 * subscription — matching a name or email, with whether each is picked.
 */
async function candidates(search = "") {
  const like = `%${String(search).trim().slice(0, 100).replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const rows = await sequelize.query(
    `SELECT u.id, u.full_name AS name, u.email, (a.user_id IS NOT NULL) AS picked FROM users u
       LEFT JOIN usage_accounts a ON a.user_id = u.id
      WHERE u.id IN (SELECT user_id FROM user_subscriptions WHERE starts_at IS NOT NULL)
        AND (u.full_name LIKE :like OR u.email LIKE :like)
      ORDER BY u.full_name LIMIT 20`,
    { replacements: { like }, type: QueryTypes.SELECT }
  );
  return { accounts: rows.map((r) => ({ id: r.id, name: r.name, email: r.email, picked: Boolean(Number(r.picked)) })) };
}

module.exports = { scopeOf, overview, devices, runs, run, events, candidates };
