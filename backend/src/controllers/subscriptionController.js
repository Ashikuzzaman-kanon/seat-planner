const asyncHandler = require("../utils/asyncHandler");
const { PERMISSIONS } = require("../constants/permissions");
const subscriptions = require("../services/subscriptionService");
const devices = require("../services/deviceService");
const auth = require("../services/authService");
const versions = require("../services/appVersionService");
const feed = require("../services/seatPlanFeedService");
const appTokens = require("../services/appTokenService");
const notices = require("../services/appNoticeService");
const usage = require("../services/usageService");
const usageReport = require("../services/usageReportService");
const logins = require("../services/usageLoginService");
const { VIA } = require("../utils/usageLogins");
const audit = require("../services/auditService");
const { AUDIT_ACTIONS } = require("../constants/auditActions");

const can = (req, permission) => req.permissions.has(permission);
const reviewer = (req) => can(req, PERMISSIONS.SUBSCRIPTION_APPROVE);
/** Whoever manages or approves sees every subscription, with its numbers. */
const staff = (req) => reviewer(req) || can(req, PERMISSIONS.SUBSCRIPTION_MANAGE);
const actor = (req) => ({ id: req.user.id, fullName: req.user.fullName, email: req.user.email });

/**
 * Whether an email and password hold valid subscriptions on the device the
 * call came from — for a caller outside the app, which has no session and
 * wants none.
 *
 * The answer names the account and says yes or no for every subscription
 * there is; no dates, and no reason for a no — except a subscription that
 * turns the app's version away, which says so on its entry. The password is
 * checked exactly as sign-in checks it, the pause after wrong ones included
 * (authService `checkCredentials`). `deviceId` and `platform` are
 * deliberately not validated here: a missing or malformed one is not a 400
 * that explains itself, it is `valid: false` like any other device that is
 * not let in.
 *
 * Every call leaves an entry in the audit log, with the device it said it
 * came from: `auth.login_failed` when the password was not taken, and
 * `subscription.check` with what was answered when it was.
 */
/**
 * Who is calling an outside route, and from which device.
 *
 * With `Authorization: Bearer <token>` from an earlier check, the token says
 * who and which device; otherwise the email and password do, and the device is
 * what the call names. Either way, a version that is not one at all is the
 * calling app's mistake, refused for the whole call before anything else
 * (appVersionService `gate`); each subscription's own version rules come
 * later, with its answer.
 */
async function signedIn(req, { purpose, action }) {
  const bearer = appTokens.bearerOf(req);
  if (bearer) {
    let found;
    try {
      found = await appTokens.resolve(bearer);
    } catch (err) {
      // Every call is on record, a token that no longer works included.
      await audit.record({
        action,
        actor: { id: null, email: null },
        entity: { type: "user", id: null, label: null },
        after: { via: "token", reason: err.statusCode === 403 ? "account_restricted" : "token_not_valid" },
        outcome: "failure",
        message: `${purpose} refused: the app's sign-in token ${err.statusCode === 403 ? "belongs to a restricted account" : "is not valid any more"}`,
      });
      throw err;
    }
    const sent = { ...found.device, version: req.body.version, via: "token" };
    try {
      sent.version = await versions.gate(sent, { email: found.user.email, action });
    } catch (err) {
      // The token said who and from where: the refusal is counted against them.
      if (err.signIn) Object.assign(err.signIn, { userId: found.user.id, sent });
      throw err;
    }
    return { user: found.user, sent, viaToken: true };
  }

  const sent = { deviceId: req.body.deviceId, platform: req.body.platform, version: req.body.version, via: "password" };
  sent.version = await versions.gate(sent, { email: req.body.email, action });
  const user = await auth.checkCredentials(req.body, { purpose, detail: devices.asRecorded(sent) });
  return { user, sent, viaToken: false };
}

/**
 * Each call is also counted as a sign-in from the tool, let in or not and why
 * (usageLoginService) — for the Usage tab, whatever the recording setting.
 */
