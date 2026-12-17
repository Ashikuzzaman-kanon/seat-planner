"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SelectButton } from "primereact/selectbutton";
import { Calendar } from "primereact/calendar";
import { AutoComplete } from "primereact/autocomplete";
import { Button } from "primereact/button";
import { Column } from "primereact/column";
import { Paginator } from "primereact/paginator";
import { ProgressSpinner } from "primereact/progressspinner";
import { Tag } from "primereact/tag";
import Select from "@/components/ui/Select";
import DataTable from "@/components/ui/DataTable";
import TimeBars from "@/components/ui/TimeBars";
import When from "@/components/ui/When";
import PersonLink from "@/components/people/PersonLink";
import { tip } from "@/components/ui/tip";
import UsageRecording from "./UsageRecording";
import UsageRunDialog from "./UsageRunDialog";
import UsageEventsDialog from "./UsageEvents";
import { addDays, dayOfPicked, pickedOfDay, todayInDhaka } from "@/lib/subscriptions";
import {
  bytes,
  clockGap,
  count,
  counted,
  DETAIL_WORDS,
  duration,
  fetchUsageDevices,
  fetchUsageOverview,
  fetchUsageRuns,
  findUsageCandidates,
  journeyText,
  loginOutcomeOf,
  loginWhy,
  OUTCOMES,
  outcomeOf,
  REASONS,
  refusalReason,
  taka,
  uploadAnswer,
  viaWords,
} from "@/lib/usage";
import "./usage.css";

