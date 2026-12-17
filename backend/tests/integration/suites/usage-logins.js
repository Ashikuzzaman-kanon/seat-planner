// Sign-ins from the tool, on the Usage tab: every call to the check is
// counted as it is answered — let in, signed in but not let in (and why),
// or refused (wrong password, no such account, paused, restricted, email not
// verified, a saved sign-in that no longer works, a version that is not one)
// — by password or by the app's saved sign-in, whoever made it and whatever
// the recording setting. The check's own answer does not change.
const BACKEND = require("path").resolve(__dirname, "../../..");
const bcrypt = require(`${BACKEND}/node_modules/bcryptjs`);
const { User, UsageLogin, UsageLoginDay } = require(`${BACKEND}/src/models`);
const usageService = require(`${BACKEND}/src/services/usageService`);
const { todayInDhaka } = require(`${BACKEND}/src/utils/dhakaTime`);

const BASE = process.env.API_BASE;
const PASSWORD = "UnitTest123!";
const STAMP = Date.now().toString(36);
const EMAIL = `unittest-logins-${STAMP}@example.com`;
const NOBODY = `nobody-${STAMP}@example.com`;
const D1 = `logins-${STAMP}-one`;
const D2 = `logins-${STAMP}-two`;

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
const say = (r) => `${r.status} ${JSON.stringify(r.body).slice(0, 300)}`;
const login = async (email) => (await call("POST", "/auth/login", { body: { email, password: PASSWORD } })).body?.accessToken;
const signIn = (fields = {}) =>
  call("POST", "/subscriptions/check", { body: { email: EMAIL, password: PASSWORD, deviceId: D1, platform: "windows", version: "1.8.5", ...fields } });
const withToken = (token, body = { version: "1.8.5" }) => call("POST", "/subscriptions/check", { token, body });

