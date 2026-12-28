import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { salesDb } from "@/lib/bylda-v2/sales-service";
import { matchCallLog, type MissingTime, type TimeMatch } from "@/lib/coaching/call-time-log";

// Read only missing records already in this admin's current report. Never send
// the CSV, other columns or unmatched provider identifiers to the database.
async function records(org: string, ids: string[]) {
  const rows: MissingTime[] = [];
  for (let i = 0; i < ids.length; i += 50) {
    const batch = ids.slice(i, i + 50);
    const { data, error } = await supabase
      .from("calls" as never)
      .select("id,created_at,filename:metadata->>recording_name")
      .eq("organization_id", org)
      .in("id", batch)
      .is("started_at", null)
      .eq("excluded_from_metrics", false);
    if (error || !data) throw new Error("Could not verify the missing times. Refresh the calls.");
    rows.push(...(data as unknown as MissingTime[]).filter((row) => batch.includes(row.id)));
  }
  return rows;
}

export function RepairCallTimes({ org, ids }: { org: string; ids: string[] }) {
  const client = useQueryClient();
  const [matches, setMatches] = useState<TimeMatch[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const current = matches.filter((m) => ids.includes(m.id));
  async function preview(file: File) {
    setBusy(true);
    setConfirmed(false);
    setMatches([]);
    setMessage("");
    try {
      if (file.size > 2_000_000) throw new Error("Choose a CSV under 2 MB.");
      const next = matchCallLog(await file.text(), await records(org, ids));
      setMatches(next);
      setMessage(
        next.length
          ? next.length + " of " + ids.length + " missing times matched."
          : "No unique matches. Check call IDs and time zones.",
      );
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Could not read the call log.");
    } finally {
      setBusy(false);
    }
  }
  async function save() {
    if (busy || !confirmed || !current.length || current.length !== matches.length) return;
    setBusy(true);
    setMessage("");
    setConfirmed(false);
    let saved = 0;
    try {
      for (const match of current) {
        const { error } = await salesDb().rpc("complete_coaching_call_source", {
          p_org: org,
          p_call: match.id,
          p_rep: null,
          p_started_at: match.time,
        });
        if (error) break;
        saved++;
      }
    } catch {
      /* A lost receipt requires a refresh before any retry. */
    } finally {
      setMatches([]);
      setMessage(
        saved === current.length
          ? "Saved " + saved + " verified call times."
          : saved + " saves confirmed. Check the refreshed list before retrying.",
      );
      await client.invalidateQueries();
      setBusy(false);
    }
  }
  return (
    <details>
      <summary>Restore missing call times from a log</summary>
      <p className="sale-note">
        Use a CSV with Call SID and Start Time, including the time zone. Only unique matches to
        recording filenames in this view are eligible. The file stays in your browser.
      </p>
      <input
        aria-label="Choose call log"
        type="file"
        accept=".csv,text/csv"
        disabled={busy}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void preview(file);
        }}
      />
      <p role="status">{busy ? "Checking call times…" : message}</p>
      {matches.length > 0 && current.length !== matches.length && (
        <p role="alert">Calls changed. Select the file again.</p>
      )}
      {current.length > 0 && current.length === matches.length && (
        <div className="sale-form">
          <ul className="max-h-56 overflow-auto" aria-label="Matched call times">
            {current.map((m) => (
              <li key={m.id}>
                …{m.suffix} ·{" "}
                <time dateTime={m.time}>{m.time.replace("T", " ").replace(".000Z", "Z")}</time>
              </li>
            ))}
          </ul>
          <label>
            <input
              type="checkbox"
              checked={confirmed}
              disabled={busy}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            I verified these UTC times against the source. This can change coaching history and
            reporting periods.
          </label>
          <button type="button" onClick={() => void save()} disabled={busy || !confirmed}>
            Save verified times ({current.length})
          </button>
        </div>
      )}
    </details>
  );
}
