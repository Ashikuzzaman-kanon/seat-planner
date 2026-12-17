// Subscriptions → Usage, the way staff meet it: the manager picks whose apps
// record, a subscriber's app sends what it did (as the app would, through the
// API), and the tab shows it — the figures, the chart, how runs ended, the
// device, its booking runs step by step and its events; narrowed to the one
// device. Sign-ins from the tool too — let in, a wrong password, an email with
// no account — counted whatever the recording setting. The admin role sees the figures without the choice of whom to
// record; a passenger sees no tab. At laptop and phone widths.
//
//   node usage-ui.js
//
// Needs the API and the web app running, with the unit-test accounts
// (npm run seed:unittestusers). Each run makes a subscription of its own and
// closes it at the end (it cannot be deleted once asked for), removes the
// device it used, and puts back whom the apps record. What the app sent stays,
// as an app's would: events go after `usage.keep_days`.
const path = require("path");
const config = require("./config");
const puppeteer = require("puppeteer-core");

const BASE = config.WEB;
const PAGE = `${BASE}/dashboard/subscriptions?tab=usage`;
const OUT = config.SHOTS;
const MANAGER = "unittest-super1@example.com";
const ADMIN = "unittest-admin@example.com";
const PASSENGER = "unittest-user@example.com";
const PASSWORD = "UnitTest123!";
const STAMP = Date.now().toString(36);
const NAME = `E2E Usage ${STAMP}`;
const DEVICE = `e2e-usage-${STAMP}`;
const NOBODY = `nobody-e2e-${STAMP}@example.com`;

let pass = 0, fail = 0;
const check = (label, ok, detail = "") => {
  ok ? pass++ : fail++;
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${label}${ok ? "" : `  -- ${detail}`}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(method, route, { token, body } = {}) {
  const res = await fetch(config.API + route, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  let json = null;
  try { json = await res.json(); } catch {}
  return { status: res.status, body: json };
}
const login = async (email) => (await api("POST", "/auth/login", { body: { email, password: PASSWORD } })).body;

async function waitFor(page, fn, arg, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const value = await page.evaluate(fn, arg);
    if (value) return value;
    await sleep(250);
  }
  return null;
}

async function signedIn(browser, email, viewport = { width: 1440, height: 900 }) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setViewport(viewport);
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle0" });
  await page.type("#email", email);
  await page.type("input[type=password]", PASSWORD);
  await Promise.all([page.waitForNavigation({ waitUntil: "networkidle0" }), page.click("button[type=submit]")]);
  return page;
}

const shot = (page, name) => page.screenshot({ path: path.join(OUT, `usage-${name}.png`), fullPage: true });
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
const figure = (page, label) =>
  page.evaluate(
    (l) => [...document.querySelectorAll(".au-figure")].find((f) => f.querySelector("span")?.innerText.trim().toUpperCase() === l.toUpperCase())?.innerText || "",
    label
  );
const clickText = (page, selector, text) =>
  page.evaluate(
    (s, t) => {
      const el = [...document.querySelectorAll(s)].find((e) => e.innerText.trim() === t);
      if (el) el.click();
      return Boolean(el);
    },
    selector,
    text
  );
/** The rows of the table under a heading. */
const rowsUnder = (page, heading) =>
  page.evaluate(
    (h) =>
      [...document.querySelectorAll(".au-table")]
        .find((s) => s.querySelector(".au-title")?.innerText.startsWith(h))
        ?.querySelectorAll("tbody tr:not(.p-datatable-emptymessage)").length ?? -1,
    heading
  );
const unlabelledIcons = (page) =>
  page.evaluate(() => [...document.querySelectorAll(".au button.p-button-icon-only")].filter((b) => !b.getAttribute("aria-label")).length);

let n = 0;
const uuid = () => (++n, require("crypto").randomUUID());
const journey = { from: "Dhaka", to: "Sylhet", date: "2026-12-20", train: "773", cls: "S_CHAIR", seats: 2 };
const event = (type, data, ago) => ({
  id: uuid(), type, at: Date.now() - ago, seq: n, v: "1.8.5", build: null, line: "main", session: "e2e00001", win: 1, acct: "…123", data,
});