(async () => {
  const st = await login("unittest-super1@example.com");
  const user = await User.create({ fullName: "Login Stats Person", email: EMAIL, passwordHash: await bcrypt.hash(PASSWORD, 10), isVerified: true });
  const ut = await login(EMAIL);
  const before = (await call("GET", "/subscriptions/usage/recording", { token: st })).body.mode;
  await call("PUT", "/subscriptions/usage/recording", { token: st, body: { mode: "off" } });

  const made = (await call("POST", "/subscriptions", { token: st, body: { name: `Login Stats ${STAMP}` } })).body.subscription;
  const asked = (await call("POST", `/subscriptions/${made.id}/requests`, { token: ut, body: { devices: { windows: 1 } } })).body.subscription;
  await call("POST", `/subscriptions/members/${asked.id}/approve`, { token: st, body: { days: 30 } });

  console.log("\n== every way a sign-in goes, counted ==");
  const ok = await signIn();
  check("let in with the password — and the answer is as it was", ok.status === 200 && ok.body.subscriptions.some((s) => s.valid) && Boolean(ok.body.token),
    say(ok));
  check("the answer names nothing new", Object.keys(ok.body).sort().join(",") === "subscriptions,token,tokenExpiresAt,usage,user", Object.keys(ok.body).join(","));
  const token = ok.body.token;
  check("let in with the saved sign-in", (await withToken(token)).status === 200);
  check("a version that is not one, with the saved sign-in", (await withToken(token, { version: "abc" })).status === 400);
  check("wrong password", (await signIn({ password: "Wrong-password-1" })).status === 401);
  check("no account with that email", (await signIn({ email: NOBODY })).status === 401);
  check("a version that is not one, with the password", (await signIn({ email: NOBODY, version: "not.a.version!" })).status === 400);
  check("a saved sign-in that never was one", (await withToken("spa_not-a-real-token")).status === 401);
  const second = await signIn({ deviceId: D2 });
  check("signed in, but the one place is taken: not let in", second.status === 200 && second.body.subscriptions.every((s) => !s.valid), say(second));

  await user.update({ lockedUntil: new Date(Date.now() + 10 * 60_000) });
  check("paused after wrong passwords", (await signIn()).status === 429);
  await user.update({ lockedUntil: null, failedSignIns: 0 });
  await user.update({ restrictedAt: new Date() });
  check("restricted, by password", (await signIn()).status === 403);
  check("restricted, by the saved sign-in", (await withToken(token)).status === 403);
  await user.update({ restrictedAt: null, isVerified: false });
  check("email not verified", (await signIn()).status === 403);
  await user.update({ isVerified: true });

  console.log("\n== whatever the recording setting ==");
  const stored = await UsageLogin.findAll({ where: { userId: user.id }, order: [["id", "ASC"]] });
  check("each of the account's attempts is kept, though nobody is recorded", stored.length === 9, String(stored.length));
  check("with how it came in", stored.filter((s) => s.via === "token").length === 3 && stored.filter((s) => s.via === "password").length === 6);
  check("a saved sign-in names its own device, refused or not", stored.filter((s) => s.via === "token").every((s) => s.deviceId === D1 && s.platform === "windows"));
  check("and the device and version it named", stored[0].deviceId === D1 && stored[0].platform === "windows" && stored[0].appVersion === "1.8.5");
  check("but never an email for an account it knows", stored.every((s) => s.email === null));
  const strangers = await UsageLogin.findAll({ where: { email: NOBODY } });
  check("no account: the email typed is kept instead", strangers.length === 2 && strangers.every((s) => s.userId === null && s.outcome !== "ok"),
    JSON.stringify(strangers.map((s) => s.outcome)));
  check("a version that is not one keeps what was sent", strangers.some((s) => s.outcome === "bad_version" && s.appVersion === "not.a.version!"));
  const days = await UsageLoginDay.findAll({ where: { userId: user.id, day: todayInDhaka() } });
  check("the day's counts add up", days.reduce((sum, d) => sum + d.attempts, 0) === 9, JSON.stringify(days.map((d) => [d.outcome, d.attempts])));

  console.log("\n== on the Usage tab ==");
  const o = (await call("GET", `/subscriptions/usage/overview?userId=${user.id}`, { token: st })).body;
  check("two let in, seven not", o.logins.passed === 2 && o.logins.failed === 7, JSON.stringify(o.logins).slice(0, 300));
  const outcome = (name, via, detail = null) => o.logins.outcomes.find((x) => x.outcome === name && x.via === via && x.detail === detail)?.attempts;
  check("by outcome and way in",
    outcome("ok", "password") === 1 && outcome("ok", "token") === 1 && outcome("wrong_password", "password") === 1 &&
      outcome("bad_version", "token") === 1 && outcome("restricted", "password") === 1 && outcome("restricted", "token") === 1 &&
      outcome("paused", "password") === 1 && outcome("unverified", "password") === 1,
    JSON.stringify(o.logins.outcomes));
  check("not let in, with why", outcome("not_let_in", "password", "limit_reached") === 1, JSON.stringify(o.logins.outcomes));
  const today = o.days.points.find((p) => p.at === todayInDhaka());
  check("a count a day, and the failed among them", today.logins === 9 && today.loginsFailed === 7, JSON.stringify(today));
  check("the latest failures, newest first", o.logins.recentFailures.length === 7 && o.logins.recentFailures[0].outcome === "unverified",
    JSON.stringify(o.logins.recentFailures.map((f) => f.outcome)));
  check("each with its account", o.logins.recentFailures.every((f) => f.user?.id === user.id && f.user.email === EMAIL));

  const everyone = (await call("GET", "/subscriptions/usage/overview", { token: st })).body;
  const stranger = everyone.logins.recentFailures.find((f) => f.email === NOBODY);
  check("an email that matched no account is shown as typed", stranger && stranger.user === null, JSON.stringify(stranger));
  check("a saved sign-in that never was one: no account to name",
    everyone.logins.recentFailures.some((f) => f.outcome === "token_invalid" && f.user === null && f.via === "token"));
  const narrowed = (await call("GET", `/subscriptions/usage/overview?userId=${user.id}&deviceId=${D2}`, { token: st })).body;
  check("narrowed to a device", narrowed.logins.passed === 0 && narrowed.logins.failed === 1, JSON.stringify(narrowed.logins).slice(0, 200));
  const bySubscription = (await call("GET", `/subscriptions/usage/overview?subscriptionId=${made.id}`, { token: st })).body;
  check("narrowed to a subscription: its holders' sign-ins", bySubscription.logins.passed === 2 && bySubscription.logins.failed === 7);

  const devices = (await call("GET", `/subscriptions/usage/devices?userId=${user.id}`, { token: st })).body.devices;
  const one = devices.find((d) => d.deviceId === D1);
  const two = devices.find((d) => d.deviceId === D2);
  check("devices that only signed in are listed", devices.length === 2 && Boolean(one) && Boolean(two), JSON.stringify(devices.map((d) => d.deviceId)));
  check("with their sign-ins and the failed", one.logins === 8 && one.loginsFailed === 6 && two.logins === 1 && two.loginsFailed === 1,
    JSON.stringify([one.logins, one.loginsFailed, two.logins, two.loginsFailed]));
  check("and when they last signed in", Boolean(one.lastLoginAt) && one.events === 0 && one.uploads === 0);

  console.log("\n== kept, then cleared ==");
  await UsageLogin.create({ at: new Date(Date.now() - 40 * 86_400_000), userId: user.id, via: "password", platform: "windows", deviceId: D1, appVersion: "1.8.5", outcome: "ok" });
  const pruned = await usageService.prune();
  check("attempts past the days kept go", pruned.logins >= 1, JSON.stringify(pruned));
  check("the day counts stay", (await UsageLoginDay.count({ where: { userId: user.id } })) === days.length);
  check("today's attempts stay", (await UsageLogin.count({ where: { userId: user.id } })) === 9);

  await call("PUT", "/subscriptions/usage/recording", { token: st, body: { mode: before } });
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