const check = asyncHandler(async (req, res) => {
  const via = appTokens.bearerOf(req) ? VIA.TOKEN : VIA.PASSWORD;
  let signed;
  try {
    signed = await signedIn(req, { purpose: "subscription check", action: AUDIT_ACTIONS.SUBSCRIPTION_CHECK });
  } catch (error) {
    await logins.refused({ error, via, sent: error.signIn?.sent || req.body, email: req.body?.email });
    throw error;
  }
  const { user, sent, viaToken } = signed;
  const validity = await subscriptions.validityWithReason(user, sent);
  await logins.answered({ user, via, sent, answer: validity.answer, reason: validity.reason });
  const answer = {
    user: { name: user.fullName, email: user.email },
    subscriptions: validity.answer,
    // Whether the app records its usage, and how it sends it — the server's choice alone.
    usage: await usage.blockFor(user),
  };
  // Signed in with the password from a named device: a token for next time.
  if (!viaToken) {
    const issued = await appTokens.issue(user, sent);
    if (issued) Object.assign(answer, { token: issued.token, tokenExpiresAt: issued.expiresAt });
  }
  res.set("Cache-Control", "no-store");
  res.json(answer);
});

/**
 * A train's seat plans — all of them, one class (`class`), or one coach
 * (`coach`) — for an app signed in as a subscriber whose subscription
 * includes seat plans. The same sign-in, device and version rules as `check`
 * (seatPlanFeedService).
 */
const seatPlans = asyncHandler(async (req, res) => {
  const { user, sent } = await signedIn(req, { purpose: "seat plans", action: AUDIT_ACTIONS.SUBSCRIPTION_SEAT_PLANS });
  const answer = await feed.forSubscriber(user, sent, { train: req.body.train, className: req.body.class, coach: req.body.coach });
  res.set("Cache-Control", "no-store");
  res.json(answer);
});

/**
 * A batch of what a subscriber's app did, signed in with the app's token —
 * stored when the account is recorded (usageService `receive`).
 */
const usageUpload = asyncHandler(async (req, res) => {
  const bytes = Number.parseInt(req.get("content-length"), 10);
  const answer = await usage.receive({ bearer: appTokens.bearerOf(req), body: req.body, bytes: Number.isNaN(bytes) ? null : bytes });
  res.set("Cache-Control", "no-store");
  res.json(answer);
});

/* ---------------- Whose app usage is recorded ---------------- */

const usageRecording = asyncHandler(async (_req, res) => {
  res.json(await usage.recording());
});

const setUsageRecording = asyncHandler(async (req, res) => {
  res.json(await usage.setMode(req.body.mode, actor(req)));
});

const addUsageAccount = asyncHandler(async (req, res) => {
  res.status(201).json(await usage.addAccount(req.body.userId, actor(req)));
});

const removeUsageAccount = asyncHandler(async (req, res) => {
  res.json(await usage.removeAccount(req.params.userId));
});

const usageCandidates = asyncHandler(async (req, res) => {
  res.json(await usageReport.candidates(req.query.search));
});

/* ---------------- The Usage tab ---------------- */

const usageOverview = asyncHandler(async (req, res) => {
  res.json(await usageReport.overview(req.query));
});

const usageDevices = asyncHandler(async (req, res) => {
  res.json(await usageReport.devices(req.query));
});

const usageRuns = asyncHandler(async (req, res) => {
  res.json(await usageReport.runs(req.query));
});

const usageRun = asyncHandler(async (req, res) => {
  res.json(await usageReport.run(req.params.id));
});

const usageEvents = asyncHandler(async (req, res) => {
  res.json(await usageReport.events(req.query));
});

// Whoever sets version rules picks from every subscription too, closed ones included.
const list = asyncHandler(async (req, res) => {
  res.json(await subscriptions.list(req.user.id, { staff: staff(req) || can(req, PERMISSIONS.SUBSCRIPTION_VERSIONS) }));
});

const mine = asyncHandler(async (req, res) => {
  res.json(await subscriptions.mine(req.user.id));
});

const create = asyncHandler(async (req, res) => {
  res.status(201).json({ subscription: await subscriptions.create(req.body, actor(req)) });
});

const update = asyncHandler(async (req, res) => {
  res.json({ subscription: await subscriptions.update(req.params.id, req.body, actor(req)) });
});

const remove = asyncHandler(async (req, res) => {
  res.json(await subscriptions.remove(req.params.id));
});

const request = asyncHandler(async (req, res) => {
  res.status(201).json({ subscription: await subscriptions.request(req.params.id, req.user, req.body?.devices) });
});

