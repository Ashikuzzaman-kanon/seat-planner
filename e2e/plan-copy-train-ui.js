// Copying a train's seat plans to another train, in a real browser: Seat
// Plans → "Copy a train's plans…", a train to copy from and one to copy to;
// every approved coach listed and ticked, but one the other train has
// already — unticked and said; a coach number changed; copied as drafts, and
// said coach by coach; then one more submitted, approved at once for an
// approver. At laptop and phone widths. Makes two trains of its own and
// removes them, with every plan on them, at the end.
//
//   node plan-copy-train-ui.js
//
// Needs the API and the web app running, with the unit-test accounts.
const path = require("path");
const config = require("./config");
const puppeteer = require("puppeteer-core");

const BASE = config.WEB;
const OUT = config.SHOTS;
const SUPER = "unittest-super1@example.com"; // makes plans and approves them
const PASSWORD = "UnitTest123!";
const STAMP = Date.now().toString(36).toUpperCase();
const FROM = `E2E COPY FROM ${STAMP}`;
const TO = `E2E COPY TO ${STAMP}`;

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

async function waitFor(page, fn, arg, ms = 12000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const value = await page.evaluate(fn, arg);
    if (value) return value;
    await sleep(200);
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

/** Choose a train in one of the dialog's two dropdowns, by typing its name into the filter. */
async function pickTrain(page, inputId, name) {
  await page.evaluate((id) => document.getElementById(id).closest(".p-dropdown").click(), inputId);
  await page.waitForSelector(".p-dropdown-panel .p-dropdown-filter");
  await page.type(".p-dropdown-panel .p-dropdown-filter", name);
  await sleep(300);
  await page.evaluate((t) => [...document.querySelectorAll(".p-dropdown-panel .p-dropdown-item")].find((i) => i.innerText.trim() === t)?.click(), name);
  await sleep(300);
}

/** The dialog's coach rows: [{ coach, on, no, note }]. */
const rows = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll(".ct-table tbody tr")].map((tr) => ({
      coach: tr.querySelector(".ct-coach")?.innerText.trim(),
      on: tr.querySelector("input[type=checkbox]")?.checked ?? false,
      no: tr.querySelector(".ct-no")?.value,
      note: tr.querySelector(".ct-note")?.innerText.trim(),
    }))
  );
const clickText = (page, selector, text) =>
  page.evaluate(
    (s, t) => {
      const el = [...document.querySelectorAll(s)].find((e) => e.innerText.trim() === t || e.innerText.trim().startsWith(t));
      if (el) el.click();
      return Boolean(el);
    },
    selector,
    text
  );
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);

const row = (n, seats) => ({ id: `r${n}`, cells: Array.from({ length: seats }, (_, k) => ({ kind: "seat", id: `s${n}-${k}`, number: String(n * 10 + k) })) });
const layoutOf = (n) => ({ rows: Array.from({ length: n }, (_, i) => row(i + 1, 4)) });

