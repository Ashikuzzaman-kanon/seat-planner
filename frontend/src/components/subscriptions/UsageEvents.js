"use client";

import { useCallback, useEffect, useState } from "react";
import { Dialog } from "primereact/dialog";
import { Dropdown } from "primereact/dropdown";
import { Paginator } from "primereact/paginator";
import { ProgressSpinner } from "primereact/progressspinner";
import { count, eventWords, fetchUsageEvents, journeyText, outcomeOf, REASONS } from "@/lib/usage";

/** "20 Dec, 09:00:02" in Dhaka — to the second, which is what a step-by-step needs. */
export const stamp = (iso) =>
  iso
    ? new Date(iso).toLocaleString("en-GB", {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        timeZone: "Asia/Dhaka",
      })
    : "—";

/** The few things worth reading in a line, before the whole of what was sent. */
function gist(event) {
  const d = event.data || {};
  const bits = [];
  if (event.outcome) bits.push(event.type === "run.end" ? outcomeOf(event.outcome).label : event.outcome);
  if (d.reason && REASONS[d.reason]) bits.push(REASONS[d.reason]);
  else if (typeof d.reason === "string") bits.push(d.reason);
  if (event.type === "error" && d.source) bits.push(`${d.source}${d.op ? ` ${d.op}` : ""}: ${d.code || ""}${d.status ? ` (${d.status})` : ""}`);
  if (typeof d.message === "string" && d.message) bits.push(`“${d.message}”`);
  const journey = journeyText(event.journey);
  if (journey !== "—") bits.push(journey);
  return bits.join(" · ");
}

/**
 * Events one under another, oldest or newest first as given: when, what, and
 * everything the app sent about it behind a fold.
 */
export function EventList({ events, showRun = true }) {
  if (!events.length) return null;
  return (
    <ol className="au-events">
      {events.map((e) => {
        const line = gist(e);
        return (
          <li key={e.id}>
            <time className="au-events__at" dateTime={e.at}>
              {stamp(e.at)}
            </time>
            <div className="au-events__what">
              <strong>{eventWords(e.type)}</strong>
              {line && <span>{line}</span>}
              <small className="au-muted">
                {[
                  e.appVersion && `v${e.appVersion}`,
                  e.win !== null && e.win !== undefined && `window ${e.win}`,
                  e.acct && `railway ${e.acct}`,
                  showRun && e.runId && `run ${e.runId}`,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </small>
              {e.data && Object.keys(e.data).length > 0 && (
                <details className="au-events__data">
                  <summary>What it sent</summary>
                  <pre>{JSON.stringify(e.data, null, 2)}</pre>
                </details>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/**
 * One account's events — or one device's — in the span, newest first, a page
 * at a time; narrowed to one kind if asked. Events are kept `keepDays`, so a
 * longer span shows only the latest of them.
 */
export default function UsageEventsDialog({ of, scope, onHide, notify }) {
  const [data, setData] = useState(null);
  const [type, setType] = useState(null);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [shownOf, setShownOf] = useState(of);

  // A different device starts from the top, every kind — set before the fetch, so there is one.
  if (of !== shownOf) {
    setShownOf(of);
    setType(null);
    setPage(1);
    setData(null);
  }

  const load = useCallback(async () => {
    if (!of) return;
    setLoading(true);
    try {
      setData(
        await fetchUsageEvents(
          { ...scope, userId: of.user.id, deviceId: of.deviceId, platform: of.platform },
          { page, type }
        )
      );
    } catch (err) {
      notify("error", "Could not load the events", err.message);
    } finally {
      setLoading(false);
    }
  }, [of, scope, page, type, notify]);

  useEffect(() => {
    load();
  }, [load]);

  const types = (data?.types || []).map((t) => ({ value: t.type, label: `${eventWords(t.type)} (${count(t.events)})` }));
  const pagination = data?.pagination;

  return (
    <Dialog
      header={of ? `What ${of.user.name || "this account"}’s app did` : ""}
      visible={Boolean(of)}
      onHide={onHide}
      className="au-dialog"
      style={{ width: "min(46rem, 96vw)" }}
      dismissableMask
    >
      {of && (
        <div className="au-dialog__body">
          <p className="au-muted au-dialog__lead">
            {[of.note || of.deviceId, of.platform].filter(Boolean).join(" · ")} — events are kept {data?.keepDays ?? "…"} days, so a
            longer span shows only the latest.
          </p>
          <label className="au-field" htmlFor="au-events-type">
            <span>Kind</span>
            <Dropdown
              inputId="au-events-type"
              value={type}
              options={types}
              onChange={(e) => {
                setType(e.value || null);
                setPage(1);
              }}
              placeholder="Every kind"
              showClear
            />
          </label>
          {loading && !data ? (
            <div className="au-centre">
              <ProgressSpinner style={{ width: 32, height: 32 }} />
            </div>
          ) : data?.events.length ? (
            <EventList events={data.events} />
          ) : (
            <p className="au-muted">No events in these days.</p>
          )}
          {pagination?.pages > 1 && (
            <Paginator
              first={(pagination.page - 1) * pagination.limit}
              rows={pagination.limit}
              totalRecords={pagination.total}
              onPageChange={(e) => setPage(Math.floor(e.first / e.rows) + 1)}
            />
          )}
        </div>
      )}
    </Dialog>
  );
}
