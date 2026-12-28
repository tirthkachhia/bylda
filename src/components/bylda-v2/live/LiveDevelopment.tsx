import { AssignmentDelivery, DeliveryNotice } from "@/components/app/coaching/AssignmentDelivery";
import { estimateDays } from "@/lib/bylda-v2/sales";

import { useRef, useState } from "react";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useWorkspace } from "../context";
import { Action, Empty, Field, Go, Modal, Notice, Section, Tabs } from "../primitives";
import { QueryState } from "./QueryState";
import { FocusReview } from "./FocusReview";
import { nextFocus } from "@/lib/bylda-v2/focus-review";
import { behaviorKeys, behaviorLabels, type BehaviorKey } from "@/lib/bylda-v2/types";
import {
  behaviorDefinitionsQuery,
  loadObjectives,
  previewObjective,
  saveLiveObjective,
  acknowledgeObjective,
  checkCoachingWrite,
  type LiveObjective,
  type SourceMeasurement,
} from "@/lib/bylda-v2/development-service";
import { repsQuery, organizationMembersQuery } from "@/lib/queries";
import { CoachingAssignments } from "@/components/app/coaching/CoachingAssignments";
import { supabase } from "@/integrations/supabase/client";
import { ActionOutcomeError } from "@/lib/bylda-v2/action-error";
import { LiveMonitors } from "./LiveMonitors";

export function LiveDevelopment() {
  const { service, location, go } = useWorkspace(),
    c = service.context!,
    qc = useQueryClient();
  const presetBehavior = behaviorKeys.find((key) => location.view === `create:${key}`);
  const tab =
    location.view === "methodology" && c.manager
      ? "Methodology"
      : location.view === "monitors"
        ? "Monitors"
        : location.view === "assignments"
          ? "Assignments"
          : "Focus areas";
  const creating = location.view === "create" || !!presetBehavior;
  const setCreating = (open: boolean) => go("development", open ? "create" : "focus");
  const q = useInfiniteQuery({
    queryKey: ["v2-objectives", c.organizationId],
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) => loadObjectives(c.organizationId, pageParam, signal),
    getNextPageParam: (page, pages) => (page.length === 50 ? pages.length * 50 : undefined),
    refetchInterval: (query) =>
      tab === "Focus areas" && !creating && query.state.data?.pages.length === 1 ? 60_000 : false,
    refetchIntervalInBackground: false,
  });
  return (
    <>
      <h1 className="sr-only">Coaching</h1>
      <div className="b2-focus-toolbar">
        <Tabs
          items={
            c.manager
              ? ["Focus areas", "Assignments", "Monitors", "Methodology"]
              : ["Focus areas", "Assignments", "Monitors"]
          }
          value={tab}
          onChange={(v) => go("development", v === "Focus areas" ? "focus" : v.toLowerCase())}
        />
        {tab === "Focus areas" && (
          <div className="b2-toolbar">
            <Action primary onClick={() => setCreating(true)}>
              New focus
            </Action>
            <Action
              onClick={() => {
                void q.refetch();
                void qc.invalidateQueries({ queryKey: ["focus-evidence", c.organizationId] });
                void qc.invalidateQueries({ queryKey: ["sales-evidence", c.organizationId] });
              }}
            >
              Refresh measurements
            </Action>
          </div>
        )}
      </div>
      {tab === "Assignments" ? (
        <>
          <Notice>
            Finishing coaching marks the follow-up done. We check behavior on later calls.
          </Notice>
          <CoachingAssignments assignmentId={location.id} />
        </>
      ) : tab === "Monitors" ? (
        <LiveMonitors />
      ) : tab === "Methodology" ? (
        <BehaviorDefinitions />
      ) : (
        <>
          <QueryState pending={q.isPending} error={q.error} retry={q.refetch}>
            {!q.data?.pages.flat().length ? (
              <section className="ph-card ph-start">
                <h2>Start a coaching plan</h2>
                <p>Pick one behavior to practice and use later calls to see what changed.</p>
                <ol>
                  {[
                    "Identify a behavior",
                    "Review examples",
                    "Set a focus",
                    "Measure progress",
                  ].map((step, i) => (
                    <li key={step}>
                      <span>{i + 1}</span>
                      {step}
                    </li>
                  ))}
                </ol>
                <div className="b2-actions">
                  <Action primary onClick={() => go("home")}>
                    See recommended focus
                  </Action>
                  <Go area="calls">Explore calls</Go>
                </div>
              </section>
            ) : (
              <ObjectiveList
                objectives={q.data.pages.flat()}
                requested={location.view === "focus" ? location.id : undefined}
              />
            )}
            {q.hasNextPage && (
              <Action disabled={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>
                Load more focus areas
              </Action>
            )}
          </QueryState>
        </>
      )}
      <Modal
        title="Set coaching focus"
        description="Choose one behavior and when to check it."
        open={creating}
        onClose={() => setCreating(false)}
      >
        <ObjectivePlanner
          presetBehavior={presetBehavior}
          presetRepId={presetBehavior ? location.id : undefined}
          onSaved={async (id) => {
            // Navigation remounts this view and cancels its in-flight reads.
            await qc.invalidateQueries({ queryKey: ["v2-objectives", c.organizationId] });
            go("development", "focus", id);
          }}
        />
      </Modal>
    </>
  );
}

