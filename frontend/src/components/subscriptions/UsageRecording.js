"use client";

import { useCallback, useEffect, useState } from "react";
import { SelectButton } from "primereact/selectbutton";
import { AutoComplete } from "primereact/autocomplete";
import { Button } from "primereact/button";
import PersonLink from "@/components/people/PersonLink";
import When from "@/components/ui/When";
import { tip } from "@/components/ui/tip";
import {
  fetchUsageRecording,
  findUsageCandidates,
  pickUsageAccount,
  RECORDING_MODES,
  setUsageRecording,
  unpickUsageAccount,
} from "@/lib/usage";

const SAID = {
  off: "No app sends its usage. What was sent before stays.",
  chosen: "Only the apps of the accounts below send their usage.",
  everyone: "Every subscriber’s app sends its usage.",
};

/**
 * Whose apps record what they do — for whoever manages subscriptions.
 *
 * Nothing is asked of the subscriber: their app learns it from its next
 * check, and starts or stops sending by itself. An account counts while it
 * holds a subscription, and for the grace days after one ends, so the app can
 * still send what it kept.
 */
export default function UsageRecording({ notify, onChanged }) {
  const [data, setData] = useState(null);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [typed, setTyped] = useState("");
  const [suggestions, setSuggestions] = useState([]);

  const load = useCallback(async () => {
    try {
      setData(await fetchUsageRecording());
    } catch (err) {
      notify("error", "Could not load whom the apps record", err.message);
    }
  }, [notify]);

  useEffect(() => {
    load();
  }, [load]);

  const change = async (mode) => {
    if (!mode || mode === data?.mode) return;
    setSaving(true);
    try {
      const next = await setUsageRecording(mode);
      setData(next);
      notify("success", "Recording changed", RECORDING_MODES.find((m) => m.value === mode)?.label);
      onChanged?.();
    } catch (err) {
      notify("error", "Could not change it", err.message);
    } finally {
      setSaving(false);
    }
  };

  const find = async (e) => {
    try {
      const found = await findUsageCandidates(e.query);
      setSuggestions(found.filter((a) => !a.picked));
    } catch (err) {
      setSuggestions([]);
      notify("error", "Could not search accounts", err.message);
    }
  };

  const pick = async (account) => {
    setBusyId(account.id);
    try {
      setData(await pickUsageAccount(account.id));
      setTyped("");
      notify("success", "Picked", `${account.name}’s app records from its next check`);
      onChanged?.();
    } catch (err) {
      notify("error", "Could not pick them", err.message);
    } finally {
      setBusyId(null);
    }
  };

  const unpick = async (account) => {
    setBusyId(account.id);
    try {
      setData(await unpickUsageAccount(account.id));
      notify("info", "No longer picked", account.name);
      onChanged?.();
    } catch (err) {
      notify("error", "Could not take them off", err.message);
    } finally {
      setBusyId(null);
    }
  };

  if (!data) return null;
  const accounts = data.accounts || [];

  return (
    <section className="card au-recording" aria-labelledby="au-recording-title">
      <div className="au-recording__head">
        <div>
          <h2 id="au-recording-title">Whose apps record their usage</h2>
          <p className="au-muted">
            {SAID[data.mode]} Subscribers do nothing: each app learns this from its next check. An account counts while it
            holds a subscription, and for {data.graceDays} day{data.graceDays === 1 ? "" : "s"} after one ends.
          </p>
        </div>
        <SelectButton
          value={data.mode}
          options={RECORDING_MODES}
          optionLabel="label"
          optionValue="value"
          onChange={(e) => change(e.value)}
          allowEmpty={false}
          disabled={saving}
          className="au-modes"
          aria-label="Whose apps record"
        />
      </div>

      {(data.mode === "chosen" || accounts.length > 0) && (
        <div className="au-picked">
          {data.mode !== "chosen" && (
            <p className="au-muted au-picked__note">
              <i className="pi pi-info-circle" aria-hidden="true" /> These accounts count only while “Picked accounts” is chosen.
            </p>
          )}
          {accounts.length > 0 ? (
            <ul className="au-picked__list">
              {accounts.map((a) => (
                <li key={a.id}>
                  <span className="au-person">
                    <PersonLink id={a.id} name={a.name} />
                    <small>{a.email}</small>
                  </span>
                  <small className="au-muted au-picked__by">
                    Picked{a.addedBy ? ` by ${a.addedBy.name}` : ""}, <When value={a.addedAt} time={false} />
                  </small>
                  <Button
                    icon="pi pi-times"
                    size="small"
                    text
                    rounded
                    severity="secondary"
                    loading={busyId === a.id}
                    onClick={() => unpick(a)}
                    {...tip(`Stop recording ${a.name}`)}
                  />
                </li>
              ))}
            </ul>
          ) : (
            <p className="au-muted au-picked__none">No account picked yet — until one is, no app sends anything.</p>
          )}
          <label className="au-picked__add" htmlFor="au-pick">
            <span>Pick an account</span>
            <AutoComplete
              inputId="au-pick"
              value={typed}
              suggestions={suggestions}
              completeMethod={find}
              field="name"
              delay={250}
              itemTemplate={(a) => (
                <span className="au-person">
                  <strong>{a.name}</strong> <small>{a.email}</small>
                </span>
              )}
              onChange={(e) => setTyped(e.value)}
              onSelect={(e) => pick(e.value)}
              disabled={busyId !== null}
              placeholder="Name or email of a subscriber"
              emptyMessage="No subscriber by that name or email"
              showEmptyMessage
            />
          </label>
        </div>
      )}
    </section>
  );
}
