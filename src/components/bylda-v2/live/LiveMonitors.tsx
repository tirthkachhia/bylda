import { behaviorLabels, type BehaviorKey } from "@/lib/bylda-v2/types";
import { Plus, X } from "lucide-react";
import { useId, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { repsQuery } from "@/lib/queries";
import { behaviorDefinitionsQuery, coachingWrite } from "@/lib/bylda-v2/development-service";
import { useWorkspace } from "../context";
import { Action, Empty, Field, Notice, Section } from "../primitives";
import { QueryState } from "./QueryState";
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
  const editorId = useId();
  const [creating, setCreating] = useState(false);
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
    <Section
      title="Monitors"
      action={
        <button
          type="button"
          className={creating ? "figma-button" : "figma-button figma-button-primary"}
          aria-controls={editorId}
          aria-expanded={creating}
          onClick={() => setCreating((open) => !open)}
        >
          {creating ? <X aria-hidden size={16} /> : <Plus aria-hidden size={16} />}
          {creating ? "Close" : "Create a monitor"}
        </button>
      }
    >
      <div id={editorId} hidden={!creating} className="b2-card">
        <Notice>
          Monitors use sampled opportunities, not every call or sales outcome. You’ll get an in-app
          alert when a valid sample crosses your watch level, unless notifications are muted.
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
                {d.label}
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
      </div>
      {error && <p role="alert">{error}</p>}
      <QueryState pending={q.isPending} error={q.error} retry={q.refetch}>
        {!q.data?.length
          ? !creating && (
              <Empty title="No monitors yet">
                Get notified when a behavior crosses your watch level.
              </Empty>
            )
          : q.data.map((m) => (
              <article className="b2-card" key={m.id}>
                <h3>
                  {m.definition?.source_family === "canonical"
                    ? behaviorLabels[m.definition.behavior_key as BehaviorKey]
                    : (m.definition?.label ?? "Behavior")}{" "}
                  · {m.enabled ? "enabled" : "paused"}
                </h3>
                <p>
                  Alert me when the rate is{" "}
                  {m.definition?.source_family === "canonical" &&
                  m.definition.behavior_key === "premature"
                    ? "above"
                    : "below"}{" "}
                  {Math.round(Number(m.threshold) * 100)}% over {m.window_days} days.
                </p>
                <p>
                  {m.last_checked_at
                    ? "Last checked " +
                      new Date(m.last_checked_at).toLocaleDateString() +
                      " · " +
                      m.last_state.replaceAll("_", " ")
                    : "Waiting for the first check."}
                </p>
                <Action disabled={busy} onClick={() => void save(m)}>
                  {m.enabled ? "Pause" : "Resume"}
                </Action>
              </article>
            ))}
      </QueryState>
    </Section>
  );
}
