// A train's seat plans copied to another train, all at once: a new plan for
// each coach chosen — its approved layout, type and class — under the coach
// number given; a coach the other train has a plan for already is skipped and
// said, without stopping the rest; the copies' From/To labels become the new
// train's end stations; saved as drafts, or submitted (an approver's approved
// at once, anyone else's waiting, with one notice to the approvers).
const BACKEND = require("path").resolve(__dirname, "../../..");
const { Op } = require(`${BACKEND}/node_modules/sequelize`);
const { SeatPlan, TrainName, RouteStop, Station, CoachType, CoachClass, Notification, User } = require(`${BACKEND}/src/models`);
const { normalizeLayout } = require(`${BACKEND}/src/utils/normalizeLayout`);

const BASE = process.env.API_BASE;
const PASSWORD = "UnitTest123!";
const STAMP = Date.now().toString(36).toUpperCase();

let pass = 0, fail = 0;
const check = (label, ok, detail = "") => {
  ok ? pass++ : fail++;
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${label}${ok ? "" : `  -- ${detail}`}`);
};

async function call(method, path, { token, body } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  let json = null;
  try { json = await res.json(); } catch {}
  return { status: res.status, body: json };
}
const say = (r) => `${r.status} ${JSON.stringify(r.body).slice(0, 400)}`;
const login = async (email) => (await call("POST", "/auth/login", { body: { email, password: PASSWORD } })).body.accessToken;
const message = (r) => r.body?.error?.message || "";

const row = (n, seats) => ({ id: `r${n}`, cells: Array.from({ length: seats }, (_, k) => ({ kind: "seat", id: `s${n}-${k}`, number: String(n * 10 + k) })) });
const layoutOf = (rows, seats) =>
  normalizeLayout({ fromStation: "Old origin", toStation: "Old terminus", rows: Array.from({ length: rows }, (_, i) => row(i + 1, seats)) });

(async () => {
  const st = await login("unittest-super1@example.com"); // approves
  const pt = await login("unittest-planner@example.com"); // draws, cannot approve
  const ut = await login("unittest-user@example.com"); // a passenger

  // Three trains of this run's own: one to copy from, one with a route to copy to, one with no route.
  const [type] = await CoachType.findAll({ limit: 1 });
  const classes = await CoachClass.findAll({ limit: 2 });
  const stations = await Station.findAll({ limit: 3, order: [["id", "ASC"]] });
  const source = await TrainName.create({ name: `COPY FROM ${STAMP}` });
  const target = await TrainName.create({ name: `COPY TO ${STAMP}` });
  const bare = await TrainName.create({ name: `NO ROUTE ${STAMP}` });
  for (const [i, station] of stations.entries()) {
    await RouteStop.create({ trainId: target.id, stationId: station.id, sequence: i + 1, distanceKm: i * 10 });
  }
  const super1 = await User.findOne({ where: { email: "unittest-super1@example.com" } });
  const approved = { status: "approved", trainNameId: source.id, coachTypeId: type.id, approvedAt: new Date(), createdById: super1.id, approvedById: super1.id };
  const KA = await SeatPlan.create({ ...approved, coachNo: "KA", coachClassId: classes[0].id, layout: layoutOf(3, 4) });
  const KHA = await SeatPlan.create({ ...approved, coachNo: "KHA", coachClassId: classes[1].id, layout: layoutOf(2, 3) });
  const GA = await SeatPlan.create({ ...approved, coachNo: "GA", coachClassId: classes[0].id, layout: layoutOf(1, 2) });
  const draft = await SeatPlan.create({ status: "draft", trainNameId: source.id, coachNo: "GHA", coachTypeId: type.id, layout: layoutOf(1, 2), createdById: super1.id });
  const copyTrain = (token, body) => call("POST", "/plans/copy-train", { token, body: { fromTrainNameId: source.id, toTrainNameId: target.id, ...body } });

  try {
    console.log("== a planner copies three coaches, as drafts ==");
    const first = await copyTrain(pt, { coaches: [{ planId: KA.id }, { planId: KHA.id }, { planId: GA.id, coachNo: "ga-2" }] });
    check("answered with each coach", first.status === 200 && first.body.results.length === 3 && first.body.results.every((r) => r.ok), say(first));
    check("as drafts", first.body.status === "draft");
    check("in the order asked, under the numbers given", first.body.results.map((r) => r.coachNo).join(",") === "KA,KHA,ga-2", say(first));
    check("naming the train copied to", first.body.train?.id === target.id && first.body.train.name === target.name);
    const copies = await SeatPlan.findAll({ where: { trainNameId: target.id }, order: [["id", "ASC"]] });
    check("a new plan for each, on the other train", copies.length === 3 && copies.every((c) => c.status === "draft" && !c.isTemplate && !c.revisionOfId),
      JSON.stringify(copies.map((c) => [c.coachNo, c.status])));
    const [cKA, cKHA, cGA] = copies;
    await KA.reload(); // as MySQL keeps it, keys in its own order — as the copy was read
    check("with the layout, type and class it was copied from",
      cKA.coachTypeId === KA.coachTypeId && cKA.coachClassId === KA.coachClassId && cKHA.coachClassId === KHA.coachClassId &&
        JSON.stringify(cKA.layout.rows) === JSON.stringify(KA.layout.rows) && cGA.layout.rows.length === 1);
    check("its From/To the new train's end stations", cKA.layout.fromStation === stations[0].name && cKA.layout.toStation === stations[2].name,
      `${cKA.layout.fromStation} / ${cKA.layout.toStation}`);
    check("by whoever copied them", copies.every((c) => c.createdById !== null && c.approvedById === null));
    check("the plans copied are left as they were", KA.trainNameId === source.id && KA.status === "approved" && KA.layout.fromStation === "Old origin");

    console.log("\n== a coach the other train has already is skipped, and said ==");
    const again = await copyTrain(pt, { coaches: [{ planId: KA.id }, { planId: KHA.id, coachNo: "KHA-2" }] });
    check("one skipped, the other copied", again.status === 200 && again.body.results[0].ok === false && again.body.results[1].ok === true, say(again));
    check("saying why", /already has a seat plan for coach KA/.test(again.body.results[0].reason || ""), again.body.results[0].reason);
    check("no second KA", (await SeatPlan.count({ where: { trainNameId: target.id, coachNo: "KA" } })) === 1);

    const twice = await copyTrain(pt, { coaches: [{ planId: KA.id, coachNo: "ZZ1" }, { planId: KHA.id, coachNo: "zz1" }] });
    check("a coach number chosen twice: the second is refused", twice.body.results[0].ok && !twice.body.results[1].ok &&
      /chosen twice/.test(twice.body.results[1].reason || ""), say(twice));

    const notApproved = await copyTrain(pt, { coaches: [{ planId: draft.id, coachNo: "D1" }, { planId: cKA.id, coachNo: "D2" }] });
    check("only an approved plan of the train named is copied", notApproved.body.results.every((r) => !r.ok && /Not an approved plan of COPY FROM/.test(r.reason)),
      say(notApproved));

    console.log("\n== what is refused outright ==");
    const same = await call("POST", "/plans/copy-train", { token: pt, body: { fromTrainNameId: source.id, toTrainNameId: source.id, coaches: [{ planId: KA.id }] } });
    check("copying a train to itself", same.status === 400 && /another train/.test(message(same)), say(same));
    const nowhere = await copyTrain(pt, { toTrainNameId: 99999999, coaches: [{ planId: KA.id }] });
    check("a train that does not exist", nowhere.status === 400 && /copy to does not exist/.test(message(nowhere)), say(nowhere));
    const empty = await copyTrain(pt, { coaches: [] });
    check("no coaches", empty.status === 400, say(empty));
    const passenger = await copyTrain(ut, { coaches: [{ planId: KA.id, coachNo: "P1" }] });
    check("someone who cannot make plans", passenger.status === 403, say(passenger));

    console.log("\n== submitted too ==");
    const noticesBefore = await Notification.count({ where: { userId: super1.id, title: { [Op.like]: `%${target.name}%` } } });
    const waiting = await copyTrain(pt, { coaches: [{ planId: KA.id, coachNo: "W1" }, { planId: GA.id, coachNo: "W2" }], submit: true });
    check("a planner's wait for approval", waiting.status === 200 && waiting.body.status === "pending" && waiting.body.results.every((r) => r.ok), say(waiting));
    check("and are pending", (await SeatPlan.count({ where: { trainNameId: target.id, coachNo: ["W1", "W2"], status: "pending" } })) === 2);
    const notices = await Notification.findAll({ where: { userId: super1.id, title: { [Op.like]: `%${target.name}%` } } });
    check("one notice to an approver for them all", notices.length === noticesBefore + 1 && /2 coaches/.test(notices[notices.length - 1].title),
      JSON.stringify(notices.map((n) => n.title)));

    const now = await copyTrain(st, { coaches: [{ planId: KA.id, coachNo: "A1" }], submit: true });
    const a1 = await SeatPlan.findOne({ where: { trainNameId: target.id, coachNo: "A1" } });
    check("an approver's are approved at once", now.body.status === "approved" && a1?.status === "approved" && a1.approvedById === super1.id && Boolean(a1.approvedAt),
      say(now));

    console.log("\n== a train with no route ==");
    const toBare = await copyTrain(pt, { toTrainNameId: bare.id, coaches: [{ planId: KA.id }] });
    const onBare = await SeatPlan.findOne({ where: { trainNameId: bare.id } });
    check("copied, with no station names at all — never the old train's", toBare.body.results[0].ok && onBare.layout.fromStation === "" && onBare.layout.toStation === "",
      `${onBare?.layout.fromStation} / ${onBare?.layout.toStation}`);
  } finally {
    await SeatPlan.destroy({ where: { trainNameId: [source.id, target.id, bare.id] } });
    await RouteStop.destroy({ where: { trainId: target.id } });
    await TrainName.destroy({ where: { id: [source.id, target.id, bare.id] } });
  }

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