(async () => {
  const staff = await login(MANAGER);
  const subscriber = await login(PASSENGER);
  const st = staff.accessToken;
  const before = (await api("GET", "/subscriptions/usage/recording", { token: st })).body;
  const wasPicked = before.accounts.some((a) => a.id === subscriber.user.id);

  // Leftovers of an earlier run that stopped half way.
  const removeDevices = async () => {
    const held = (await api("GET", `/subscriptions/users/${subscriber.user.id}/devices`, { token: st })).body?.devices || [];
    for (const d of held.filter((x) => x.deviceId.startsWith("e2e-usage-"))) await api("DELETE", `/subscriptions/devices/${d.id}`, { token: st });
  };
  const closeOurs = async () => {
    for (const status of ["active", "pending"]) {
      const left = (await api("GET", `/subscriptions/members?status=${status}&search=${encodeURIComponent(PASSENGER)}&limit=100`, { token: st })).body?.members || [];
      for (const m of left.filter((x) => x.subscription.name.startsWith("E2E Usage"))) {
        await api("POST", `/subscriptions/members/${m.id}/cancel`, { token: st, body: { reason: "Browser check finished" } });
      }
    }
  };
  await closeOurs();
  await removeDevices();
  if (wasPicked) await api("DELETE", `/subscriptions/usage/recording/accounts/${subscriber.user.id}`, { token: st });

  // A subscription the passenger holds on one Windows device, and the app's token from its check.
  const made = (await api("POST", "/subscriptions", { token: st, body: { name: NAME } })).body.subscription;
  const asked = (await api("POST", `/subscriptions/${made.id}/requests`, { token: subscriber.accessToken, body: { devices: { windows: 1 } } })).body.subscription;
  await api("POST", `/subscriptions/members/${asked.id}/approve`, { token: st, body: { days: 7 } });
  // The tool signs in: once with a wrong password, once from an email with no account, then rightly.
  const signIn = (fields) => api("POST", "/subscriptions/check", { body: { email: PASSENGER, password: PASSWORD, deviceId: DEVICE, platform: "windows", version: "1.8.5", ...fields } });
  check("a wrong password is refused", (await signIn({ password: "Not-the-password-1" })).status === 401);
  check("so is an email with no account", (await signIn({ email: NOBODY })).status === 401);
  const checked = await signIn({});
  const appToken = checked.body?.token;
  check("the passenger's app is signed in", Boolean(appToken), JSON.stringify(checked.body).slice(0, 200));
  await api("PUT", "/subscriptions/usage/recording", { token: st, body: { mode: "off" } });

  const browser = await puppeteer.launch({ executablePath: config.CHROME, headless: "new", args: ["--no-sandbox"] });
  try {
    console.log("\n== the manager: whose apps record ==");
    const page = await signedIn(browser, MANAGER);
    await page.goto(PAGE, { waitUntil: "networkidle0" });
    check("the Usage tab opens from the address", await waitFor(page, () => document.querySelector(".sub-tab.is-active")?.innerText.trim() === "Usage"));
    check("whom to record is offered", await waitFor(page, () => Boolean(document.querySelector(".au-recording .au-modes"))));
    check("with nobody recorded now", await page.evaluate(() => document.querySelector(".au-modes .p-highlight")?.innerText.trim() === "Nobody"));

    const off = await api("POST", "/subscriptions/usage", {
      token: appToken,
      body: { schema: 1, batch: uuid(), sentAt: Date.now(), tz: 360, deviceId: DEVICE, platform: "windows", installId: uuid(), events: [event("app.open", { firstRun: false }, 1000)] },
    });
    check("while nobody is recorded the app is told so", off.status === 403 && off.body?.error?.code === "usage-disabled", `${off.status} ${JSON.stringify(off.body)}`);

    await clickText(page, ".au-modes .p-button", "Picked accounts");
    check("picked accounts chosen", await waitFor(page, () => document.querySelector(".au-modes .p-highlight")?.innerText.trim() === "Picked accounts"));
    check("and it says none is picked yet", await waitFor(page, () => Boolean(document.querySelector(".au-picked__none"))));
    await page.click("#au-pick");
    await page.type("#au-pick", "unittest-user");
    const offered = await waitFor(page, (email) => [...document.querySelectorAll(".p-autocomplete-item")].some((i) => i.innerText.includes(email)), PASSENGER);
    check("the passenger is offered to pick", Boolean(offered));
    await page.evaluate((email) => [...document.querySelectorAll(".p-autocomplete-item")].find((i) => i.innerText.includes(email))?.click(), PASSENGER);
    check("and once picked is listed", await waitFor(page, (email) => document.querySelector(".au-picked__list")?.innerText.includes(email), PASSENGER));
    const recording = (await api("GET", "/subscriptions/usage/recording", { token: st })).body;
    check("the server has it too", recording.mode === "chosen" && recording.accounts.some((a) => a.email === PASSENGER), JSON.stringify(recording).slice(0, 200));

    console.log("\n== the app sends what it did ==");
    const run2 = { ...journey, train: "701" };
    const sent = await api("POST", "/subscriptions/usage", {
      token: appToken,
      body: {
        schema: 1, batch: uuid(), sentAt: Date.now(), tz: 360, deviceId: DEVICE, platform: "windows", installId: uuid(), dropped: 1,
        client: { os: "Windows 11", model: "", engine: "Electron 39" },
        events: [
          event("app.open", { firstRun: false }, 600_000),
          event("run.start", { run: `e2e-${STAMP}-1`, journey, method: "form", armed: true, bookAt: "08:00:00" }, 500_000),
          event("run.end", {
            run: `e2e-${STAMP}-1`, outcome: "otp", reason: "otp-page", phase: "hold", journey, held: 2, need: 2, attempts: 1,
            timings: { total: 90000, book: 1830, afterOpen: 312, toOtp: 2400 },
            timeline: [["armed", 0], ["search", 88000], ["results", 88500], ["book", 88600], ["seats", 89000], ["hold", 89800]],
            message: "Seats held. Enter the OTP.",
          }, 400_000),
          event("purchase.done", { run: `e2e-${STAMP}-1`, journey, seats: ["GHA-3", "GHA-4"], fare: 810 }, 300_000),
          event("run.start", { run: `e2e-${STAMP}-2`, journey: run2, method: "url", armed: false }, 290_000),
          event("run.end", { run: `e2e-${STAMP}-2`, outcome: "failed", reason: "throttled", phase: "search", journey: run2, timings: { total: 30000, afterOpen: -150 } }, 280_000),
          event("error", { source: "railway-api", op: "search", status: 429, code: "throttle", message: "Too many requests" }, 285_000),
          event("api.tally", { from: Date.now() - 900_000, to: Date.now() - 200_000, api: { railway: { search: 9, seatMap: 1 }, errors: { 429: 1 } } }, 200_000),
        ],
      },
    });
    check("the batch is taken", sent.status === 200 && sent.body.accepted === 8, `${sent.status} ${JSON.stringify(sent.body).slice(0, 200)}`);

    console.log("\n== the figures ==");
    await page.evaluate(() => [...document.querySelectorAll(".au-refresh")].forEach((b) => b.click()));
    const row = await waitFor(page, (d) => [...document.querySelectorAll(".au-table tbody tr")].some((r) => r.innerText.includes(d)), DEVICE);
    check("the device is listed", Boolean(row));
    check("an email with no account shows as typed, among the failed sign-ins", await waitFor(page, (email) => {
      const failed = [...document.querySelectorAll(".au-table")].find((s) => s.querySelector(".au-title")?.innerText.startsWith("Sign-ins from the tool"));
      const tr = [...(failed?.querySelectorAll("tbody tr") || [])].find((r) => r.innerText.includes(email));
      return Boolean(tr) && tr.innerText.includes("typed — no account") && tr.innerText.includes("No account with that email");
    }, NOBODY));
    await page.evaluate((d) => {
      const tr = [...document.querySelectorAll(".au-table tbody tr")].find((r) => r.innerText.includes(d));
      tr.querySelector('button[aria-label="Only this device"]').click();
    }, DEVICE);
    check("narrowed to it", await waitFor(page, (d) => document.querySelector(".au-chips")?.innerText.includes(d), DEVICE));
    await waitFor(page, () => document.querySelectorAll(".au-table").length >= 2 && !document.querySelector(".p-datatable-loading-overlay"));
    await sleep(500);
    check("one device, one account", /\b1\b/.test(await figure(page, "Devices")) && (await figure(page, "Devices")).includes("1 account"), await figure(page, "Devices"));
    check("two runs, one reached OTP", (await figure(page, "Booking runs")).includes("2") && (await figure(page, "Booking runs")).includes("1 reached OTP · 50%"), await figure(page, "Booking runs"));
    check("a ticket bought, with its fare", (await figure(page, "Tickets bought")).includes("Tk 810"), await figure(page, "Tickets bought"));
    check("the BOOK NOW timing", (await figure(page, "BOOK NOW to seats held")).includes("1.8 s"), await figure(page, "BOOK NOW to seats held"));
    check("searches from the tally", (await figure(page, "Railway searches")).startsWith("RAILWAY SEARCHES\n9") || (await figure(page, "Railway searches")).includes("\n9\n"), await figure(page, "Railway searches"));
    check("the 429 stands out", await page.evaluate(() => [...document.querySelectorAll(".au-figure.is-warn")].some((f) => f.innerText.includes("429"))));
    check("a bar a day for 30 days", (await page.evaluate(() => document.querySelectorAll(".au-chart .tb-bar").length)) === 30);
    check("one sign-in let in, of two from the device", (await figure(page, "Sign-ins")).includes("\n1\n") && (await figure(page, "Sign-ins")).includes("of 2 attempts"), await figure(page, "Sign-ins"));
    check("the failed one stands out", (await figure(page, "Failed sign-ins")).includes("50% of attempts") &&
      (await page.evaluate(() => [...document.querySelectorAll(".au-figure.is-warn")].some((f) => f.innerText.toUpperCase().startsWith("FAILED SIGN-INS")))), await figure(page, "Failed sign-ins"));
    check("the failed sign-in, with why and how", await page.evaluate(() => {
      const failed = [...document.querySelectorAll(".au-table")].find((s) => s.querySelector(".au-title")?.innerText.startsWith("Sign-ins from the tool"));
      const rows = [...(failed?.querySelectorAll("tbody tr:not(.p-datatable-emptymessage)") || [])];
      return rows.length === 1 && rows[0].innerText.includes("Wrong password") && rows[0].innerText.includes("by password") && rows[0].innerText.includes("v1.8.5");
    }));
    check("the device's sign-ins in its row", await page.evaluate((d) => {
      const tr = [...document.querySelectorAll(".au-table tbody tr")].find((r) => r.innerText.includes(d));
      return Boolean(tr) && tr.innerText.includes("1 failed") && tr.innerText.includes("last ");
    }, DEVICE));
    await clickText(page, ".au-chart .p-button", "Failed sign-ins");
    check("the bars can count failed sign-ins", await waitFor(page, () => document.querySelector(".au-chart .p-highlight")?.innerText.trim() === "Failed sign-ins"));
    await clickText(page, ".au-chart .p-button", "Booking runs");
    const cards = await page.evaluate(() => [...document.querySelectorAll(".au-shares-card h3")].map((h) => h.innerText));
    check("how runs ended, versions and errors are broken down", ["How booking runs ended", "App versions", "Errors the apps met"].every((t) => cards.some((c) => c.startsWith(t))), cards.join(" | "));
    check("and how sign-ins went, by way in", await page.evaluate(() => {
      const rows = [...document.querySelectorAll(".au-logins .au-shares li")].map((li) => li.innerText.replace(/\s+/g, " "));
      return rows.length === 2 && rows.some((r) => r.includes("Let in by password")) && rows.some((r) => r.includes("Wrong password by password"));
    }));
    check("the error in words", await page.evaluate(() => document.querySelector(".au-grid")?.innerText.includes("Railway API: slowed down (429)")));
    check("uploads: the one turned away while off is counted", await page.evaluate(() => document.querySelector(".au-answers")?.innerText.includes("Account not recorded")));
    check("the room it takes", await page.evaluate(() => /The usage tables take/.test(document.querySelector(".au-storage")?.innerText || "")));
    check("every icon button says what it does", (await unlabelledIcons(page)) === 0);
    await shot(page, "laptop");

    console.log("\n== booking runs, one by one ==");
    check("both runs listed", (await rowsUnder(page, "Booking runs")) === 2, String(await rowsUnder(page, "Booking runs")));
    await page.evaluate(() => {
      const runs = [...document.querySelectorAll(".au-table")].find((s) => s.querySelector(".au-title")?.innerText.startsWith("Booking runs"));
      [...runs.querySelectorAll("tbody tr")].find((r) => r.innerText.includes("Reached OTP")).querySelector("td").click();
    });
    const dialog = await waitFor(page, () => document.querySelector(".p-dialog.au-dialog .au-dialog__body")?.innerText || "");
    check("a run opens step by step", Boolean(dialog));
    check("with how it ended and the app's last word", dialog?.includes("Reached the OTP page") && dialog?.includes("Seats held. Enter the OTP."), dialog?.slice(0, 300));
    check("its phases, by the contract", await page.evaluate(() => [...document.querySelectorAll(".au-phases li span")].map((s) => s.innerText).join(",") === "Waiting for the opening time,Searching,Results,BOOK NOW,Picking seats,Holding seats"));
    check("its events, the purchase among them", await page.evaluate(() => [...document.querySelectorAll(".au-dialog .au-events li")].some((l) => l.innerText.includes("Ticket bought"))));
    await shot(page, "run");
    await page.keyboard.press("Escape");
    await waitFor(page, () => !document.querySelector(".p-dialog.au-dialog"));

    await page.evaluate(() => {
      const card = [...document.querySelectorAll(".au-shares-card")].find((c) => c.querySelector("h3").innerText.startsWith("How booking runs ended"));
      [...card.querySelectorAll("button.au-shares__name")].find((b) => b.innerText.includes("Failed")).click();
    });
    check("choosing an ending lists only those runs", await waitFor(page, () => {
      const runs = [...document.querySelectorAll(".au-table")].find((s) => s.querySelector(".au-title")?.innerText.startsWith("Booking runs"));
      const rows = [...(runs?.querySelectorAll("tbody tr") || [])];
      return rows.length === 1 && rows[0].innerText.includes("Failed");
    }));

    console.log("\n== the device's events ==");
    await page.evaluate((d) => {
      const tr = [...document.querySelectorAll(".au-table tbody tr")].find((r) => r.innerText.includes(d));
      tr.querySelector('button[aria-label="What its app did"]').click();
    }, DEVICE);
    const events = await waitFor(page, () => document.querySelectorAll(".p-dialog.au-dialog .au-events li").length);
    check("what its app did, every event", events === 8, String(events));
    await page.keyboard.press("Escape");
    await waitFor(page, () => !document.querySelector(".p-dialog.au-dialog"));

    console.log("\n== one account, every device of it ==");
    await clickText(page, ".au-chips .p-button", "Clear all");
    await waitFor(page, () => !document.querySelector(".au-chips"));
    await page.type("#au-account", "unittest-user");
    await waitFor(page, (email) => [...document.querySelectorAll(".p-autocomplete-item")].some((i) => i.innerText.includes(email)), PASSENGER);
    await page.evaluate((email) => [...document.querySelectorAll(".p-autocomplete-item")].find((i) => i.innerText.includes(email))?.click(), PASSENGER);
    check("an account picked by name narrows the tab", await waitFor(page, () => {
      const chips = document.querySelector(".au-chips")?.innerText || "";
      return chips.includes("Account:") && chips.includes("Unit Test User") && !chips.includes("Device:");
    }));
    await sleep(800);
    check("its devices alone are listed", await waitFor(page, (email) => {
      const devices = [...document.querySelectorAll(".au-table")].find((s) => s.querySelector(".au-title")?.innerText.startsWith("Devices"));
      const rows = [...(devices?.querySelectorAll("tbody tr") || [])];
      return rows.length > 0 && rows.every((r) => r.innerText.includes(email));
    }, PASSENGER));

    await clickText(page, ".au-controls .au-range .p-button", "7 days");
    check("seven days, seven bars", await waitFor(page, () => document.querySelectorAll(".au-chart .tb-bar").length === 7));
    check("nothing scrolls sideways", !(await sideways(page)));
    check("no browser errors", page.errors.length === 0, page.errors.join(" | "));

    console.log("\n== on a phone ==");
    const phone = await signedIn(browser, MANAGER, { width: 390, height: 844, isMobile: true, hasTouch: true });
    await phone.goto(PAGE, { waitUntil: "networkidle0" });
    await waitFor(phone, () => document.querySelector(".au-figures"));
    check("the figures two to a row", await phone.evaluate(() => getComputedStyle(document.querySelector(".au-figures")).gridTemplateColumns.split(" ").length === 2));
    check("nothing scrolls sideways", !(await sideways(phone)));
    await shot(phone, "phone");
    check("no browser errors", phone.errors.length === 0, phone.errors.join(" | "));

    console.log("\n== the admin role: the figures, not the choice ==");
    if ((await login(ADMIN))?.accessToken) {
      const admin = await signedIn(browser, ADMIN);
      await admin.goto(PAGE, { waitUntil: "networkidle0" });
      check("the Usage tab", await waitFor(admin, () => document.querySelector(".sub-tab.is-active")?.innerText.trim() === "Usage"));
      check("with the figures", await waitFor(admin, () => Boolean(document.querySelector(".au-figures, .au-empty"))));
      check("and not whom to record", await admin.evaluate(() => !document.querySelector(".au-recording")));
      await admin.type("#au-account", "unittest-user");
      check("and can narrow it to an account", await waitFor(admin, (email) => [...document.querySelectorAll(".p-autocomplete-item")].some((i) => i.innerText.includes(email)), PASSENGER));
      check("no browser errors", admin.errors.length === 0, admin.errors.join(" | "));
    } else console.log("  (no unittest-admin account here — skipped)");

    console.log("\n== a passenger ==");
    const passenger = await signedIn(browser, PASSENGER);
    await passenger.goto(PAGE, { waitUntil: "networkidle0" });
    await waitFor(passenger, () => document.querySelector(".sub-page"));
    check("no Usage tab, and the address lands on the list", await passenger.evaluate(() => ![...document.querySelectorAll(".sub-tab")].some((t) => t.innerText.trim() === "Usage") && !document.querySelector(".au")));
  } finally {
    await browser.close();
    await closeOurs();
    await removeDevices();
    const now = (await api("GET", "/subscriptions/usage/recording", { token: st })).body;
    if (now.accounts.some((a) => a.id === subscriber.user.id) && !wasPicked) await api("DELETE", `/subscriptions/usage/recording/accounts/${subscriber.user.id}`, { token: st });
    if (!now.accounts.some((a) => a.id === subscriber.user.id) && wasPicked) await api("POST", "/subscriptions/usage/recording/accounts", { token: st, body: { userId: subscriber.user.id } });
    await api("PUT", "/subscriptions/usage/recording", { token: st, body: { mode: before.mode } });
  }

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