const members = asyncHandler(async (req, res) => {
  res.json(
    await subscriptions.members({
      status: req.query.status,
      subscriptionId: req.query.subscriptionId,
      search: req.query.search,
      page: Number(req.query.page) || 1,
      limit: Number(req.query.limit) || 25,
    })
  );
});

const pendingCount = asyncHandler(async (_req, res) => {
  res.json(await subscriptions.pendingCount());
});

const approve = asyncHandler(async (req, res) => {
  res.json({ subscription: await subscriptions.approve(req.params.id, req.body, actor(req)) });
});

const decline = asyncHandler(async (req, res) => {
  res.json({ subscription: await subscriptions.decline(req.params.id, req.body, actor(req)) });
});

const cancel = asyncHandler(async (req, res) => {
  res.json({
    subscription: await subscriptions.cancel(req.params.id, req.body, actor(req), { staff: reviewer(req) }),
  });
});

const amend = asyncHandler(async (req, res) => {
  res.json({ subscription: await subscriptions.amend(req.params.id, req.body, actor(req)) });
});

/** One that ended — cancelled, run out or declined — continued for a new period. */
const resume = asyncHandler(async (req, res) => {
  res.json({ subscription: await subscriptions.resume(req.params.id, req.body, actor(req)) });
});

/* ---------------- Platforms ---------------- */

const platforms = asyncHandler(async (req, res) => {
  res.json(await devices.platforms({ staff: staff(req) }));
});

const createPlatform = asyncHandler(async (req, res) => {
  res.status(201).json({ platform: await devices.createPlatform(req.body, actor(req)) });
});

const updatePlatform = asyncHandler(async (req, res) => {
  res.json({ platform: await devices.updatePlatform(req.params.id, req.body) });
});

const removePlatform = asyncHandler(async (req, res) => {
  res.json(await devices.removePlatform(req.params.id));
});

/* ---------------- Devices ---------------- */

/** The caller's own devices: to look at, not to change. */
const myDevices = asyncHandler(async (req, res) => {
  res.json(await devices.devicesOf(req.user.id));
});

const userDevices = asyncHandler(async (req, res) => {
  res.json(await devices.devicesOfUser(req.params.userId));
});

const updateDevice = asyncHandler(async (req, res) => {
  res.json({ device: await devices.updateDevice(req.params.id, req.body) });
});

const removeDevice = asyncHandler(async (req, res) => {
  res.json(await devices.removeDevice(req.params.id));
});

/* ---------------- App versions ---------------- */

const versionPolicies = asyncHandler(async (req, res) => {
  res.json(await versions.policies(req.params.id));
});

const setVersionPolicy = asyncHandler(async (req, res) => {
  res.json({ policy: await versions.setPolicy(req.params.id, req.params.platformId, req.body) });
});

const blockVersion = asyncHandler(async (req, res) => {
  res.status(201).json({ blocked: await versions.block(req.params.id, req.params.platformId, req.body, actor(req)) });
});

const setAppLink = asyncHandler(async (req, res) => {
  res.json(await versions.setAppLink(req.params.id, req.body.appUrl));
});

const sendNotice = asyncHandler(async (req, res) => {
  res.status(201).json({ notice: await notices.send(req.params.id, req.params.platformId, req.body, actor(req)) });
});

const unblockVersion = asyncHandler(async (req, res) => {
  res.json(await versions.unblock(req.params.id, req.params.platformId, req.params.blockedId));
});

module.exports = {
  check,
  seatPlans,
  usageUpload,
  usageRecording,
  setUsageRecording,
  addUsageAccount,
  removeUsageAccount,
  usageCandidates,
  usageOverview,
  usageDevices,
  usageRuns,
  usageRun,
  usageEvents,
  list,
  mine,
  create,
  update,
  remove,
  request,
  members,
  pendingCount,
  approve,
  decline,
  cancel,
  amend,
  resume,
  platforms,
  createPlatform,
  updatePlatform,
  removePlatform,
  myDevices,
  userDevices,
  updateDevice,
  removeDevice,
  versionPolicies,
  setVersionPolicy,
  blockVersion,
  unblockVersion,
  setAppLink,
  sendNotice,
};