(async () => {
  const st = (await api("POST", "/auth/login", { body: { email: SUPER, password: PASSWORD } })).body.accessToken;
  const [types, classes] = await Promise.all(
    ["coach-types", "coach-classes"].map(async (p) => (await api("GET", `/reference/${p}`, { token: st })).body.items)
  );
  const from = (await api("POST", "/trains", { token: st, body: { name: FROM } })).body.train;
  const to = (await api("POST", "/trains", { token: st, body: { name: TO } })).body.train;
  check("two trains of its own", Boolean(from?.id && to?.id), JSON.stringify([from, to]).slice(0, 200));

  // Three approved coaches to copy from; the other train has a KHA already.
  const made = async (trainNameId, coachNo, n, submit = true) => {
    const plan = (await api("POST", "/plans", {
      token: st,
      body: { trainNameId, coachNo, coachTypeId: types[0].id, coachClassId: classes[n % classes.length].id, layout: layoutOf(n) },
    })).body.plan;
    if (submit) await api("POST", `/plans/${plan.id}/submit`, { token: st });
    return plan;
  };
  for (const [coachNo, n] of [["KA", 2], ["KHA", 3], ["GA", 1]]) await made(from.id, coachNo, n);
  await made(to.id, "KHA", 1, false);
  const plansOf = async (trainNameId) => (await api("GET", `/plans?trainNameId=${trainNameId}`, { token: st })).body.plans;
  check("approved on the train copied from", (await plansOf(from.id)).filter((p) => p.status === "approved").length === 3);

  const browser = await puppeteer.launch({ executablePath: config.CHROME, headless: "new", args: ["--no-sandbox"] });
  try {
    console.log("\n== copy them, as drafts ==");
    const page = await signedIn(browser, SUPER);
    await page.goto(`${BASE}/dashboard/plans`, { waitUntil: "networkidle0" });
    check("the button is offered", await clickText(page, ".page-head .p-button", "Copy a train's plans"));
    check("the dialog opens", Boolean(await waitFor(page, () => Boolean(document.querySelector(".ct-dialog")))));
    check("nothing to copy until both trains are chosen", await page.evaluate(() =>
      [...document.querySelectorAll(".ct-dialog .pe-dialog__foot .p-button")].find((b) => b.innerText.includes("Copy"))?.disabled === true));

    await pickTrain(page, "ct-from", FROM);
    await waitFor(page, () => document.querySelectorAll(".ct-table tbody tr").length === 3);
    let listed = await rows(page);
    check("every approved coach listed, in order", listed.map((r) => r.coach).join(",") === "GA,KA,KHA", JSON.stringify(listed));
    check("each ticked, under its own number", listed.every((r) => r.on && r.no === r.coach), JSON.stringify(listed));

    await pickTrain(page, "ct-to", TO);
    await waitFor(page, () => [...document.querySelectorAll(".ct-note")].some((n) => n.innerText.includes("already")));
    listed = await rows(page);
    const kha = listed.find((r) => r.coach === "KHA");
    check("the coach the other train has already: unticked, and said", kha && !kha.on && kha.note.includes(`${TO} has KHA already`), JSON.stringify(kha));
    check("the rest still ticked", listed.filter((r) => r.coach !== "KHA").every((r) => r.on));

    // GA goes under another number.
    const ga = await page.$$(".ct-table tbody tr .ct-no");
    await ga[0].click({ clickCount: 3 });
    await ga[0].type("GA-2");
    check("the button counts the coaches ticked", await waitFor(page, () =>
      [...document.querySelectorAll(".ct-dialog .pe-dialog__foot .p-button")].some((b) => b.innerText.trim() === "Copy 2 coaches" && !b.disabled)));
    await page.screenshot({ path: path.join(OUT, "plan-copy-train-dialog.png") });
    await clickText(page, ".ct-dialog .pe-dialog__foot .p-button", "Copy 2 coaches");
    const said = await waitFor(page, () => document.querySelector(".ct-dialog .pe-results")?.innerText);
    check("said coach by coach", said && said.includes("GA-2 — saved as a draft") && said.includes("KA — saved as a draft"), said);
    check("how many of how many", await page.evaluate((t) => document.querySelector(".ct-dialog .pe-dialog__body")?.innerText.includes(`2 of 2 copied to ${t}`), TO));
    let onTo = await plansOf(to.id);
    check("the other train has them, as drafts", ["GA-2", "KA"].every((c) => onTo.some((p) => p.coachNo === c && p.status === "draft")) && onTo.length === 3,
      JSON.stringify(onTo.map((p) => [p.coachNo, p.status])));
    await clickText(page, ".ct-dialog .pe-dialog__foot .p-button", "Done");
    await waitFor(page, () => !document.querySelector(".ct-dialog"));
    await page.type(".plans-toolbar input", STAMP);
    check("the list shows them", Boolean(await waitFor(page, (t) =>
      [...document.querySelectorAll(".p-datatable tbody tr")].filter((r) => r.innerText.includes(t)).length === 3, TO)));

    console.log("\n== one more, submitted: approved at once ==");
    await clickText(page, ".page-head .p-button", "Copy a train's plans");
    await waitFor(page, () => Boolean(document.querySelector(".ct-dialog")));
    await pickTrain(page, "ct-from", FROM);
    await pickTrain(page, "ct-to", TO);
    await waitFor(page, () => document.querySelectorAll(".ct-table tbody tr").length === 3 && [...document.querySelectorAll(".ct-note")].some((n) => n.innerText.includes("already")));
    listed = await rows(page);
    check("KA is taken now too", listed.find((r) => r.coach === "KA")?.on === false && listed.find((r) => r.coach === "GA")?.on === true, JSON.stringify(listed));
    check("a taken coach says how to copy it", listed.find((r) => r.coach === "KHA")?.note.includes("give it another number"), JSON.stringify(listed));
    // Only KHA, under KHA-2: GA unticked, and a new number typed for KHA ticks it.
    await page.evaluate(() =>
      [...document.querySelectorAll(".ct-table tbody tr")].find((r) => r.querySelector(".ct-coach")?.innerText.trim() === "GA").querySelector("input[type=checkbox]").click()
    );
    await sleep(200);
    const inputs = await page.$$(".ct-table tbody tr .ct-no");
    await inputs[2].click({ clickCount: 3 });
    await inputs[2].type("KHA-2");
    listed = await rows(page);
    check("a new number ticks it, and the note goes", listed.find((r) => r.coach === "KHA")?.on === true && !listed.find((r) => r.coach === "KHA").note &&
      listed.filter((r) => r.on).length === 1, JSON.stringify(listed));
    await page.evaluate(() => document.getElementById("ct-submit").click());
    check("an approver is told they are approved at once", await page.evaluate(() => document.querySelector(".ct-dialog")?.innerText.includes("approved at once")));
    await clickText(page, ".ct-dialog .pe-dialog__foot .p-button", "Copy 1 coach");
    const second = await waitFor(page, () => document.querySelector(".ct-dialog .pe-results")?.innerText);
    check("approved", second && second.includes("KHA-2 — approved"), second);
    onTo = await plansOf(to.id);
    check("and in service on the other train", onTo.some((p) => p.coachNo === "KHA-2" && p.status === "approved"), JSON.stringify(onTo.map((p) => [p.coachNo, p.status])));
    await clickText(page, ".ct-dialog .pe-dialog__foot .p-button", "Done");
    check("no browser errors", page.errors.length === 0, page.errors.join(" | "));

    console.log("\n== on a phone ==");
    const phone = await signedIn(browser, SUPER, { width: 390, height: 844, isMobile: true, hasTouch: true });
    await phone.goto(`${BASE}/dashboard/plans`, { waitUntil: "networkidle0" });
    await clickText(phone, ".page-head .p-button", "Copy a train's plans");
    await waitFor(phone, () => Boolean(document.querySelector(".ct-dialog")));
    await pickTrain(phone, "ct-from", FROM);
    await waitFor(phone, () => document.querySelectorAll(".ct-table tbody tr").length === 3);
    check("the two trains one above the other", await phone.evaluate(() => getComputedStyle(document.querySelector(".ct-trains")).gridTemplateColumns.split(" ").length === 1));
    check("nothing scrolls sideways", !(await sideways(phone)));
    await phone.screenshot({ path: path.join(OUT, "plan-copy-train-phone.png") });
    check("no browser errors", phone.errors.length === 0, phone.errors.join(" | "));
  } finally {
    await browser.close();
    for (const train of [from, to]) {
      if (!train?.id) continue;
      for (const p of await plansOf(train.id)) await api("DELETE", `/plans/${p.id}`, { token: st });
      await api("DELETE", `/trains/${train.id}`, { token: st });
    }
  }

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
