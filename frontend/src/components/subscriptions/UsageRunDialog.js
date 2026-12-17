"use client";

import { useEffect, useState } from "react";
import { Dialog } from "primereact/dialog";
import { ProgressSpinner } from "primereact/progressspinner";
import { Tag } from "primereact/tag";
import PersonLink from "@/components/people/PersonLink";
import { EventList, stamp } from "./UsageEvents";
import { duration, fetchUsageRun, journeyText, outcomeOf, PHASES, REASONS, taka } from "@/lib/usage";

/**
 * One booking run: who ran it, for which journey, how it ended and how long
 * each part took — the phases it went through, and every event the app sent
 * about it while those are kept.
 */
export default function UsageRunDialog({ runId, onHide, notify }) {
  const [data, setData] = useState(null);

  useEffect(() => {
    if (!runId) return;
    let live = true;
    setData(null);
    fetchUsageRun(runId)
      .then((answer) => live && setData(answer))
      .catch((err) => {
        notify("error", "Could not load the run", err.message);
        onHide();
      });
    return () => {
      live = false;
    };
  }, [runId, notify, onHide]);

  const run = data?.run;
  const end = run?.detail?.end || {};
  const start = run?.detail?.start || {};
  const timeline = Array.isArray(end.timeline) ? end.timeline.filter((s) => Array.isArray(s) && s.length >= 2) : [];
  const outcome = run ? outcomeOf(run.outcome) : null;

  return (
    <Dialog
      header="Booking run"
      visible={Boolean(runId)}
      onHide={onHide}
      className="au-dialog"
      style={{ width: "min(46rem, 96vw)" }}
      dismissableMask
    >
      {!run ? (
        <div className="au-centre">
          <ProgressSpinner style={{ width: 32, height: 32 }} />
        </div>
      ) : (
        <div className="au-dialog__body">
          <div className="au-run__head">
            <Tag value={outcome.label} severity={outcome.severity} icon={outcome.icon} />
            {run.reason && <span>{REASONS[run.reason] || run.reason}</span>}
            {run.phase && run.outcome !== "otp" && <small className="au-muted">while {PHASES[run.phase]?.toLowerCase() || run.phase}</small>}
          </div>
          {typeof end.message === "string" && end.message && <blockquote className="au-run__message">{end.message}</blockquote>}

          <dl className="au-facts">
            <div>
              <dt>Account</dt>
              <dd>
                <PersonLink id={run.user.id} name={run.user.name || `Account ${run.user.id}`} />
                <small className="au-muted">
                  {[run.acct && `railway ${run.acct}`, run.win !== null && run.win !== undefined && `window ${run.win}`].filter(Boolean).join(" · ")}
                </small>
              </dd>
            </div>
            <div>
              <dt>Device</dt>
              <dd>
                {run.platform}
                <small className="au-muted au-mono">{run.deviceId}</small>
              </dd>
            </div>
            <div>
              <dt>Journey</dt>
              <dd>
                {journeyText(run.journey)}
                {run.seatsWanted ? <small className="au-muted">{run.seatsWanted} seat{run.seatsWanted === 1 ? "" : "s"} wanted</small> : null}
              </dd>
            </div>
            <div>
              <dt>App</dt>
              <dd>
                {run.appVersion ? `v${run.appVersion}` : "—"}
                <small className="au-muted">
                  {[start.method === "url" ? "started from a link" : start.method === "form" ? "started from the form" : null, run.armed && run.bookAt ? `armed for ${run.bookAt}` : null]
                    .filter(Boolean)
                    .join(" · ")}
                </small>
              </dd>
            </div>
            <div>
              <dt>Started</dt>
              <dd>{stamp(run.startedAt)}</dd>
            </div>
            <div>
              <dt>Ended</dt>
              <dd>{stamp(run.endedAt)}</dd>
            </div>
            <div>
              <dt>Seats held</dt>
              <dd>
                {run.held ?? "—"}
                {run.need ? ` of ${run.need}` : ""}
                {run.attempts ? <small className="au-muted">{run.attempts} search{run.attempts === 1 ? "" : "es"}</small> : null}
              </dd>
            </div>
            <div>
              <dt>Bought</dt>
              <dd>
                {run.purchasedAt ? (
                  <>
                    {run.fare !== null ? taka(run.fare) : "Yes"}
                    <small className="au-muted">{stamp(run.purchasedAt)}</small>
                  </>
                ) : (
                  <span className="au-muted">Not seen</span>
                )}
              </dd>
            </div>
          </dl>

          <div className="au-times" aria-label="How long it took">
            <div>
              <span>Whole run</span>
              <strong>{duration(run.totalMs)}</strong>
            </div>
            <div>
              <span>BOOK NOW after the opening</span>
              <strong>{duration(run.afterOpenMs, { early: true })}</strong>
            </div>
            <div>
              <span>BOOK NOW to seats held</span>
              <strong>{duration(run.bookMs)}</strong>
            </div>
            <div>
              <span>Seats held to the OTP page</span>
              <strong>{duration(run.toOtpMs)}</strong>
            </div>
          </div>

          {timeline.length > 0 && (
            <section>
              <h3 className="au-dialog__title">What it went through</h3>
              <ol className="au-phases">
                {timeline.map(([phase, ms], i) => {
                  const next = timeline[i + 1];
                  return (
                    <li key={`${phase}-${i}`}>
                      <span>{PHASES[phase] || phase}</span>
                      <small className="au-muted">
                        at {duration(ms)}
                        {next ? ` · ${duration(next[1] - ms)}` : ""}
                      </small>
                    </li>
                  );
                })}
              </ol>
            </section>
          )}

          <section>
            <h3 className="au-dialog__title">Step by step</h3>
            {data.events.length ? (
              <EventList events={data.events} showRun={false} />
            ) : (
              <p className="au-muted">Its events are no longer kept — they go after {data.keepDays} days. The run itself stays.</p>
            )}
          </section>
        </div>
      )}
    </Dialog>
  );
}
