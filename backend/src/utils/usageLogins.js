/**
 * Sign-ins from the tool, counted: how a call to POST /subscriptions/check
 * was answered, as one outcome. Pure — services/usageLoginService stores it.
 *
 * Passed is `ok` alone: signed in, and let in on the device by at least one
 * subscription. Everything else failed — `not_let_in` with the right
 * password (or a good saved sign-in) but nothing valid here, and the rest
 * before that.
 */
const { REASON } = require("./subscriptionDevices");

const OUTCOME = Object.freeze({
  /** Signed in, and a subscription is valid on this device. */
  OK: "ok",
  /** Signed in, but nothing valid here — `detail` says why (a device REASON). */
  NOT_LET_IN: "not_let_in",
  WRONG_PASSWORD: "wrong_password",
  /** The email typed matched no account. */
  NO_ACCOUNT: "no_account",
  /** Too many wrong passwords in a row: the account takes none for a while. */
  PAUSED: "paused",
  RESTRICTED: "restricted",
  /** The account's email was never verified. */
  UNVERIFIED: "unverified",
  /** The app's saved sign-in ran out, was replaced, or was never one. */
  TOKEN_INVALID: "token_invalid",
  /** The app sent something that is not a version number. */
  BAD_VERSION: "bad_version",
});

const KNOWN = new Set(Object.values(OUTCOME));
const VIA = Object.freeze({ PASSWORD: "password", TOKEN: "token" });

const passed = (outcome) => outcome === OUTCOME.OK;

/**
 * Mark an error as a refused sign-in, for the counting: `code` an OUTCOME,
 * `userId` the account when one is known, `sent` the device when it is known
 * better than the call said (a saved sign-in names its own). Returns the
 * error, to throw.
 */
function markRefusal(error, code, userId = null, sent = null) {
  error.signIn = { code, userId, ...(sent ? { sent } : {}) };
  return error;
}

/**
 * How a refused check is counted: `{ outcome, userId }` — or null for an
 * error that is not a refusal (a fault of the server's, not counted).
 */
function outcomeOfRefusal(error) {
  const known = error?.signIn;
  if (!known || !KNOWN.has(known.code) || known.code === OUTCOME.OK || known.code === OUTCOME.NOT_LET_IN) return null;
  return { outcome: known.code, userId: known.userId ?? null };
}

/**
 * A signed-in account's answer: let in when any subscription is valid on the
 * device, otherwise not, with why — the device's reason, else none running.
 */
function outcomeOfAnswer(answer, reason) {
  if ((answer || []).some((a) => a.valid)) return { outcome: OUTCOME.OK, detail: "" };
  return { outcome: OUTCOME.NOT_LET_IN, detail: String(reason || REASON.NO_SUBSCRIPTION).slice(0, 32) };
}

module.exports = { OUTCOME, VIA, passed, markRefusal, outcomeOfRefusal, outcomeOfAnswer };
