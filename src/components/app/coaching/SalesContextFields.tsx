import { MethodLibrary } from "./MethodLibrary";
import { useRef, useState } from "react";
import { BookOpen, ChartNoAxesColumn, ChevronDown, Upload } from "lucide-react";
import {
  salesLimits,
  type SalesContext,
} from "../../../../supabase/functions/_shared/coaching/sales-context";
import { readReference } from "@/lib/coaching/sales-references";
import "./sales-context.css";

export function SalesContextFields({
  value,
  change,
  importing,
  onImport,
  readOnly = false,
}: {
  value: SalesContext;
  change: (update: (previous: SalesContext) => SalesContext) => void;
  importing: boolean;
  onImport: (pending: boolean) => void;
  readOnly?: boolean;
}) {
  const [error, setError] = useState("");
  const reads = useRef(0);
  const update = (key: keyof SalesContext, text: string | boolean) =>
    change((previous) => ({ ...previous, [key]: text }));
  async function load(file: File, key: "playbook" | "wins") {
    if (reads.current++ === 0) {
      setError("");
      onImport(true);
    }
    try {
      const next = [value[key].trim(), await readReference(file, key)].filter(Boolean).join("\n");
      if (next.length > salesLimits[key])
        throw new Error(
          "This would exceed the text limit. Shorten the current notes or file first.",
        );
      update(key, next);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to read this file.");
    } finally {
      if (--reads.current === 0) onImport(false);
    }
  }
  const notes = (key: "playbook" | "wins") => {
    const playbook = key === "playbook";
    return (
      <div className="sales-notes">
        <label htmlFor={"sales-" + key}>
          {playbook ? <BookOpen size={16} /> : <ChartNoAxesColumn size={16} />}
          {playbook ? "Playbook or script" : "What has converted"}
        </label>
        <textarea
          id={"sales-" + key}
          rows={4}
          maxLength={salesLimits[key]}
          value={value[key]}
          onChange={(e) => update(key, e.target.value)}
          placeholder={
            playbook
              ? "Discovery: Ask how the buyer handles missed estimates today."
              : "Referrals often book a demo after we walk through a real estimate."
          }
        />
        <div className="sales-file">
          {!readOnly && (
            <label>
              <Upload size={14} /> {playbook ? "Add TXT or MD" : "Add CSV, TXT or MD"}
              <input
                type="file"
                accept={playbook ? ".txt,.md" : ".csv,.txt,.md"}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) void load(file, key);
                }}
              />
            </label>
          )}
          <small>
            {value[key].length.toLocaleString()} / {salesLimits[key].toLocaleString()}
          </small>
        </div>
      </div>
    );
  };
  return (
    <fieldset className="sales-fields" disabled={readOnly || importing}>
      <label>
        Industry
        <input
          required
          maxLength={salesLimits.industry}
          placeholder="Home services"
          value={value.industry}
          onChange={(e) => update("industry", e.target.value)}
        />
      </label>
      <label>
        What do you sell?
        <textarea
          required
          rows={2}
          maxLength={salesLimits.offer}
          placeholder="We install heat pumps with a five-year maintenance plan."
          value={value.offer}
          onChange={(e) => update("offer", e.target.value)}
        />
      </label>
      <div className="sales-pair">
        <label>
          Ideal buyer <small>Optional</small>
          <input
            maxLength={salesLimits.buyer}
            placeholder="Homeowners replacing an old furnace"
            value={value.buyer}
            onChange={(e) => update("buyer", e.target.value)}
          />
        </label>
        <label>
          Coaching goal <small>Optional</small>
          <input
            maxLength={salesLimits.goal}
            placeholder="Book more site visits"
            value={value.goal}
            onChange={(e) => update("goal", e.target.value)}
          />
        </label>
      </div>
      <details className="sales-extra">
        <summary>
          <span>
            Team examples <small>Optional, recommended</small>
          </span>
          <ChevronDown size={17} />
        </summary>
        <p>
          Use material you can share with your team and Bylda’s coaching model. Remove personal
          details. Saved versions remain in your workspace history.
        </p>
        {notes("playbook")}
        <MethodLibrary value={value} change={change} />
        {notes("wins")}
        <p>
          For CSVs, use <b>lead source</b> and <b>outcome</b> columns. Only won and lost counts by
          source enter the notes. These examples cannot verify a sale or change a grade.
        </p>
        {error && <p role="alert">{error}</p>}
        <label className="sales-switch">
          <input
            type="checkbox"
            checked={value.enabled}
            onChange={(e) => update("enabled", e.target.checked)}
          />
          Use these examples in coaching
        </label>
        <p>
          Turn this off to keep the notes saved and coach with the offer, buyer and goal alone. Call
          grades always use conversation evidence.
        </p>
      </details>
      {importing && <p role="status">Reading file…</p>}
    </fieldset>
  );
}
