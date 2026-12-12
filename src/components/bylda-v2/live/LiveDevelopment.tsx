import { useRef, useState } from "react";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useWorkspace } from "../context";
import { Action, Empty, Field, Go, Modal, Notice, Section, Tabs } from "../primitives";
import { QueryState } from "./QueryState";
import { ObservationStrip } from "../visualizations";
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
  const { service, location } = useWorkspace(),
    c = service.context!;
  const presetBehavior = behaviorKeys.find((key) => location.view === `create:${key}`);
  const [tab, setTab] = useState(
      location.view === "methodology"
        ? "Methodology"
        : location.view === "monitors"
          ? "Monitors"
          : location.view === "assignments"
            ? "Assignments"
            : "Measured objectives",
    ),
    [creating, setCreating] = useState(location.view === "create" || !!presetBehavior);
  const q = useInfiniteQuery({
    queryKey: ["v2-objectives", c.organizationId],
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) => loadObjectives(c.organizationId, pageParam, signal),
    getNextPageParam: (page, pages) => (page.length === 50 ? pages.length * 50 : undefined),
  });
  return (
    <>
      <h1>Behavioral development</h1>
      <Tabs
        items={
          c.manager
            ? ["Measured objectives", "Assignments", "Monitors", "Methodology"]
            : ["Measured objectives", "Assignments", "Monitors"]
        }
        value={tab}
        onChange={setTab}
      />
      {tab === "Assignments" ? (
        <>
          <Notice>
            Assignments record coaching follow-ups. Completion is not evidence of measured behavior
            change.
          </Notice>
          <CoachingAssignments assignmentId={location.id} />
        </>
      ) : tab === "Monitors" ? (
        <LiveMonitors />
      ) : tab === "Methodology" ? (
        <BehaviorDefinitions />
      ) : (
        <>
          <div className="b2-toolbar">
            <Action primary onClick={() => setCreating(true)}>
              Plan an objective
            </Action>
            <Action onClick={() => void q.refetch()}>Refresh measurements</Action>
          </div>
          <QueryState pending={q.isPending} error={q.error} retry={q.refetch}>
            {!q.data?.pages.flat().length ? (
              <Empty title="No measured objectives" />
            ) : (
              q.data.pages.flat().map((o) => <ObjectiveCard key={o.id} objective={o} />)
            )}
            {q.hasNextPage && (
              <Action disabled={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>
                Load more objectives
              </Action>
            )}
          </QueryState>
        </>
      )}
      <Modal
        title="Plan a measured objective"
        description="Freeze the source baseline, participants, definition and observation window before assignment."
        open={creating}
        onClose={() => setCreating(false)}
      >
        <ObjectivePlanner
          presetBehavior={presetBehavior}
          presetRepId={presetBehavior ? location.id : undefined}
          onSaved={() => {
            setCreating(false);
            void q.refetch();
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
  onSaved: () => void;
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
    [target, setTarget] = useState(20),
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
      onSaved();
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
        onSaved();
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
            <Field label="Behavior adjustment">
              <input maxLength={300} value={title} onChange={(e) => setTitle(e.target.value)} />
            </Field>
            <Field label="Approved methodology">
              <select
                value={definition}
                onChange={(e) => {
                  setDefinition(e.target.value);
                  reset();
                }}
              >
                <option value="">Choose an approved definition</option>
                {definitions.data.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.label} · v{d.version}
                  </option>
                ))}
              </select>
            </Field>
            {chosen && (
              <p>
                {chosen.definition} · selected-event source: {chosen.source_family} · minimum{" "}
                {chosen.minimum_events} eligible events across {chosen.minimum_calls} calls.
              </p>
            )}
            {c.manager && (
              <fieldset>
                <legend>Fixed participants</legend>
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
            <Field label="Planned eligible sample">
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
            <Field label="Observation end (UTC date)">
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
              Review server baseline
            </Action>
            {baseline && (
              <>
                <p>
                  Frozen source sample if confirmed: {baseline.observed} strengths /{" "}
                  {baseline.eligible} eligible extracted events across {baseline.calls} calls.
                </p>
                <Notice>
                  {baseline.limitation}{" "}
                  {!baseline.rateAvailable &&
                    "The baseline does not establish a comparable rate; a completed objective may have no conclusion."}
                </Notice>
                <label className="b2-checkbox">
                  <input
                    type="checkbox"
                    checked={reviewed}
                    onChange={(e) => setReviewed(e.target.checked)}
                  />
                  I reviewed the source definition, fixed participants, sample and window.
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
        {o.scope === "personal_projection" ? "Your participant evidence" : "Authorized cohort"} ·{" "}
        {o.status} · v{o.version}
      </p>
      <h2>{o.title}</h2>
      <div className="b2-measurements">
        <div>
          <strong>
            {o.baseline.observed}/{o.baseline.eligible}
          </strong>
          <small>frozen baseline · {o.baseline.calls} calls</small>
        </div>
        <div>
          <strong>
            {o.followUp ? `${o.followUp.observed}/${o.followUp.eligible}` : "Not measured"}
          </strong>
          <small>observed since activation</small>
        </div>
        <div>
          <strong>
            {o.followUp?.eligible ?? 0} of {o.targetEligible}
          </strong>
          <small>eligible situations collected</small>
        </div>
      </div>
      <Section title="Each new situation" meta="recorded source sample">
        <ObservationStrip value={o.followUp} />
        <p className="b2-meta">
          Filled = strength observed · open = another eligible result · not a performance score
        </p>
      </Section>
      <p className="b2-meta">Current window ends {o.activeWindowEnd}</p>
      <Notice>{o.baseline.limitation}</Notice>
      {o.result && (
        <p>
          {o.result.conclusion === "no_conclusion"
            ? "No conclusion: evidence or context is insufficient for a comparable change."
            : "A descriptive comparison is available."}{" "}
          {o.result.limitation}
        </p>
      )}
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
            I reviewed this transition and its evidence.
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
              {s === "assigned" ? "Confirm assignment" : `Move to ${s}`}
            </Action>
          ))}
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <details>
        <summary>Recorded lifecycle</summary>
        {o.history.map((h, i) => (
          <p key={i}>
            {h.status} · {h.at}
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
      <h2>Versioned behavior methodology</h2>
      <Notice>
        The five canonical behaviors use versioned source rules with independent evidence checks.
        Valid small samples show observed / eligible counts; stronger sample minimums govern
        recurring-pattern and period-change claims. Review a custom rule against actual calls. Every
        published revision is retained; existing objectives keep their original definition.
      </Notice>
      <QueryState pending={q.isPending} error={q.error} retry={q.refetch}>
        {q.data?.map((d) => (
          <article className="b2-card" key={d.id}>
            <h3>
              {d.label} · v{d.version}
            </h3>
            <p>{d.definition}</p>
            <p>
              Source family: {d.source_family} · stages:{" "}
              {d.source_stages.join(", ") || "all recorded stages"} · {d.minimum_events} events /{" "}
              {d.minimum_calls} calls minimum.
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
              {Object.entries(behaviorLabels).map(([k, v]) => (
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
                <option key={s}>{s}</option>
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
