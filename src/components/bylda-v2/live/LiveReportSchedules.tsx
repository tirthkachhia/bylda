import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { repsQuery } from "@/lib/queries";
import { coachingPreferencesQuery } from "@/lib/coaching/preferences";
import { useWorkspace } from "../context";
import { Action, Field, Notice } from "../primitives";
import { QueryState } from "./QueryState";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;
type Schedule = {
  id: string;
  rep_id: string;
  days: number;
  cadence: "daily" | "weekly";
  time_zone: string;
  next_run_at: string;
  enabled: boolean;
  last_error: string | null;
  last_report_id: string | null;
  version: number;
};
export function LiveReportSchedules() {
  const { service, go } = useWorkspace(),
    c = service.context!;
  const q = useQuery({
      queryKey: ["report-schedules", c.organizationId, c.manager ? null : c.representativeId],
      queryFn: async ({ signal }): Promise<Schedule[]> => {
        const rows: Schedule[] = [];
        for (let offset = 0; ; offset += 500) {
          let query = db
            .from("coaching_report_schedules")
            .select(
              "id,rep_id,days,cadence,time_zone,next_run_at,enabled,last_error,last_report_id,version",
            )
            .eq("organization_id", c.organizationId);
          if (!c.manager) query = query.eq("rep_id", c.representativeId);
          const { data, error } = await query
            .order("next_run_at")
            .order("id")
            .range(offset, offset + 499)
            .abortSignal(signal);
          if (error) throw error;
          if (!Array.isArray(data)) throw new Error("Schedule history is unavailable.");
          rows.push(...data);
          if (data.length < 500) return rows;
        }
      },
    }),
    reps = useQuery(repsQuery(c.organizationId)),
    preferences = useQuery(coachingPreferencesQuery(c.organizationId));
  const [rep, setRep] = useState(""),
    [days, setDays] = useState(7),
    [cadence, setCadence] = useState("weekly"),
    [zone, setZone] = useState(""),
    [first, setFirst] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const creationId = useRef(crypto.randomUUID());
  async function save(previous?: Schedule) {
    setBusy(true);
    setError("");
    try {
      const { error } = await db.rpc("save_coaching_report_schedule", {
        p_org: c.organizationId,
        p_rep: previous?.rep_id ?? rep,
        p_days: previous?.days ?? days,
        p_cadence: previous?.cadence ?? cadence,
        p_time_zone: previous?.time_zone ?? (zone || preferences.data?.time_zone || "UTC"),
        p_first_local: previous ? null : first || null,
        p_id: previous?.id ?? creationId.current,
        p_version: previous?.version ?? 0,
        p_enabled: previous ? !previous.enabled : true,
      });
      if (error) throw error;
      if (!previous) creationId.current = crypto.randomUUID();
      await q.refetch();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Schedule could not save.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section>
      <h2>Report schedules</h2>
      <Notice>
        Recurrence follows the selected local clock across daylight-saving changes. With no
        first-run time, weekly schedules start Monday at 08:00; daily schedules start at the next
        08:00. Report source windows remain rolling UTC periods.
      </Notice>
      <QueryState pending={q.isPending} error={q.error} retry={q.refetch}>
        {q.data?.length === 0 && <p>No report schedules yet.</p>}
        {q.data?.map((s) => (
          <article key={s.id} className="b2-card">
            <h3>
              {reps.data?.find((r) => r.id === s.rep_id)?.name ?? "Authorized representative"} ·{" "}
              {s.cadence}
            </h3>
            <p>
              {s.days}-day report · {s.enabled ? "Enabled" : "Paused"} · next{" "}
              {new Intl.DateTimeFormat(undefined, {
                dateStyle: "medium",
                timeStyle: "short",
                timeZone: s.time_zone,
              }).format(new Date(s.next_run_at))}{" "}
              ({s.time_zone})
            </p>
            {s.last_error && <p role="alert">{s.last_error}</p>}
            {s.last_report_id && (
              <button
                className="b2-link"
                onClick={() => go("report", undefined, s.last_report_id!)}
              >
                Read last saved publication
              </button>
            )}
            {c.manager && (
              <Action disabled={busy} onClick={() => void save(s)}>
                {s.enabled ? "Pause schedule" : "Resume schedule"}
              </Action>
            )}
          </article>
        ))}
      </QueryState>
      {c.manager && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <Field label="Representative">
            <select required value={rep} onChange={(e) => setRep(e.target.value)}>
              <option value="">Choose a representative</option>
              {reps.data?.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Cadence">
            <select value={cadence} onChange={(e) => setCadence(e.target.value)}>
              <option value="weekly">Weekly</option>
              <option value="daily">Daily</option>
            </select>
          </Field>
          <Field label="Days of source evidence">
            <input
              required
              type="number"
              min={1}
              max={365}
              value={days}
              onChange={(e) => setDays(Number(e.target.value))}
            />
          </Field>
          <Field label="IANA time zone">
            <input
              required
              value={zone || preferences.data?.time_zone || "UTC"}
              onChange={(e) => setZone(e.target.value)}
            />
          </Field>
          <Field label="First local run (optional)">
            <input type="datetime-local" value={first} onChange={(e) => setFirst(e.target.value)} />
          </Field>
          <button className="b2-action" disabled={busy || !rep} type="submit">
            {busy ? "Saving…" : "Create schedule"}
          </button>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
