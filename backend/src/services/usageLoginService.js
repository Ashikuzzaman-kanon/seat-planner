const { Op } = require("sequelize");
const { sequelize, UsageLogin } = require("../models");
const { todayInDhaka } = require("../utils/dhakaTime");
const { cleanVersion } = require("../utils/appVersion");
const rules = require("../utils/subscriptionDevices");
const { OUTCOME, outcomeOfRefusal, outcomeOfAnswer } = require("../utils/usageLogins");

/**
 * Sign-ins from the tool: every call to POST /subscriptions/check, counted as
 * it is answered — whoever made it, whatever the recording setting, and with
 * nothing asked of the app. One row per attempt (usage_logins, kept
 * `usage.keep_days`) and a count per day (usage_login_days, kept for good).
 *
 * Counting never stands in the way of the answer: a failure here is logged
 * and the check goes on.
 */

/** What the call named, cut to fit: the platform, device and app version as sent. */
function named(sent = {}) {
  return {
    platform: rules.asSent(sent.platform, 40).toLowerCase(),
    deviceId: rules.asSent(sent.deviceId, 128),
    appVersion: (cleanVersion(sent.version) || rules.asSent(sent.version, 20)).slice(0, 20),
  };
}

/**
 * Count one attempt. `userId` when the account is known; otherwise `email`,
 * as typed, is kept on the attempt (never on the day's count).
 */
async function record({ userId = null, email = null, via, sent, outcome, detail = "" }, now = new Date()) {
  try {
    const { platform, deviceId, appVersion } = named(sent);
    const typed = userId ? null : String(email || "").toLowerCase().trim().slice(0, 254) || null;
    await UsageLogin.create({ at: now, userId, email: typed, via, platform, deviceId, appVersion, outcome, detail });
    await sequelize.query(
      `INSERT INTO usage_login_days (day, user_id, platform, device_id, app_version, via, outcome, detail, attempts, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, UTC_TIMESTAMP(), UTC_TIMESTAMP())
       ON DUPLICATE KEY UPDATE attempts = attempts + 1, updated_at = UTC_TIMESTAMP()`,
      { replacements: [todayInDhaka(now), userId || 0, platform, deviceId, appVersion, via, outcome, detail] }
    );
  } catch (err) {
    console.error(`[usage] sign-in not counted: ${err.message}`);
  }
}

/** A check that was answered: let in, or signed in but not let in, and why. */
function answered({ user, via, sent, answer, reason }, now) {
  return record({ userId: user.id, via, sent, ...outcomeOfAnswer(answer, reason) }, now);
}

/** A check that was refused before an answer. An error that is not a refusal is not counted. */
function refused({ error, via, sent, email }, now) {
  const known = outcomeOfRefusal(error);
  if (!known) return Promise.resolve();
  return record({ userId: known.userId, email, via, sent, outcome: known.outcome }, now);
}

/** Attempts older than `before`; their day counts stay. */
function prune(before) {
  return UsageLogin.destroy({ where: { at: { [Op.lt]: before } } });
}

module.exports = { OUTCOME, named, record, answered, refused, prune };
