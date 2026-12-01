import { DevelopmentPlanning } from "./DevelopmentPlanning";
import { DevelopmentReview } from "./DevelopmentReview";
import { useState } from "react";
import {
  canTransition,
  transitionObjective,
  rate,
  independentPeriods,
} from "@/lib/bylda-v2/objectives";
import type { DevelopmentObjective, ObjectiveStatus } from "@/lib/bylda-v2/types";
import { useWorkspace } from "./context";
import { Action, Empty, Field, Go, Modal, Notice, Section } from "./primitives";
import { ObservationStrip, Position } from "./visualizations";
export function Development() {
  const { data, setData, service, role, personalId, location, notify } = useWorkspace();
  const rows = data.objectives.filter(
    (o) => !o.illustrativeReview && (role === "manager" || o.participantIds.includes(personalId)),
  );
  const [selected, setSelected] = useState(location.id ?? ""),
    [creating, setCreating] = useState(location.view === "create"),
    [dispute, setDispute] = useState(location.view === "dispute"),
    [reason, setReason] = useState(""),
    [title, setTitle] = useState("Clarify before answering"),
    [participants, setParticipants] = useState([personalId]),
    [error, setError] = useState(""),
    [saving, setSaving] = useState(false),
    [confirm, setConfirm] = useState<ObjectiveStatus | null>(null);
  const objective = rows.find((o) => o.id === selected) ?? rows[0];
  async function save(next: DevelopmentObjective, expected: number) {
    setSaving(true);
    setError("");
    try {
      const result = await service.saveObjective(next, expected);
      setData({
        ...data,
        objectives: [...data.objectives.filter((o) => o.id !== next.id), result.value],
      });
      setSelected(next.id);
      notify(
        result.persisted
          ? "Objective saved."
          : "Demonstration objective updated in memory. No coaching was assigned.",
      );
      setCreating(false);
      setConfirm(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save.");
    } finally {
      setSaving(false);
    }
  }
  function create() {
    const base = {
      observed: 0,
      eligible: 0,
      period: { start: "2026-11-01", end: "2026-11-30", label: "Baseline not measured" },
    };
    const value: DevelopmentObjective = {
      id: crypto.randomUUID(),
      version: 1,
      title: title.trim(),
      behavior: "clarification",
      participantIds: participants,
      baseline: base,
      followUp: null,
      targetEligible: 6,
      status: "draft",
      evidenceIds: data.findings[0]?.evidenceIds ?? [],
      observationEnd: "2026-12-21",
      history: [{ status: "draft", at: new Date().toISOString() }],
    };
    void save(value, 0);
  }
  if (["recommendation", "plan", "create-experiment"].includes(location.view ?? ""))
    return <DevelopmentPlanning />;
  if (["before-and-after", "follow-up-example"].includes(location.view ?? ""))
    return <DevelopmentReview />;
  return (
    <>
      <div className="b2-toolbar">
        <h1>Behavioral development</h1>
        <span className="b2-spacer" />
        <Action primary onClick={() => setCreating(true)}>
          New objective
        </Action>
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      {!objective ? (
        <Empty
          title="No development objective yet"
          action={<Action onClick={() => setCreating(true)}>Create an objective</Action>}
        />
      ) : (
        <>
          <div className="b2-toolbar">
            {rows.map((o) => (
              <button className="b2-link" key={o.id} onClick={() => setSelected(o.id)}>
                {o.title} · {o.status}
              </button>
            ))}
          </div>
          <h1>
            {objective.title} · {objective.status === "observing" ? "tracking" : objective.status}
          </h1>
          <p className="b2-meta">
            Objective {objective.id} · v{objective.version} · {objective.participantIds.length}{" "}
            participants
          </p>
          <div className="b2-measurements">
            <div>
              <strong>
                {objective.baseline.observed}/{objective.baseline.eligible || "—"}
              </strong>
              <small>baseline · {objective.baseline.period.label}</small>
            </div>
            <div>
              <strong>
                {objective.followUp
                  ? `${objective.followUp.observed}/${objective.followUp.eligible}`
                  : "Not measured"}
              </strong>
              <small>observed since start</small>
            </div>
            <div>
              <strong>
                {objective.followUp?.eligible ?? 0} of {objective.targetEligible}
              </strong>
              <small>eligible situations collected</small>
            </div>
          </div>
          <Section title="Each new situation" meta="in order">
            <ObservationStrip value={objective.followUp} />
            <p className="b2-meta">
              Filled = observed · open = not observed · not a performance score
            </p>
          </Section>
          <Section title="Participants and evidence">
            <table>
              <thead>
                <tr>
                  <th>Participant</th>
                  <th>Baseline</th>
                  <th>Current sample</th>
                  <th>Evidence limitation</th>
                </tr>
              </thead>
              <tbody>
                {objective.participantIds.map((id) => (
                  <tr key={id}>
                    <th>
                      {data.people.find((p) => p.id === id)?.name ?? "Authorized participant"}
                    </th>
                    <td>
                      {objective.id === "clarify-objective"
                        ? (
                            { jordan: "2/6", morgan: "0/4", priya: "1/3" } as Record<string, string>
                          )[id]
                        : "Not measured"}
                    </td>
                    <td>
                      {objective.id === "clarify-objective"
                        ? (
                            { jordan: "3/5", morgan: "2/4", priya: "2/3" } as Record<string, string>
                          )[id]
                        : "Not measured"}
                    </td>
                    <td>{id === "morgan" ? "Two partial transcripts excluded" : "Small sample"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Section>
          <Notice tone="warning">
            {objective.followUp && objective.followUp.eligible < objective.targetEligible
              ? `${objective.followUp.eligible} of ${objective.targetEligible} eligible situations collected. Evidence is insufficient for the planned review.`
              : "Review the observation window and source eligibility before interpreting a change."}
          </Notice>
          <div className="b2-lifecycle" aria-label="Objective lifecycle">
            {[
              "draft",
              "assigned",
              "accepted",
              "observing",
              "review",
              "completed",
              "follow-up",
              "monitoring",
            ].map((state) => (
              <span key={state} aria-current={objective.status === state ? "step" : undefined}>
                {state}
              </span>
            ))}
          </div>
          <div className="b2-actions">
            {(
              [
                "assigned",
                "accepted",
                "observing",
                "review",
                "completed",
                "follow-up",
                "monitoring",
              ] as ObjectiveStatus[]
            )
              .filter((next) => canTransition(objective, next))
              .map((next) => (
                <Action key={next} primary disabled={saving} onClick={() => setConfirm(next)}>
                  {
                    {
                      assigned: "Review assignment",
                      accepted: "Accept objective",
                      observing: "Start observation",
                      review: "Review measurement",
                      completed: "Complete objective",
                      "follow-up": "Open follow-up",
                      monitoring: "Begin monitoring",
                    }[next as "assigned"]
                  }
                </Action>
              ))}
            <Action onClick={() => setDispute(true)}>Dispute interpretation</Action>
            <Go area="call" id="acme">
              Inspect supporting exchange
            </Go>
          </div>
          <Section title="Before and after">
            <div className="b2-two-columns">
              <div>
                <p>Baseline</p>
                <Position value={objective.baseline} />
              </div>
              <div>
                <p>Follow-up</p>
                <Position value={objective.followUp} />
              </div>
            </div>
            <Notice>
              {objective.followUp && !independentPeriods(objective.baseline, objective.followUp)
                ? "The periods overlap. A before-and-after comparison is not valid."
                : "Observational comparison. Practice, buyer mix, and other conditions are uncontrolled; no causal effect is established."}
            </Notice>
          </Section>
          <Section title="History">
            {objective.history.map((item, i) => (
              <p key={i}>
                <span className="b2-count">{item.at}</span> · {item.status}
              </p>
            ))}
          </Section>
        </>
      )}
      <Modal
        title="Create a development objective"
        description="Connect the recommendation, participants, baseline and next observation window."
        open={creating}
        onClose={() => setCreating(false)}
      >
        <Field label="Behavioral objective">
          <input required value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <fieldset>
          <legend>Participants</legend>
          {data.people
            .filter((p) => role === "manager" || p.id === personalId)
            .map((p) => (
              <label key={p.id} className="b2-checkbox">
                <input
                  type="checkbox"
                  checked={participants.includes(p.id)}
                  onChange={(e) =>
                    setParticipants((v) =>
                      e.target.checked ? [...v, p.id] : v.filter((id) => id !== p.id),
                    )
                  }
                />
                {p.name}
              </label>
            ))}
        </fieldset>
        <Notice>
          Baseline is unmeasured until eligible evidence is attached. This creates a draft;
          assignment requires a second review.
        </Notice>
        <Action disabled={!title.trim() || !participants.length || saving} primary onClick={create}>
          Create demonstration draft
        </Action>
      </Modal>
      <Modal
        title="Review objective transition"
        description="Confirm this change to the same objective and version."
        open={confirm !== null}
        onClose={() => setConfirm(null)}
      >
        {objective && (
          <>
            <p>
              {objective.title} → {confirm}
            </p>
            <p>
              {objective.participantIds
                .map((id) => data.people.find((p) => p.id === id)?.name)
                .join(", ")}
            </p>
            <Notice>
              {service.mode === "demo"
                ? "Demonstration only. No participant will be notified."
                : "This action requires backend integration."}
            </Notice>
            <div className="b2-actions">
              <Action onClick={() => setConfirm(null)}>Cancel</Action>
              <Action
                primary
                disabled={saving}
                onClick={() => {
                  if (confirm)
                    void save(
                      transitionObjective(objective, confirm, new Date().toISOString()),
                      objective.version,
                    );
                }}
              >
                Confirm {confirm}
              </Action>
            </div>
          </>
        )}
      </Modal>
      <Modal
        title="Dispute a finding"
        description="A dispute preserves the original evidence and records a request for review."
        open={dispute}
        onClose={() => setDispute(false)}
      >
        <Field label="What needs review?">
          <textarea required value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <Notice>
          The underlying observation is not removed. No dispute is sent in demonstration mode.
        </Notice>
        <Action
          disabled={!reason.trim() || saving || !objective}
          primary
          onClick={() => {
            if (objective && canTransition(objective, "disputed")) {
              void save(
                transitionObjective(objective, "disputed", new Date().toISOString()),
                objective.version,
              );
              setDispute(false);
            } else notify("A review request needs an active objective. No dispute was submitted.");
          }}
        >
          Review demonstration dispute
        </Action>
      </Modal>
    </>
  );
}
