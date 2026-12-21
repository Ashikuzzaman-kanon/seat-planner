const test = require("node:test");
const assert = require("node:assert/strict");

const { OUTCOME, VIA, passed, markRefusal, outcomeOfRefusal, outcomeOfAnswer } = require("../../src/utils/usageLogins");
const { REASON } = require("../../src/utils/subscriptionDevices");

/**
 * Sign-ins from the tool, counted: how a check call's answer, or its refusal,
 * becomes one outcome.
 */

test("only being let in counts as passed", () => {
  assert.equal(passed(OUTCOME.OK), true);
  for (const outcome of Object.values(OUTCOME).filter((o) => o !== OUTCOME.OK)) assert.equal(passed(outcome), false, outcome);
  assert.deepEqual(Object.values(VIA).sort(), ["password", "token"]);
});

test("a refusal is marked on the error it throws, with the account and device when known", () => {
  const error = new Error("Invalid credentials");
  assert.equal(markRefusal(error, OUTCOME.WRONG_PASSWORD, 7), error);
  assert.deepEqual(error.signIn, { code: "wrong_password", userId: 7 });
  const device = { deviceId: "abc12345", platform: "windows" };
  assert.deepEqual(markRefusal(new Error(), OUTCOME.RESTRICTED, 7, device).signIn, { code: "restricted", userId: 7, sent: device });
});

test("a marked refusal is counted; any other error is not", () => {
  assert.deepEqual(outcomeOfRefusal(markRefusal(new Error(), OUTCOME.NO_ACCOUNT)), { outcome: "no_account", userId: null });
  assert.deepEqual(outcomeOfRefusal(markRefusal(new Error(), OUTCOME.PAUSED, 3)), { outcome: "paused", userId: 3 });
  assert.equal(outcomeOfRefusal(new Error("the database went away")), null);
  assert.equal(outcomeOfRefusal(null), null);
  assert.equal(outcomeOfRefusal({ signIn: { code: "made-up" } }), null);
  // Let in, or not let in, is an answer — never a refusal.
  assert.equal(outcomeOfRefusal({ signIn: { code: OUTCOME.OK } }), null);
  assert.equal(outcomeOfRefusal({ signIn: { code: OUTCOME.NOT_LET_IN } }), null);
});

test("an answer lets in when any subscription is valid on the device", () => {
  assert.deepEqual(outcomeOfAnswer([{ code: "a", valid: false }, { code: "b", valid: true }], null), { outcome: "ok", detail: "" });
});

test("otherwise not let in, with why — none running when nothing else is said", () => {
  assert.deepEqual(outcomeOfAnswer([{ code: "a", valid: false }], REASON.LIMIT_REACHED), { outcome: "not_let_in", detail: "limit_reached" });
  assert.deepEqual(outcomeOfAnswer([{ code: "a", valid: false }], null), { outcome: "not_let_in", detail: "no_subscription" });
  assert.deepEqual(outcomeOfAnswer([], undefined), { outcome: "not_let_in", detail: "no_subscription" });
  assert.equal(outcomeOfAnswer(null, "x".repeat(50)).detail.length, 32);
});