function ObjectivePlanner({
  onSaved,
  presetBehavior,
  presetRepId,
}: {
  onSaved: (id: string) => Promise<void>;
  presetBehavior?: BehaviorKey;
  presetRepId?: string;
}) {
  const { service } = useWorkspace(),
    c = service.context!,
    definitions = useQuery(behaviorDefinitionsQuery(c.organizationId)),
    reps = useQuery(repsQuery(c.organizationId));
  const [title, setTitle] = useState(presetBehavior ? behaviorLabels[presetBehavior] : ""),
    [definitionChoice, setDefinition] = useState<string>(),
    [participants, setParticipants] = useState<string[]>(
      c.manager ? (presetRepId ? [presetRepId] : []) : [c.representativeId!],
    ),
    [targetChoice, setTarget] = useState<number>(),
    [until, setUntil] = useState(new Date(Date.now() + 42 * 86400000).toISOString().slice(0, 10)),
    [baseline, setBaseline] = useState<SourceMeasurement | null>(null),
    [reviewed, setReviewed] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [uncertain, setUncertain] = useState(false);
  const action = useRef({ id: crypto.randomUUID(), key: crypto.randomUUID() });
  const definition =
    definitionChoice ??
    definitions.data?.find(
      (item) => item.behavior_key === presetBehavior && item.source_family === "canonical",
    )?.id ??
    "";
  const chosen = definitions.data?.find((d) => d.id === definition);
  const minimum = Math.max(15, chosen?.minimum_events ?? 0);
  const target = targetChoice ?? minimum;
  const reset = () => {
    setBaseline(null);
    setReviewed(false);
  };
  async function preview() {
    setBusy(true);
    setError("");
    try {
      setBaseline(await previewObjective(c.organizationId, definition, participants));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Baseline could not load.");
    } finally {
      setBusy(false);
    }
  }
  async function save() {
    if (!baseline || !reviewed) return;
    setBusy(true);
    setError("");
    try {
      await saveLiveObjective(
        c.organizationId,
        action.current.id,
        0,
        {
          title,
          definitionId: definition,
          participantIds: participants,
          targetEligible: target,
          observationEnd: `${until}T23:59:59Z`,
          status: c.manager ? "assigned" : "draft",
          reviewed: true,
          baselineEventIds: baseline.eventIds,
        },
        action.current.key,
      );
      await onSaved(action.current.id);
    } catch (e) {
      setUncertain(e instanceof ActionOutcomeError && e.outcome === "uncertain");
      setError(e instanceof Error ? e.message : "Objective could not save.");
    } finally {
      setBusy(false);
    }
  }
  async function reconcile() {
    setBusy(true);
    try {
      const receipt = await checkCoachingWrite(c.organizationId, action.current.key);
      if (receipt?.status === "success") {
        await onSaved(action.current.id);
        return;
      }
      setUncertain(false);
      setError("No committed action is recorded yet. Retry the unchanged plan using the same key.");
    } catch {
      setError("Status is still unavailable. Keep this plan open and check again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <QueryState
      pending={definitions.isPending || reps.isPending}
      error={definitions.error ?? reps.error}
      retry={() => Promise.all([definitions.refetch(), reps.refetch()])}
    >
      {!definitions.data?.length ? (
        <Notice>
          No approved behavior mapping is configured. An owner or admin can publish a versioned
          methodology before a measured objective is assigned. Existing coaching assignments remain
          available.
        </Notice>
      ) : (
        <>
          <fieldset disabled={busy || uncertain}>
            <Field label="Focus name">
              <input maxLength={300} value={title} onChange={(e) => setTitle(e.target.value)} />
            </Field>
            <Field label="Behavior">
              <select
                value={definition}
                onChange={(e) => {
                  setDefinition(e.target.value);
                  setTarget(undefined);
                  reset();
                }}
              >
                <option value="">Choose a behavior</option>
                {definitions.data.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.label}
                  </option>
                ))}
              </select>
            </Field>
            {chosen && (
              <p>
                Practice on the next 5 opportunities. To measure progress, each period needs at
                least {minimum} opportunities across {Math.max(3, chosen.minimum_calls ?? 3)} calls.
              </p>
            )}
            {c.manager && (
              <fieldset>
                <legend>Who is working on this?</legend>
                {reps.data?.map((r) => (
                  <label className="b2-checkbox" key={r.id}>
                    <input
                      type="checkbox"
                      checked={participants.includes(r.id)}
                      onChange={(e) => {
                        setParticipants((p) =>
                          e.target.checked ? [...p, r.id] : p.filter((id) => id !== r.id),
                        );
                        reset();
                      }}
                    />
                    {r.name}
                  </label>
                ))}
              </fieldset>
            )}
            <Field label="Opportunities before measuring progress">
              <input
                type="number"
                min={chosen?.minimum_events ?? 5}
                max={10000}
                value={target}
                onChange={(e) => {
                  setTarget(Number(e.target.value));
                  setReviewed(false);
                }}
              />
            </Field>
            {target < minimum && (
              <p role="status">
                This is an early check-in. Comparing progress needs {minimum} opportunities.
              </p>
            )}
            <Field label="Track calls through (UTC)">
              <input
                type="date"
                value={until}
                onChange={(e) => {
                  setUntil(e.target.value);
                  setReviewed(false);
                }}
              />
            </Field>
            <Action disabled={!definition || !participants.length} onClick={() => void preview()}>
              Review baseline
            </Action>
            {baseline && (
              <>
                <p>
                  Last 60 days · Done in {baseline.observed} of {baseline.eligible} chances across{" "}
                  {baseline.calls} calls.
                </p>
                {baseline.eligible > 0 && (
                  <p className="b2-meta">
                    At this pace, about {estimateDays(baseline.eligible, target)} days for {target}{" "}
                    opportunities.
                  </p>
                )}
                {(baseline.sampleAdequate === false ||
                  baseline.eligible < minimum ||
                  baseline.calls < Math.max(3, chosen?.minimum_calls ?? 3)) && (
                  <Notice>Practice only. Collect a larger baseline before measuring change.</Notice>
                )}

                {c.manager && (
                  <DeliveryNotice
                    people={reps.data?.filter((r) => participants.includes(r.id)) ?? []}
                  />
                )}
                <label className="b2-checkbox">
                  <input
                    type="checkbox"
                    checked={reviewed}
                    onChange={(e) => setReviewed(e.target.checked)}
                  />
                  I checked the behavior, participants and dates.
                </label>
                <Action
                  primary
                  disabled={!reviewed || !title.trim() || target < (chosen?.minimum_events ?? 5)}
                  onClick={() => void save()}
                >
                  {c.manager ? "Confirm assignment" : "Save personal draft for manager review"}
                </Action>
              </>
            )}
          </fieldset>
          {uncertain && (
            <Action disabled={busy} onClick={() => void reconcile()}>
              Check original action status
            </Action>
          )}
          {error && <p role="alert">{error}</p>}
        </>
      )}
    </QueryState>
  );
}

