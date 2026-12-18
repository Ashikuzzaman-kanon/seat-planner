"use client";

import { useEffect, useMemo, useState } from "react";
import { Dialog } from "primereact/dialog";
import { Button } from "primereact/button";
import { Checkbox } from "primereact/checkbox";
import { InputText } from "primereact/inputtext";
import { ProgressSpinner } from "primereact/progressspinner";
import Select from "@/components/ui/Select";
import { trainNamesApi } from "@/lib/reference";
import { copyTrainPlans, listPlans } from "@/lib/plans";
import "./plan.css";
import "./copy-train.css";

const STATUS_WORDS = { draft: "saved as a draft", pending: "sent for approval", approved: "approved" };
const keyOf = (coachNo) => String(coachNo || "").trim().toUpperCase();

/**
 * A train's seat plans copied to another train, all at once: a new plan on
 * the other train for each coach ticked — the approved plan's layout, type
 * and class — under the coach number shown, which can be changed. A coach the
 * other train has a plan for already is left unticked and said (a new number
 * typed ticks it); ticked as it is, the server skips it and says so, and
 * copies the rest. The copies take the new
 * train's end stations as their From/To labels. Drafts, or submitted too.
 */
export default function CopyTrainDialog({ visible, onHide, onCopied, canSubmit, canApprove }) {
  const [trains, setTrains] = useState([]);
  const [fromId, setFromId] = useState(null);
  const [toId, setToId] = useState(null);
  const [sources, setSources] = useState(null); // the approved plans of the train copied from
  const [taken, setTaken] = useState(new Set()); // coach numbers the other train has a plan for
  const [picks, setPicks] = useState({}); // planId -> { on, coachNo }
  const [submit, setSubmit] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [answer, setAnswer] = useState(null);

  useEffect(() => {
    if (visible && !trains.length) trainNamesApi.list().then(setTrains).catch((err) => setError(err.message));
  }, [visible, trains.length]);

  // The plans of the train to copy from: approved ones, not an open copy of one.
  useEffect(() => {
    setSources(null);
    if (!fromId) return;
    let live = true;
    listPlans({ trainNameId: fromId, status: "approved" })
      .then((plans) => {
        if (!live) return;
        const list = plans.filter((p) => !p.revisionOfId).sort((a, b) => String(a.coachNo).localeCompare(String(b.coachNo), "en", { numeric: true }));
        setSources(list);
      })
      .catch((err) => live && setError(err.message));
    return () => {
      live = false;
    };
  }, [fromId]);

  // The coach numbers the train to copy to has a plan for, whatever its state.
  useEffect(() => {
    setTaken(new Set());
    if (!toId) return;
    let live = true;
    listPlans({ trainNameId: toId })
      .then((plans) => live && setTaken(new Set(plans.filter((p) => !p.revisionOfId).map((p) => keyOf(p.coachNo)))))
      .catch((err) => live && setError(err.message));
    return () => {
      live = false;
    };
  }, [toId]);

  // Every coach ticked, under its own number — but one the other train has already.
  useEffect(() => {
    setPicks(Object.fromEntries((sources || []).map((p) => [p.id, { on: !taken.has(keyOf(p.coachNo)), coachNo: p.coachNo || "" }])));
  }, [sources, taken]);

  const ticked = (sources || []).filter((p) => picks[p.id]?.on);
  const twice = useMemo(() => {
    const seen = new Map();
    for (const p of sources || []) {
      if (!picks[p.id]?.on) continue;
      const key = keyOf(picks[p.id].coachNo);
      seen.set(key, (seen.get(key) || 0) + 1);
    }
    return new Set([...seen].filter(([, n]) => n > 1).map(([k]) => k));
  }, [sources, picks]);

  const trainOptions = trains.map((t) => ({ label: t.name, value: t.id }));
  const toName = trains.find((t) => t.id === toId)?.name;
  const fromName = trains.find((t) => t.id === fromId)?.name;
  const allOn = Boolean(sources?.length) && sources.every((p) => picks[p.id]?.on);
  const pick = (id, change) => setPicks((x) => ({ ...x, [id]: { ...x[id], ...change } }));

  const copy = async () => {
    setBusy(true);
    setError(null);
    try {
      const done = await copyTrainPlans({
        fromTrainNameId: fromId,
        toTrainNameId: toId,
        coaches: ticked.map((p) => ({ planId: p.id, coachNo: picks[p.id].coachNo.trim() || null })),
        submit: canSubmit && submit,
      });
      setAnswer(done);
      if (done.results.some((r) => r.ok)) onCopied?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const close = () => {
    setAnswer(null);
    setError(null);
    setFromId(null);
    setToId(null);
    setSubmit(false);
    onHide();
  };

  const noteOf = (p) => {
    const key = keyOf(picks[p.id]?.coachNo);
    if (!key) return { tone: "bad", text: "Needs a coach number" };
    if (taken.has(key)) {
      const then = picks[p.id]?.on ? "it will be skipped" : "give it another number to copy it";
      return { tone: "warn", text: `${toName} has ${picks[p.id].coachNo.trim()} already — ${then}` };
    }
    if (picks[p.id]?.on && twice.has(key)) return { tone: "bad", text: "Chosen twice — the second is skipped" };
    return null;
  };

  return (
    <Dialog header="Copy a train's seat plans" visible={visible} onHide={close} style={{ width: "min(48rem, 95vw)" }} className="pe-dialog ct-dialog">
      <div className="pe-dialog__body">
        <p className="pe-muted">
          A new plan on the other train for each coach you tick, with its approved layout, type and class. The plans copied are not changed.
        </p>
        <div className="ct-trains">
          <div className="pe-field">
            <label htmlFor="ct-from">Copy from</label>
            <Select
              inputId="ct-from"
              value={fromId}
              options={trainOptions}
              filter
              onChange={(e) => {
                setFromId(e.value ?? null);
                if (e.value === toId) setToId(null);
              }}
              placeholder="Choose a train"
              disabled={busy || Boolean(answer)}
            />
          </div>
          <i className="pi pi-arrow-right ct-arrow" aria-hidden="true" />
          <div className="pe-field">
            <label htmlFor="ct-to">Copy to</label>
            <Select
              inputId="ct-to"
              value={toId}
              options={trainOptions.filter((o) => o.value !== fromId)}
              filter
              onChange={(e) => setToId(e.value ?? null)}
              placeholder="Choose a train"
              disabled={busy || Boolean(answer)}
            />
          </div>
        </div>

        {fromId && !sources && (
          <div className="ct-centre">
            <ProgressSpinner style={{ width: 28, height: 28 }} />
          </div>
        )}
        {sources && sources.length === 0 && <p className="pe-problem pe-problem--warn">{fromName} has no approved seat plan to copy.</p>}
        {sources && sources.length > 0 && !answer && (
          <div className="ct-table-wrap">
            <table className="ct-table">
              <thead>
                <tr>
                  <th className="ct-tick">
                    <Checkbox
                      inputId="ct-all"
                      aria-label={allOn ? "Untick every coach" : "Tick every coach"}
                      checked={allOn}
                      onChange={(e) => setPicks((x) => Object.fromEntries(Object.entries(x).map(([id, v]) => [id, { ...v, on: e.checked }])))}
                      disabled={busy}
                    />
                  </th>
                  <th>Coach</th>
                  <th>Type · class</th>
                  <th>Coach no{toName ? ` on ${toName}` : ""}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {sources.map((p) => {
                  const note = toId || !keyOf(picks[p.id]?.coachNo) ? noteOf(p) : null;
                  return (
                    <tr key={p.id} className={picks[p.id]?.on ? "" : "is-off"}>
                      <td className="ct-tick">
                        <Checkbox
                          inputId={`ct-pick-${p.id}`}
                          aria-label={`Copy coach ${p.coachNo}`}
                          checked={Boolean(picks[p.id]?.on)}
                          onChange={(e) => pick(p.id, { on: e.checked })}
                          disabled={busy}
                        />
                      </td>
                      <td>
                        <label htmlFor={`ct-pick-${p.id}`} className="ct-coach">
                          {p.coachNo}
                        </label>
                      </td>
                      <td className="ct-muted">{[p.coachType?.name, p.coachClass?.name].filter(Boolean).join(" · ") || "—"}</td>
                      <td>
                        <InputText
                          value={picks[p.id]?.coachNo ?? ""}
                          onChange={(e) => pick(p.id, { coachNo: e.target.value, on: true })}
                          aria-label={`Coach number for the copy of ${p.coachNo}`}
                          className="ct-no p-inputtext-sm"
                          maxLength={50}
                          disabled={busy}
                        />
                      </td>
                      <td className={note ? `ct-note is-${note.tone}` : "ct-note"}>{note?.text}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {!answer && sources?.length > 0 && (
          <>
            {canSubmit && (
              <div className="pe-check">
                <Checkbox inputId="ct-submit" checked={submit} onChange={(e) => setSubmit(e.checked)} disabled={busy} />
                <label htmlFor="ct-submit">
                  Submit them too{" "}
                  <span className="pe-muted">— {canApprove ? "you approve plans, so they are approved at once" : "they wait for approval"}</span>
                </label>
              </div>
            )}
            <p className="pe-muted">Their From/To labels become {toName ? `${toName}'s` : "the new train's"} end stations.</p>
          </>
        )}

        {answer && (
          <>
            <p>
              {answer.results.filter((r) => r.ok).length} of {answer.results.length} copied to <strong>{answer.train.name}</strong>.
            </p>
            <ul className="pe-results">
              {answer.results.map((r) => (
                <li key={r.sourceId} className={r.ok ? "is-ok" : "is-bad"}>
                  <i className={`pi ${r.ok ? "pi-check" : "pi-times"}`} aria-hidden="true" />
                  <strong>{r.coachNo || "—"}</strong> —{" "}
                  {r.ok ? <a href={`/dashboard/plans/${r.id}`}>{STATUS_WORDS[answer.status] || answer.status}</a> : `skipped: ${r.reason}`}
                </li>
              ))}
            </ul>
          </>
        )}
        {error && <p className="pe-problem pe-problem--bad">{error}</p>}
      </div>
      <div className="pe-dialog__foot">
        {answer ? (
          <Button label="Done" onClick={close} />
        ) : (
          <>
            <Button label="Cancel" text onClick={close} />
            <Button
              label={ticked.length ? `Copy ${ticked.length} coach${ticked.length === 1 ? "" : "es"}` : "Copy"}
              icon="pi pi-copy"
              onClick={copy}
              loading={busy}
              disabled={!fromId || !toId || !ticked.length}
            />
          </>
        )}
      </div>
    </Dialog>
  );
}
