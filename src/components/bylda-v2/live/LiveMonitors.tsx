import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { repsQuery } from "@/lib/queries";
import {
  behaviorDefinitionsQuery,
  coachingWrite,
  type SourceMeasurement,
} from "@/lib/bylda-v2/development-service";
import { useWorkspace } from "../context";
import { Action, Empty, Field, Go, Notice, Section } from "../primitives";
import { QueryState } from "./QueryState";
import { FingerprintView, Position } from "../visualizations";
import { landscapeQuery, landscapeFingerprint } from "@/lib/bylda-v2/landscape";
import { isAskUuid } from "../../../../supabase/functions/_shared/coaching/ask-context";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;
type Monitor = {
  id: string;
  definition_id: string;
  participant_ids: string[];
  window_days: number;
  threshold: number;
  enabled: boolean;
  version: number;
  last_state: string;
  last_checked_at: string | null;
  definition: {
    label: string;
    version: number;
    behavior_key: string;
    source_family: string;
  } | null;
};
export function ConfiguredLandscape() {
  const { service, location, sourceFilter } = useWorkspace(),
    c = service.context!;
  const [localDays, setLocalDays] = useState(30);
  const days = sourceFilter?.days ?? localDays,
    setDays = sourceFilter?.setDays ?? setLocalDays;
  const selectedRep = c.manager
    ? isAskUuid(location.id)
      ? location.id
      : (sourceFilter?.repId ?? null)
    : c.representativeId;
  const q = useQuery(landscapeQuery(c.organizationId, selectedRep ?? null, days));
  const [selected, setSelected] = useState(location.id ?? "");
  const current = q.data?.find((x) => x.behavior === selected) ?? q.data?.[0];
  return (
    <>
      <div className="b2-toolbar">
        <Field label="Source window">
          <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
            <option value={30}>Last 30 days</option>
            <option value={60}>Last 60 days</option>
            <option value={90}>Last 90 days</option>
          </select>
        </Field>
        <span className="b2-spacer" />
        <Go area="development" view="methodology">
          Methodology
        </Go>
      </div>
      <div className="b2-intelligence-layout">
        <Section title="Behavioral landscape" meta="observed / eligible opportunities">
          <QueryState pending={q.isPending} error={q.error} retry={q.refetch}>
            {!q.data?.length ? (
              <Notice>
                No behavior mapping has been approved yet. Existing source observations remain
                available below.
              </Notice>
            ) : (
              <div className="b2-table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Behavior</th>
                      <th>Current sample</th>
                      <th>Previous period</th>
                      <th>Change</th>
                    </tr>
                  </thead>
                  <tbody>
                    {q.data.map((x) => (
                      <tr key={x.behavior} aria-selected={current?.behavior === x.behavior}>
                        <th>
                          <button
                            className="b2-text-button"
                            onClick={() => setSelected(x.behavior)}
                          >
                            {x.label}
                          </button>
                        </th>
                        <td>
                          <Position
                            value={x.current.rateAvailable ? x.current : null}
                            color={x.behavior}
                          />
                          <small className="b2-meta">{x.current.calls} calls</small>
                        </td>
                        <td>
                          <Position value={x.comparable ? x.previous : null} color={x.behavior} />
                        </td>
                        <td className="b2-count">
                          {x.comparable
                            ? `${Math.round(100 * (x.current.observed / x.current.eligible - x.previous.observed / x.previous.eligible))}pp`
                            : "Not comparable"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </QueryState>
          <Notice>
            Selected model-extracted events, not exhaustive exposure. Period differences are
            descriptive, not an effect attributed to coaching.
          </Notice>
        </Section>
        <aside className="b2-inspector" aria-label="Selected behavior">
          <p className="b2-meta">SELECTED BEHAVIOR</p>
          <h2>{current?.label ?? "Behavioral profile"}</h2>
          <FingerprintView values={landscapeFingerprint(q.data)} />
          {current && (
            <>
              <p>
                {current.current.observed} occurrences / {current.current.eligible} eligible
                selected events · {current.current.calls} calls.
              </p>
              <p className="b2-meta">Definition v{current.definitionVersion}</p>
              <Notice>{current.limitation}</Notice>
            </>
          )}
          <Go area="development" view="create">
            Plan an objective
          </Go>
        </aside>
      </div>
    </>
  );
}

export function LiveMonitors() {
  const { service } = useWorkspace(),
    c = service.context!,
    qc = useQueryClient();
  const q = useQuery({
      queryKey: ["v2-monitors", c.organizationId],
      queryFn: async ({ signal }): Promise<Monitor[]> => {
        const rows: Monitor[] = [];
        for (let from = 0; ; from += 500) {
          const { data, error } = await db
            .from("coaching_behavior_monitors")
            .select(
              "id,definition_id,participant_ids,window_days,threshold,enabled,version,last_state,last_checked_at,definition:coaching_behavior_definitions(label,version,behavior_key,source_family)",
            )
            .eq("organization_id", c.organizationId)
            .eq("user_id", c.userId)
            .order("created_at", { ascending: false })
            .order("id")
            .range(from, from + 499)
            .abortSignal(signal);
          if (error) throw error;
          rows.push(...data);
          if (data.length < 500) return rows;
        }
      },
    }),
    definitions = useQuery(behaviorDefinitionsQuery(c.organizationId)),
    reps = useQuery(repsQuery(c.organizationId));
  const [definition, setDefinition] = useState(""),
    [participants, setParticipants] = useState<string[]>(c.manager ? [] : [c.representativeId!]),
    [windowDays, setWindowDays] = useState(30),
    [threshold, setThreshold] = useState(50),
    [reviewed, setReviewed] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const action = useRef({ id: crypto.randomUUID(), key: crypto.randomUUID() }),
    keys = useRef(new Map<string, string>());
  async function save(previous?: Monitor) {
    setBusy(true);
    setError("");
    try {
      const actionId = previous ? `${previous.id}:${previous.version}` : "create",
        key = previous ? (keys.current.get(actionId) ?? crypto.randomUUID()) : action.current.key;
      keys.current.set(actionId, key);
      const input = previous
        ? { enabled: !previous.enabled }
        : {
            definitionId: definition,
            participantIds: participants,
            windowDays,
            threshold: threshold / 100,
            reviewed,
          };
      await coachingWrite(
        "save_coaching_monitor",
        {
          p_org: c.organizationId,
          p_id: previous?.id ?? action.current.id,
          p_version: previous?.version ?? 0,
          p_input: input,
          p_key: key,
        },
        c.organizationId,
        key,
      );
      if (!previous) {
        action.current = { id: crypto.randomUUID(), key: crypto.randomUUID() };
        setReviewed(false);
      }
      await qc.invalidateQueries({ queryKey: ["v2-monitors", c.organizationId] });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Monitor could not save.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Section title="Monitored intelligence">
      <QueryState pending={q.isPending} error={q.error} retry={q.refetch}>
        {!q.data?.length ? (
          <Empty title="No monitors configured" />
        ) : (
          q.data.map((m) => (
            <article className="b2-card" key={m.id}>
              <h3>
                {m.definition?.label ?? "Retained behavior definition"} ·{" "}
                {m.enabled ? "enabled" : "paused"}
              </h3>
              <p>
                Watch{" "}
                {m.definition?.source_family === "canonical" &&
                m.definition.behavior_key === "premature"
                  ? "above"
                  : "below"}{" "}
                {Math.round(Number(m.threshold) * 100)}% observed within eligible selected events
                over {m.window_days} days. Evidence minimums and source context are required.
              </p>
              <p>
                Last valid state: {m.last_state} · last check:{" "}
                {m.last_checked_at ?? "not yet evaluated"}
              </p>
              <Action disabled={busy} onClick={() => void save(m)}>
                {m.enabled ? "Pause" : "Resume"}
              </Action>
            </article>
          ))
        )}
      </QueryState>
      <details>
        <summary>Create a monitor</summary>
        <Notice>
          A monitor tracks an approved definition’s selected-event sample. It does not monitor all
          exposure or infer a commercial outcome. An in-app notice is created only when a valid
          sample crosses below your watch level; muted notification types remain muted.
        </Notice>
        <Field label="Approved definition">
          <select
            value={definition}
            onChange={(e) => {
              setDefinition(e.target.value);
              setReviewed(false);
            }}
          >
            <option value="">Choose a definition</option>
            {definitions.data?.map((d) => (
              <option key={d.id} value={d.id}>
                {d.label} · v{d.version}
              </option>
            ))}
          </select>
        </Field>
        {c.manager && (
          <fieldset>
            <legend>Authorized participants</legend>
            {reps.data?.map((r) => (
              <label className="b2-checkbox" key={r.id}>
                <input
                  type="checkbox"
                  checked={participants.includes(r.id)}
                  onChange={(e) => {
                    setParticipants((p) =>
                      e.target.checked ? [...p, r.id] : p.filter((id) => id !== r.id),
                    );
                    setReviewed(false);
                  }}
                />
                {r.name}
              </label>
            ))}
          </fieldset>
        )}
        <Field label="Rolling source days">
          <input
            type="number"
            min={1}
            max={180}
            value={windowDays}
            onChange={(e) => {
              setWindowDays(Number(e.target.value));
              setReviewed(false);
            }}
          />
        </Field>
        <Field
          label={`Watch ${definitions.data?.find((rule) => rule.id === definition)?.behavior_key === "premature" && definitions.data?.find((rule) => rule.id === definition)?.source_family === "canonical" ? "above" : "below"} observed opportunity share (%)`}
        >
          <input
            type="number"
            min={0}
            max={100}
            value={threshold}
            onChange={(e) => {
              setThreshold(Number(e.target.value));
              setReviewed(false);
            }}
          />
        </Field>
        <label className="b2-checkbox">
          <input
            type="checkbox"
            checked={reviewed}
            onChange={(e) => setReviewed(e.target.checked)}
          />
          I reviewed the scope, source limitation and watch level.
        </label>
        <Action
          disabled={!reviewed || !definition || !participants.length || busy}
          onClick={() => void save()}
        >
          Confirm monitor
        </Action>
      </details>
      {error && <p role="alert">{error}</p>}
    </Section>
  );
}