function ObjectiveList({
  objectives,
  requested,
}: {
  objectives: LiveObjective[];
  requested?: string;
}) {
  const { service } = useWorkspace();
  const reps = useQuery(repsQuery(service.context!.organizationId));
  const [selected, setSelected] = useState<string | undefined>(
    () => requested ?? nextFocus(objectives)?.id,
  );
  const current = selected ? objectives.find((item) => item.id === selected) : objectives[0];
  return (
    <>
      <div className="b2-table-scroll b2-objectives">
        <table aria-label="Coaching focus areas">
          <thead>
            <tr>
              <th>Representative</th>
              <th>Objective</th>
              <th>Progress</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {objectives.map((o) => (
              <tr key={o.id} data-selected={current === o} onClick={() => setSelected(o.id)}>
                <td>
                  {o.scope === "personal_projection"
                    ? "You"
                    : reps.data
                        ?.filter((r) => o.participantIds.includes(r.id))
                        .map((r) => r.name)
                        .join(", ") || "Team"}
                </td>
                <td>
                  <button onClick={() => setSelected(o.id)} aria-pressed={current === o}>
                    {o.title}
                  </button>
                </td>
                <td className="b2-count">
                  {o.followUp?.eligible ?? 0} of {o.targetEligible} chances
                </td>
                <td>
                  {o.status === "observing"
                    ? "Running"
                    : o.status === "assigned"
                      ? "Assigned"
                      : o.status.charAt(0).toUpperCase() + o.status.slice(1).replaceAll("_", " ")}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {current ? (
        <ObjectiveCard key={current.id + ":" + current.version} objective={current} />
      ) : (
        <p role="status">
          This focus is outside the loaded list. Load more focus areas or select another one.
        </p>
      )}
    </>
  );
}
const transitions: Record<string, string[]> = {
  draft: ["assigned"],
  accepted: ["observing"],
  observing: ["review"],
  review: ["completed", "observing"],
  completed: ["follow-up"],
  "follow-up": ["monitoring"],
  monitoring: ["review"],
  disputed: ["review"],
};
function ObjectiveCard({ objective: o }: { objective: LiveObjective }) {
  const { service } = useWorkspace(),
    c = service.context!,
    qc = useQueryClient();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [reviewed, setReviewed] = useState(false);
  const roster = useQuery(repsQuery(c.organizationId));
  const keys = useRef(new Map<string, string>());
  async function change(status: string) {
    const actionId = `${o.id}:${o.version}:${status}`,
      key = keys.current.get(actionId) ?? crypto.randomUUID();
    keys.current.set(actionId, key);
    setBusy(true);
    setError("");
    try {
      if (status === "acknowledge") await acknowledgeObjective(c.organizationId, o, key);
      else await saveLiveObjective(c.organizationId, o.id, o.version, { status, reviewed }, key);
      await qc.invalidateQueries({ queryKey: ["v2-objectives", c.organizationId] });
    } catch (e) {
      setError(e instanceof Error ? e.message : "The objective could not update.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <article className="b2-section b2-objective-detail">
      <p className="b2-meta">
        {o.scope === "personal_projection"
          ? "Your focus"
          : roster.data
              ?.filter((r) => o.participantIds.includes(r.id))
              .map((r) => r.name)
              .join(", ") || "Team focus"}{" "}
        · {o.status.replaceAll("_", " ")}
      </p>
      <h2>{o.title}</h2>
      {!o.baseline.definitionId && (
        <p>
          {o.baseline.observed}/{o.baseline.eligible} before ·{" "}
          {o.followUp
            ? o.followUp.observed + "/" + o.followUp.eligible + " later"
            : "Awaiting calls"}
        </p>
      )}
      {service.context!.manager && o.canManage && o.status !== "draft" && (
        <AssignmentDelivery
          people={roster.data?.filter((r) => o.participantIds.includes(r.id)) ?? []}
          view="focus"
          id={o.id}
          title={o.title}
          due={"Track through · " + o.activeWindowEnd.slice(0, 10) + " UTC"}
          note={
            "Practice " + behaviorLabels[o.behavior] + " · " + o.targetEligible + " opportunities"
          }
        />
      )}
      <FocusReview objective={o} />

      <p className="b2-meta">
        {o.status !== "completed" && (
          <span className="b2-measurements" style={{ display: "inline" }}>
            {o.followUp?.eligible ?? 0} of {o.targetEligible} opportunities ·{" "}
          </span>
        )}
        {o.status === "completed" && o.result?.followUp
          ? "Review through "
          : "Observation window ends "}
        {new Date(
          o.status === "completed" && o.result?.followUp
            ? o.result.followUp.period.end
            : o.activeWindowEnd,
        ).toLocaleDateString(undefined, { timeZone: "UTC" })}{" "}
        UTC
      </p>
      {o.status === "assigned" &&
        !o.acknowledged &&
        c.representativeId &&
        o.participantIds.includes(c.representativeId) && (
          <Action disabled={busy} onClick={() => void change("acknowledge")}>
            Acknowledge this assignment
          </Action>
        )}
      {o.canManage && (
        <>
          <label className="b2-checkbox">
            <input
              type="checkbox"
              checked={reviewed}
              onChange={(e) => setReviewed(e.target.checked)}
            />
            I checked the findings.
          </label>
          {(transitions[o.status] ?? []).map((s) => (
            <Action
              key={s}
              disabled={
                busy ||
                !reviewed ||
                (["review", "completed"].includes(s) &&
                  (o.followUp?.eligible ?? 0) < o.targetEligible)
              }
              onClick={() => void change(s)}
            >
              {s === "assigned"
                ? "Confirm assignment"
                : s === "completed"
                  ? "Done"
                  : s === "observing" && o.status === "review"
                    ? "Adjust and keep checking"
                    : `Move to ${s}`}
            </Action>
          ))}
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <details>
        <summary>Focus history</summary>
        {o.history.map((h, i) => (
          <p key={i}>
            {h.status.replaceAll("_", " ")} · {new Date(h.at).toLocaleString()}
          </p>
        ))}
      </details>
    </article>
  );
}

function BehaviorDefinitions() {
  const { service } = useWorkspace(),
    c = service.context!,
    q = useQuery(behaviorDefinitionsQuery(c.organizationId)),
    members = useQuery(organizationMembersQuery(c.organizationId));
  const canApprove = ["owner", "admin"].includes(
    members.data?.find((m) => m.user_id === c.userId)?.role ?? "",
  );
  const [key, setKey] = useState("clarification"),
    [definition, setDefinition] = useState(""),
    [family, setFamily] = useState("objection_resolution"),
    [stage, setStage] = useState(""),
    [minimum, setMinimum] = useState(5),
    [calls, setCalls] = useState(3),
    [approved, setApproved] = useState(false),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function publish() {
    setBusy(true);
    setError("");
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase as any).rpc("publish_coaching_behavior_definition", {
        p_org: c.organizationId,
        p_key: key,
        p_label: behaviorLabels[key as keyof typeof behaviorLabels],
        p_definition: definition,
        p_family: family,
        p_stages: stage ? [stage] : [],
        p_minimum_events: minimum,
        p_minimum_calls: calls,
      });
      if (error) throw error;
      await q.refetch();
      setApproved(false);
      setDefinition("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "The definition could not be published.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <h2>How behaviors are checked</h2>
      <Notice>
        We check four behaviors against the transcript. We compare periods only when each has at
        least 15 chances across 3 or more calls. Existing focus areas keep their original rules.
      </Notice>
      <QueryState pending={q.isPending} error={q.error} retry={q.refetch}>
        {q.data
          ?.filter((d) => d.behavior_key !== "premature")
          .map((d) => (
            <article className="b2-card" key={d.id}>
              <h3>
                {d.source_family === "canonical"
                  ? behaviorLabels[d.behavior_key as BehaviorKey]
                  : d.label}
              </h3>
              <p>{d.definition}</p>
              <p>
                Based on{" "}
                {d.source_family === "canonical"
                  ? "the transcript"
                  : d.source_family.replaceAll("_", " ")}{" "}
                ·{" "}
                {d.source_stages.map((name) => name.replaceAll("_", " ")).join(", ") ||
                  "all recorded stages"}{" "}
                · {d.minimum_events} events / {d.minimum_calls} calls minimum.
              </p>
            </article>
          ))}
      </QueryState>
      {canApprove && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void publish();
          }}
        >
          <Field label="Behavior">
            <select
              value={key}
              onChange={(e) => {
                setKey(e.target.value);
                setApproved(false);
              }}
            >
              {Object.entries(behaviorLabels)
                .filter(([k]) => k !== "premature")
                .map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
            </select>
          </Field>
          <Field label="Definition and eligibility rule">
            <textarea
              minLength={8}
              maxLength={4000}
              value={definition}
              onChange={(e) => {
                setDefinition(e.target.value);
                setApproved(false);
              }}
            />
          </Field>
          <Field label="Existing evidence family">
            <select
              value={family}
              onChange={(e) => {
                setFamily(e.target.value);
                setApproved(false);
              }}
            >
              <option value="discovery_recommendation">Discovery and recommendation</option>
              <option value="objection_resolution">Objection resolution</option>
              <option value="commitment_next_step">Commitment and next step</option>
            </select>
          </Field>
          <Field label="Source stage">
            <select
              value={stage}
              onChange={(e) => {
                setStage(e.target.value);
                setApproved(false);
              }}
            >
              <option value="">All recorded stages</option>
              {[
                "discovery",
                "recommendation",
                "decision",
                "application",
                "follow_up",
                "service",
              ].map((s) => (
                <option key={s} value={s}>
                  {s.replaceAll("_", " ")}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Minimum eligible events">
            <input
              type="number"
              min={5}
              max={10000}
              value={minimum}
              onChange={(e) => {
                setMinimum(Number(e.target.value));
                setApproved(false);
              }}
            />
          </Field>
          <Field label="Minimum calls">
            <input
              type="number"
              min={3}
              max={1000}
              value={calls}
              onChange={(e) => {
                setCalls(Number(e.target.value));
                setApproved(false);
              }}
            />
          </Field>
          <label className="b2-checkbox">
            <input
              type="checkbox"
              checked={approved}
              onChange={(e) => setApproved(e.target.checked)}
            />
            I approve this source mapping and its evidence minimums for this workspace.
          </label>
          <button
            type="submit"
            className="b2-action"
            disabled={!approved || busy || definition.trim().length < 8}
          >
            {busy ? "Publishing…" : "Publish a new definition version"}
          </button>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
      <Go area="intelligence">Inspect source evidence</Go>
    </>
  );
}