const RANGES = [
  { label: "Today", value: 1 },
  { label: "7 days", value: 7 },
  { label: "30 days", value: 30 },
  { label: "90 days", value: 90 },
  { label: "Choose…", value: "custom" },
];
const MEASURES = [
  { label: "Booking runs", value: "runs" },
  { label: "Devices", value: "devices" },
  { label: "Events", value: "events" },
  { label: "Sign-ins", value: "logins" },
  { label: "Failed sign-ins", value: "loginsFailed" },
];
/** What a day's bar says under its count, for the measure shown. */
const DAY_DETAIL = {
  logins: (p) => `${count(p.loginsFailed)} failed · ${count(p.logins - p.loginsFailed)} let in`,
  loginsFailed: (p) => `of ${counted(p.logins, "sign-in")}`,
};
const dayDetail = (p) => `${count(p.otp)} reached OTP · ${count(p.devices)} devices · ${count(p.events)} events`;
const RUN_ENDINGS = [{ label: "Every ending", value: "" }, ...Object.entries(OUTCOMES).map(([value, o]) => ({ value, label: o.label }))];
const TONE = { success: "ok", warning: "warn", danger: "bad", secondary: "muted", info: "info" };
const TABLES = {
  usage_events: (keep) => `Events — kept ${keep} days`,
  usage_uploads: (keep) => `Uploads — kept ${keep} days`,
  usage_runs: () => "Booking runs — kept two years",
  usage_days: () => "Day totals — kept for good",
  usage_accounts: () => "Picked accounts",
  usage_logins: (keep) => `Sign-in attempts — kept ${keep} days`,
  usage_login_days: () => "Sign-ins a day — kept for good",
};
/** "17 Dec, 14:05" — a moment in a cell's second line. */
const shortWhen = (at) => new Date(at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const pct = (part, whole) => {
  if (!whole) return "—";
  const share = (part / whole) * 100;
  return share > 0 && share < 1 ? "under 1%" : `${Math.round(share)}%`;
};

/** A figure with its name above and what it is made of below. */
function Figure({ label, value, small, title, tone }) {
  return (
    <div className={`au-figure${tone ? ` is-${tone}` : ""}`} title={title}>
      <span>{label}</span>
      <strong>{typeof value === "number" ? count(value) : value}</strong>
      {small && <small>{small}</small>}
    </div>
  );
}

/**
 * Parts of a whole, largest first, each with a bar for its share. A row can be
 * a button (`onPick`) — choosing it narrows to it. `wide` for a list across a
 * whole card, with room for longer names.
 *
 * rows:  [{ key, label, n, icon?, tone?, note? }]
 */
function ShareList({ rows, onPick, pickHint, wide }) {
  const total = rows.reduce((sum, r) => sum + r.n, 0);
  return (
    <ul className={`au-shares${wide ? " au-shares--wide" : ""}`}>
      {rows.map((r) => {
        const share = total ? r.n / total : 0;
        const name = (
          <>
            {r.icon && <i className={`${r.icon} au-tone--${r.tone || "muted"}`} aria-hidden="true" />}
            <span>
              {r.label}
              {r.note && <span className="au-shares__note"> {r.note}</span>}
            </span>
          </>
        );
        return (
          <li key={r.key}>
            {onPick ? (
              <button type="button" className="au-shares__name is-pickable" onClick={() => onPick(r)} title={pickHint}>
                {name}
              </button>
            ) : (
              <span className="au-shares__name">{name}</span>
            )}
            <span className="au-shares__bar" aria-hidden="true">
              <span style={{ width: `${share * 100}%` }} />
            </span>
            <strong>{count(r.n)}</strong>
            <small className="au-muted">{pct(r.n, total)}</small>
          </li>
        );
      })}
    </ul>
  );
}

/** A card of parts of a whole. units: what is counted, one and many — ["run", "runs"]. */
function Shares({ title, rows, units, onPick, pickHint }) {
  const total = rows.reduce((sum, r) => sum + r.n, 0);
  return (
    <section className="card au-shares-card">
      <h3>
        {title}
        <small className="au-muted">
          {" "}
          · {counted(total, ...units)}
        </small>
      </h3>
      <ShareList rows={rows} onPick={onPick} pickHint={pickHint} />
    </section>
  );
}

const split = (list, kind) => (list || []).map((r) => ({ key: r.detail, label: DETAIL_WORDS[kind](r.detail), n: r.events }));

/**
 * How subscribers' apps are used — Subscriptions → Usage.
 *
 * `canSee` (`subscription:usage`) shows the figures; `canManage` shows whose
 * apps record at all. Everything here comes from what the apps sent: the
 * subscriber is never asked for anything.
 *
 * Figures for a span of Dhaka days, narrowed by platform, subscription, app
 * version, account or device; each device with its counts; booking runs one
 * by one, each openable step by step; uploads turned away; and how much room
 * it all takes.
 */
export default function Usage({ canManage, canSee, subscriptions = [], platforms = [], notify }) {
  const [range, setRange] = useState(30);
  const [custom, setCustom] = useState(null);
  const [platform, setPlatform] = useState("");
  const [subscriptionId, setSubscriptionId] = useState("");
  const [only, setOnly] = useState({}); // { version, user: { id, name }, device: { platform, deviceId, label } }
  const [measure, setMeasure] = useState("runs");
  const [overview, setOverview] = useState(null);
  const [devices, setDevices] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [runs, setRuns] = useState(null);
  const [runPage, setRunPage] = useState(1);
  const [runEnding, setRunEnding] = useState("");
  const [runsLoading, setRunsLoading] = useState(false);
  const [runShown, setRunShown] = useState(null);
  const [eventsOf, setEventsOf] = useState(null);
  const [accountText, setAccountText] = useState("");
  const [accountsFound, setAccountsFound] = useState([]);
  const runsRef = useRef(null);

  const today = todayInDhaka();
  const scope = useMemo(() => {
    let span;
    if (range !== "custom") span = { from: addDays(today, -(range - 1)), to: today };
    else if (custom?.[0]) span = { from: dayOfPicked(custom[0]), to: dayOfPicked(custom[1] || custom[0]) };
    else return null;
    return {
      ...span,
      platform: only.device?.platform || platform || null,
      subscriptionId: subscriptionId || null,
      version: only.version || null,
      userId: only.user?.id || null,
      deviceId: only.device?.deviceId || null,
    };
  }, [range, custom, today, platform, subscriptionId, only]);

  // A new narrowing, or a new ending, starts the runs from their first page.
  const runsKey = `${JSON.stringify(scope)}|${runEnding}`;
  const [runsFor, setRunsFor] = useState(runsKey);
  if (runsFor !== runsKey) {
    setRunsFor(runsKey);
    setRunPage(1);
  }

  const load = useCallback(async () => {
    if (!scope) return;
    setLoading(true);
    setError(null);
    try {
      const [o, d] = await Promise.all([fetchUsageOverview(scope), fetchUsageDevices(scope)]);
      setOverview(o);
      setDevices(d);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [scope]);

  const loadRuns = useCallback(async () => {
    if (!scope) return;
    setRunsLoading(true);
    try {
      setRuns(await fetchUsageRuns(scope, { page: runPage, outcome: runEnding || null }));
    } catch (err) {
      notify("error", "Could not load the booking runs", err.message);
    } finally {
      setRunsLoading(false);
    }
  }, [scope, runPage, runEnding, notify]);

  useEffect(() => {
    if (canSee) load();
  }, [canSee, load]);

  useEffect(() => {
    if (canSee) loadRuns();
  }, [canSee, loadRuns]);

  // A device id is the app's own: two accounts could share one.
  const deviceRows = useMemo(() => (devices || []).map((d) => ({ ...d, key: `${d.user.id}:${d.platform}:${d.deviceId}` })), [devices]);

  const refresh = () => Promise.all([load(), loadRuns()]);
  const closeRun = useCallback(() => setRunShown(null), []);
  const closeEvents = useCallback(() => setEventsOf(null), []);

  const findAccount = async (e) => {
    try {
      setAccountsFound(await findUsageCandidates(e.query));
    } catch (err) {
      setAccountsFound([]);
      notify("error", "Could not search accounts", err.message);
    }
  };
  // One account, every device of it — a device narrowed to before is let go.
  const pickAccount = (account) => {
    setOnly((x) => ({ ...x, user: { id: account.id, name: account.name }, device: undefined }));
    setAccountText("");
  };

  const pickDay = (p) => {
    setRange("custom");
    setCustom([pickedOfDay(p.at), pickedOfDay(p.at)]);
  };
  const showEnding = (r) => {
    setRunEnding(r.key);
    setTimeout(() => runsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 100);
  };

  const platformOptions = [{ label: "Every platform", value: "" }, ...platforms.map((p) => ({ label: p.name, value: p.value }))];
  const subscriptionOptions = [{ label: "Every subscription", value: "" }, ...subscriptions.map((s) => ({ label: s.name, value: s.id }))];

  const chips = [
    only.user && { key: "user", field: "Account", label: only.user.name || `Account ${only.user.id}`, drop: { user: undefined, device: undefined } },
    only.device && { key: "device", field: "Device", label: only.device.label, drop: { device: undefined } },
    only.version && { key: "version", field: "Version", label: only.version, drop: { version: undefined } },
  ].filter(Boolean);

  if (!canSee) return canManage ? <UsageRecording notify={notify} /> : null;

  const o = overview;
  const t = o?.totals;
  const r = o?.runs;
  const l = o?.logins;
  const attempts = l ? l.passed + l.failed : 0;
  const nothing = o && !t.events && !o.uploads.total && !r.ended && !attempts;
  // How sign-ins went: each outcome, with why for those not let in, by the way the app came in.
  const loginRows = (l?.outcomes || []).map((x) => {
    const meta = loginOutcomeOf(x.outcome);
    const why = loginWhy(x.outcome, x.detail);
    return {
      key: `${x.outcome}:${x.detail || ""}:${x.via}`,
      label: `${meta.label}${why ? ` — ${why}` : ""}`,
      note: `by ${viaWords(x.via)}`,
      n: x.attempts,
      icon: meta.icon,
      tone: TONE[meta.severity],
    };
  });
  const breakdowns = o
    ? [
        r.outcomes.length > 0 && (
          <Shares
            key="outcomes"
            title="How booking runs ended"
            units={["run", "runs"]}
            rows={r.outcomes.map((x) => {
              const meta = outcomeOf(x.outcome);
              return { key: x.outcome, label: meta.label, n: x.runs, icon: meta.icon, tone: TONE[meta.severity] };
            })}
            onPick={showEnding}
            pickHint="See these runs one by one"
          />
        ),
        o.versions.length > 0 && (
          <Shares
            key="versions"
            title="App versions"
            units={["device", "devices"]}
            rows={o.versions.map((v) => ({ key: v.version || "none", label: v.version ? `v${v.version}` : "Not said", n: v.devices, version: v.version }))}
            onPick={(v) => v.version && setOnly((x) => ({ ...x, version: v.version }))}
            pickHint="Only this version"
          />
        ),
        o.errors.length > 0 && <Shares key="errors" title="Errors the apps met" units={["error", "errors"]} rows={split(o.errors, "errors")} />,
        o.planOpens.length > 0 && <Shares key="plans" title="Seat plans opened" units={["time", "times"]} rows={split(o.planOpens, "planOpens")} />,
        o.seatmapReads.length > 0 && <Shares key="maps" title="Seat maps read" units={["seat map", "seat maps"]} rows={split(o.seatmapReads, "seatmapReads")} />,
        o.scans.length > 0 && <Shares key="scans" title="How scans ended" units={["scan", "scans"]} rows={split(o.scans, "scans")} />,
        o.locks.length > 0 && <Shares key="locks" title="Why the app locked" units={["lock", "locks"]} rows={split(o.locks, "locks")} />,
      ].filter(Boolean)
    : [];

  return (
    <div className="au">
      {canManage && <UsageRecording notify={notify} onChanged={load} />}

      <section className="card au-controls" aria-label="What to count">
        <div className="au-controls__row">
          <div className="au-field">
            <span>Days</span>
            <SelectButton
              value={range}
              options={RANGES}
              onChange={(e) => e.value !== null && e.value !== undefined && setRange(e.value)}
              allowEmpty={false}
              className="au-range"
            />
          </div>
          {range === "custom" && (
            <label className="au-field" htmlFor="au-days">
              <span>From – to</span>
              <Calendar
                inputId="au-days"
                value={custom}
                onChange={(e) => setCustom(e.value)}
                selectionMode="range"
                readOnlyInput
                showIcon
                maxDate={new Date()}
                dateFormat="d M yy"
                placeholder="Choose the days"
              />
            </label>
          )}
        </div>
        <div className="au-controls__row">
          <label className="au-field au-account" htmlFor="au-account">
            <span>Account</span>
            <AutoComplete
              inputId="au-account"
              value={accountText}
              suggestions={accountsFound}
              completeMethod={findAccount}
              field="name"
              delay={250}
              itemTemplate={(a) => (
                <span className="au-person">
                  <strong>{a.name}</strong> <small>{a.email}</small>
                </span>
              )}
              onChange={(e) => setAccountText(e.value)}
              onSelect={(e) => pickAccount(e.value)}
              placeholder={only.user ? "Another account…" : "Every account — type a name"}
              emptyMessage="No subscriber by that name or email"
              showEmptyMessage
            />
          </label>
          <label className="au-field" htmlFor="au-platform">
            <span>Platform</span>
            <Select
              inputId="au-platform"
              value={only.device ? only.device.platform : platform}
              options={platformOptions}
              onChange={(e) => setPlatform(e.value ?? "")}
              disabled={Boolean(only.device)}
            />
          </label>
          <label className="au-field" htmlFor="au-subscription">
            <span>Subscription</span>
            <Select
              inputId="au-subscription"
              value={subscriptionId}
              options={subscriptionOptions}
              onChange={(e) => setSubscriptionId(e.value ?? "")}
            />
          </label>
          <Button label="Refresh" icon="pi pi-refresh" size="small" text onClick={refresh} loading={loading} className="au-refresh" />
        </div>
        {chips.length > 0 && (
          <div className="au-chips" aria-label="Only">
            <span className="au-muted">Only</span>
            {chips.map((c) => (
              <span className="au-chip" key={c.key}>
                <span>{c.field}:</span>
                <strong>{c.label}</strong>
                <button type="button" aria-label={`Remove ${c.field.toLowerCase()}`} onClick={() => setOnly((x) => ({ ...x, ...c.drop }))}>
                  <i className="pi pi-times" aria-hidden="true" />
                </button>
              </span>
            ))}
            <Button label="Clear all" size="small" text onClick={() => setOnly({})} />
          </div>
        )}
      </section>

      {!canManage && o?.recording === "off" && (
        <p className="au-note">
          <i className="pi pi-info-circle" aria-hidden="true" /> No app records its usage now — what is here was sent before. Sign-ins from the tool are counted all the same.
        </p>
      )}
      {error && <p className="au-warn">{error}</p>}
      {!o && !error && (
        <div className="au-centre">
          <ProgressSpinner style={{ width: 36, height: 36 }} />
        </div>
      )}

      {o && nothing && (
        <section className="card au-empty">
          <i className="pi pi-chart-bar" aria-hidden="true" />
          <h2>Nothing arrived in these days</h2>
          <p className="au-muted">
            {o.recording === "off"
              ? `No app records its usage now.${canManage ? " Choose whose apps record, above." : ""}`
              : "An app that records sends what it did about once a minute while it is open. Try more days, or less narrowing."}
          </p>
        </section>
      )}

      {o && !nothing && (
        <>
          <section className="au-figures" aria-label="In these days">
            <Figure label="Devices" value={t.devices} small={counted(t.accounts, "account")} />
            <Figure
              label="Sign-ins"
              value={l.passed}
              small={`let in · of ${counted(attempts, "attempt")}`}
              title="Calls to the check that let the tool in, by password or saved sign-in"
            />
            <Figure
              label="Failed sign-ins"
              value={l.failed}
              small={attempts ? `${pct(l.failed, attempts)} of attempts` : "none tried"}
              title="Refused, or signed in with nothing valid on the device"
              tone={l.failed ? "warn" : null}
            />
            <Figure label="App opens" value={t.opens} small={`${counted(t.events, "event")} in all`} />
            <Figure label="Railway searches" value={t.searches} small={`${counted(t.seatMaps, "seat map")} · ${counted(t.seatPlanCalls, "seat plan")} from us`} />
            <Figure
              label="Booking runs"
              value={r.ended}
              small={r.ended ? `${count(r.reachedOtp)} reached OTP · ${pct(r.reachedOtp, r.ended)}` : "none ended"}
            />
            <Figure label="Tickets bought" value={r.purchases} small={r.purchases ? `${taka(r.fares)} in fares` : "none seen"} />
            <Figure
              label="BOOK NOW to seats held"
              value={duration(r.medianBookMs)}
              small="the middle run"
              title="Half the runs held their seats faster than this"
            />
            <Figure
              label="BOOK NOW after the opening"
              value={duration(r.medianAfterOpenMs, { early: true })}
              small="the middle run"
              title="How long after booking opened the middle run pressed BOOK NOW"
            />
            <Figure
              label="Slowed down (429)"
              value={t.throttled}
              small={`${counted(t.callErrors, "call")} failed · ${counted(t.errors, "error")}`}
              tone={t.throttled ? "warn" : null}
            />
          </section>

          <section className="card au-chart">
            <div className="au-chart__head">
              <SelectButton
                value={measure}
                options={MEASURES}
                onChange={(e) => e.value && setMeasure(e.value)}
                allowEmpty={false}
                className="au-range"
                aria-label="What the bars count"
              />
            </div>
            <TimeBars
              series={o.days}
              valueKey={measure}
              measure={MEASURES.find((m) => m.value === measure).label}
              detail={DAY_DETAIL[measure] || dayDetail}
              onPick={pickDay}
            />
          </section>

          {breakdowns.length > 0 && <div className="au-grid">{breakdowns}</div>}

          <section className="card au-table">
            <h2 className="au-title">
              Devices <small className="au-muted">· {count(devices?.length || 0)} that sent anything or signed in in these days</small>
            </h2>
            <DataTable value={deviceRows} dataKey="key" size="small" emptyMessage="No device sent anything or signed in in these days.">
              <Column
                header="Account"
                body={(d) => (
                  <span className="au-person">
                    <PersonLink id={d.user.id} name={d.user.name || `Account ${d.user.id}`} />
                    <small>{d.user.email}</small>
                  </span>
                )}
              />
              <Column
                header="Device"
                body={(d) => (
                  <span className="au-person">
                    <span>
                      {d.note || <span className="au-mono">{d.deviceId}</span>}
                      {d.isBlocked && <Tag value="Blocked" severity="danger" className="au-tag" />}
                    </span>
                    <small>{d.platform}</small>
                  </span>
                )}
              />
              <Column
                header="App"
                body={(d) => {
                  const gap = clockGap(d.skewMs);
                  return (
                    <span className="au-person">
                      <span>{d.appVersion ? `v${d.appVersion}` : "—"}</span>
                      <small>{[d.client?.os, d.client?.engine].filter(Boolean).join(" · ")}</small>
                      {gap && <small className="au-tone--warn">{gap}</small>}
                    </span>
                  );
                }}
              />
              <Column header="Last upload" body={(d) => <When value={d.lastUploadAt} />} />
              <Column
                header="Sign-ins"
                headerTooltip="Calls to the check from this device · those that failed · the last"
                body={(d) => (
                  <span className="au-person">
                    <span>
                      {count(d.logins)}
                      {d.loginsFailed > 0 && <span className="au-tone--warn"> · {count(d.loginsFailed)} failed</span>}
                    </span>
                    {d.lastLoginAt && <small title={new Date(d.lastLoginAt).toLocaleString("en-GB")}>last {shortWhen(d.lastLoginAt)}</small>}
                  </span>
                )}
                className="au-num"
              />
              <Column header="Opens" body={(d) => count(d.opens)} className="au-num" />
              <Column
                header="Runs"
                body={(d) => (
                  <span className="au-person">
                    <span>{count(d.runs)}</span>
                    {d.runs > 0 && <small>{count(d.otp)} reached OTP</small>}
                  </span>
                )}
                className="au-num"
              />
              <Column header="Errors" body={(d) => count(d.errors)} className="au-num" />
              <Column
                header="Lost · turned away"
                headerTooltip="Events the app dropped before it could send them · uploads refused"
                body={(d) => (
                  <span className={d.dropped || d.refused ? "au-tone--warn" : "au-muted"}>
                    {count(d.dropped)} · {count(d.refused)}
                  </span>
                )}
                className="au-num"
              />
              <Column
                body={(d) => (
                  <span className="au-actions">
                    <Button
                      icon="pi pi-filter"
                      size="small"
                      text
                      rounded
                      onClick={() =>
                        setOnly((x) => ({
                          ...x,
                          user: { id: d.user.id, name: d.user.name },
                          device: { platform: d.platform, deviceId: d.deviceId, label: d.note || d.deviceId },
                        }))
                      }
                      {...tip("Only this device")}
                    />
                    <Button icon="pi pi-list" size="small" text rounded onClick={() => setEventsOf(d)} {...tip("What its app did")} />
                  </span>
                )}
                className="au-actions-col"
              />
            </DataTable>
          </section>

          <section className="card au-table" ref={runsRef}>
            <div className="au-table__head">
              <h2 className="au-title">
                Booking runs <small className="au-muted">· {count(runs?.pagination.total || 0)}</small>
              </h2>
              <Select
                inputId="au-ending"
                value={runEnding}
                options={RUN_ENDINGS}
                onChange={(e) => setRunEnding(e.value ?? "")}
                className="au-ending"
                aria-label="How they ended"
              />
            </div>
            <DataTable
              value={runs?.runs || []}
              dataKey="id"
              size="small"
              loading={runsLoading}
              onRowClick={(e) => setRunShown(e.data.id)}
              rowClassName={() => "au-clickable"}
              emptyMessage="No booking run in these days."
            >
              <Column header="Ended" body={(x) => <When value={x.endedAt || x.startedAt} />} />
              <Column header="Account" body={(x) => <PersonLink id={x.user.id} name={x.user.name || `Account ${x.user.id}`} />} />
              <Column
                header="Journey"
                body={(x) => (
                  <span className="au-person">
                    <span>{journeyText(x.journey)}</span>
                    {x.seatsWanted ? <small>{x.seatsWanted} seat{x.seatsWanted === 1 ? "" : "s"} wanted</small> : null}
                  </span>
                )}
              />
              <Column
                header="How it ended"
                body={(x) => {
                  const meta = outcomeOf(x.outcome);
                  return (
                    <span className="au-person">
                      <Tag value={meta.label} severity={meta.severity} icon={meta.icon} className="au-tag" />
                      {x.reason && <small>{REASONS[x.reason] || x.reason}</small>}
                    </span>
                  );
                }}
              />
              <Column header="Seats held" body={(x) => (x.held === null ? "—" : `${x.held}${x.need ? ` of ${x.need}` : ""}`)} className="au-num" />
              <Column header="BOOK NOW after opening" body={(x) => duration(x.afterOpenMs, { early: true })} className="au-num" />
              <Column header="To seats held" body={(x) => duration(x.bookMs)} className="au-num" />
              <Column header="Bought" body={(x) => (x.purchasedAt ? (x.fare !== null ? taka(x.fare) : "Yes") : "—")} className="au-num" />
            </DataTable>
            {runs?.pagination.pages > 1 && (
              <Paginator
                first={(runs.pagination.page - 1) * runs.pagination.limit}
                rows={runs.pagination.limit}
                totalRecords={runs.pagination.total}
                onPageChange={(e) => setRunPage(Math.floor(e.first / e.rows) + 1)}
              />
            )}
          </section>
        </>
      )}

      {o && attempts > 0 && (
        <section className="card au-table au-logins">
          <h2 className="au-title">
            Sign-ins from the tool{" "}
            <small className="au-muted">
              · {counted(attempts, "attempt")} · {count(l.passed)} let in · {count(l.failed)} failed
            </small>
          </h2>
          <p className="au-muted au-logins__about">Every time the tool asks to sign in, whether or not its app records usage.</p>
          <ShareList rows={loginRows} wide />
          <h3 className="au-subtitle">The latest failed</h3>
          <DataTable value={l.recentFailures} dataKey="id" size="small" emptyMessage="Every sign-in in these days let the tool in.">
            <Column header="When" body={(f) => <When value={f.at} />} />
            <Column
              header="Account"
              body={(f) =>
                f.user ? (
                  <span className="au-person">
                    <PersonLink id={f.user.id} name={f.user.name || `Account ${f.user.id}`} />
                    <small>{f.user.email}</small>
                  </span>
                ) : (
                  <span className="au-person">
                    <span className="au-mono">{f.email || "—"}</span>
                    <small>{f.email ? "typed — no account" : "no account known"}</small>
                  </span>
                )
              }
            />
            <Column
              header="Device"
              body={(f) => (
                <span className="au-person">
                  <span className="au-mono">{f.deviceId || "—"}</span>
                  <small>{f.platform}</small>
                </span>
              )}
            />
            <Column header="Version" body={(f) => (f.version ? `v${f.version}` : "—")} />
            <Column
              header="Why"
              body={(f) => {
                const meta = loginOutcomeOf(f.outcome);
                const why = loginWhy(f.outcome, f.detail);
                return (
                  <span className="au-person">
                    <Tag value={meta.label} severity={meta.severity} icon={meta.icon} className="au-tag" />
                    <small>
                      {why ? `${why} · ` : ""}by {viaWords(f.via)}
                    </small>
                  </span>
                );
              }}
            />
          </DataTable>
        </section>
      )}

      {o && o.uploads.total > 0 && (
        <section className="card au-table">
          <h2 className="au-title">
            Uploads{" "}
            <small className="au-muted">
              · {count(o.uploads.total)} · {count(o.uploads.refused)} turned away · {counted(o.uploads.dropped, "event")} the apps lost before sending
            </small>
          </h2>
          <ul className="au-answers">
            {o.uploads.byAnswer.map((a) => (
              <li key={`${a.status}:${a.code}`} className={a.status === 200 ? "" : "is-refused"}>
                <strong>{count(a.uploads)}</strong> {uploadAnswer(a.status, a.code)}
                {a.status !== 200 && <small className="au-muted"> ({a.status})</small>}
              </li>
            ))}
          </ul>
          {o.uploads.recentRefusals.length > 0 && (
            <>
              <h3 className="au-subtitle">The latest turned away</h3>
              <DataTable value={o.uploads.recentRefusals} dataKey="id" size="small">
                <Column header="When" body={(u) => <When value={u.at} />} />
                <Column header="Account" body={(u) => (u.user ? <PersonLink id={u.user.id} name={u.user.name} /> : "—")} />
                <Column
                  header="Device"
                  body={(u) => (
                    <span className="au-person">
                      <span className="au-mono">{u.deviceId || "—"}</span>
                      <small>{u.platform}</small>
                    </span>
                  )}
                />
                <Column
                  header="Answer"
                  body={(u) => (
                    <span className="au-person">
                      <span>{uploadAnswer(u.status, u.code)}</span>
                      {refusalReason(u.reason) && <small>{refusalReason(u.reason)}</small>}
                    </span>
                  )}
                />
              </DataTable>
            </>
          )}
        </section>
      )}

      {o && (
        <section className="card au-storage">
          <h2 className="au-title">Room it takes</h2>
          <p>
            The usage tables take <strong>{bytes(o.storage.usageBytes)}</strong> — {pct(o.storage.usageBytes, o.storage.databaseBytes)} of the
            database’s {bytes(o.storage.databaseBytes)}, as MySQL last measured it.
          </p>
          <span className="au-shares__bar au-storage__bar" aria-hidden="true">
            <span style={{ width: `${o.storage.databaseBytes ? (o.storage.usageBytes / o.storage.databaseBytes) * 100 : 0}%` }} />
          </span>
          <ul className="au-storage__tables">
            {o.storage.tables.map((x) => (
              <li key={x.name}>
                <span>{TABLES[x.name]?.(o.keepDays) || x.name}</span>
                {/* MySQL's estimate, which lags: nothing said rather than "about 0" for a table that has rows. */}
                <small className="au-muted">{x.rows > 0 ? `about ${counted(x.rows, "row")}` : ""}</small>
                <strong>{bytes(x.bytes)}</strong>
              </li>
            ))}
          </ul>
        </section>
      )}

      <UsageRunDialog runId={runShown} onHide={closeRun} notify={notify} />
      <UsageEventsDialog of={eventsOf} scope={scope} onHide={closeEvents} notify={notify} />
    </div>
  );
}
