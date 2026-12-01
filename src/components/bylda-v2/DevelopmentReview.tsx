import { useState } from "react";
import { canTransition, transitionObjective, rate } from "@/lib/bylda-v2/objectives";
import type { ObjectiveStatus } from "@/lib/bylda-v2/types";
import { useWorkspace } from "./context";
import { Action, Empty, Field, Go, Modal, Notice, Section } from "./primitives";
import { Position } from "./visualizations";

export function DevelopmentReview() {
  const { data, setData, location, role, service, notify } = useWorkspace();
  const followUp = location.view === "follow-up-example";
  const id = location.id ?? (followUp ? "priya-follow-up-example" : "jordan-comparison-example");
  const objective = data.objectives.find((o) => o.id === id && o.illustrativeReview);
  const [confirm, setConfirm] = useState<ObjectiveStatus | null>(null),
    [note, setNote] = useState("Check in after 6 more calls."),
    [error, setError] = useState(""),
    [saving, setSaving] = useState(false),
    [target, setTarget] = useState((objective?.followUp?.eligible ?? 0) + 6),
    [end, setEnd] = useState("2027-01-11");
  if (role !== "manager" || !objective || service.mode !== "demo")
    return (
      <Empty
        title="This illustrative review is unavailable"
        action={<Go area="development">Objectives</Go>}
      />
    );
  const value = objective;
  async function change(next: ObjectiveStatus) {
    setSaving(true);
    setError("");
    try {
      const transition = transitionObjective(value, next, new Date().toISOString());
      if (
        next === "observing" &&
        (!Number.isSafeInteger(target) ||
          target <= (value.followUp?.eligible ?? 0) ||
          end <= value.observationEnd)
      )
        throw new Error("Choose a later end date and a target above the collected sample.");
      const receipt = await service.saveObjective(
        next === "observing"
          ? { ...transition, targetEligible: target, observationEnd: end }
          : transition,
        value.version,
      );
      setData({
        ...data,
        objectives: data.objectives.map((o) => (o.id === value.id ? receipt.value : o)),
      });
      setConfirm(null);
      notify("Demonstration review recorded locally. No coaching or reminder was sent.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Review could not be saved.");
    } finally {
      setSaving(false);
    }
  }
  return (
    <>
      <div className="b2-toolbar">
        <Go area="development">Objectives</Go>
        <span className="b2-meta">
          {followUp
            ? "Priya Kapoor · confirm next step with a time"
            : "Jordan Richards · same call type · separate three-week comparison"}
        </span>
      </div>
      <h1 className={followUp ? "b2-editorial" : ""}>
        {followUp
          ? "Follow-up review · separate illustrative example"
          : "Clarification was observed more often."}
      </h1>
      <p className="b2-meta">
        Objective {value.id} · v{value.version} · {value.status}
      </p>
      <Notice>
        Separate design specimen, including illustrative future dates. These are not current
        measurements or the existing 12-of-20 objective. No recordings are linked.
      </Notice>
      {error && !confirm && <Notice tone="error">{error}</Notice>}
      {followUp ? (
        <>
          <table>
            <thead>
              <tr>
                <th>Period</th>
                <th>Observed</th>
                <th>Note</th>
              </tr>
            </thead>
            <tbody>
              {[value.baseline, value.priorWindow, value.followUp].map(
                (m, i) =>
                  m && (
                    <tr key={m.period.label}>
                      <th>{m.period.label}</th>
                      <td>
                        {m.observed} of {m.eligible}
                      </td>
                      <td>{["Baseline", "Window", "Lower. Too few to conclude."][i]}</td>
                    </tr>
                  ),
              )}
            </tbody>
          </table>
          <Field label="Follow-up note">
            <input value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
          <div className="b2-actions">
            <Action
              primary
              disabled={!note.trim()}
              onClick={() => notify("Reminder draft reviewed locally. No reminder was scheduled.")}
            >
              Set a reminder
            </Action>
            <Action
              disabled={!canTransition(value, "observing")}
              onClick={() => setConfirm("observing")}
            >
              Reopen objective
            </Action>
            <Go area="development">Close</Go>
          </div>
        </>
      ) : (
        <div className="b2-intelligence-layout">
          <div>
            <div className="b2-two-columns">
              {[value.baseline, value.followUp].map((m, i) => (
                <Section key={i} title={m?.period.label ?? "Not measured"}>
                  <Position value={m} />
                  <p className="b2-meta">09:18 · Jordan · illustrative excerpt</p>
                  <blockquote>
                    {i === 0
                      ? "“I can take twenty dollars off.”"
                      : "“What were you comparing it with?”"}
                  </blockquote>
                </Section>
              ))}
            </div>
            <p className="b2-positive">
              +{(((rate(value.followUp) ?? 0) - (rate(value.baseline) ?? 0)) * 100).toFixed(1)}{" "}
              percentage points in observed clarification frequency
            </p>
            <Section title="Other things that changed">
              <p>New quote sheet introduced Nov 28. Call volume lower in the second window.</p>
              <Notice tone="warning">
                These changes may affect the comparison. No causal conclusion is established.
              </Notice>
            </Section>
            <Section title="Development review">
              <div className="b2-lifecycle">
                {[
                  "Finding · 2/9 baseline",
                  "Objective · Clarify first",
                  "Observe · 7/11 follow-up",
                  "Review · Manager decision",
                ].map((s) => (
                  <span key={s}>{s}</span>
                ))}
              </div>
            </Section>
          </div>
          <aside className="b2-inspector">
            <p className="b2-meta">OBJECTIVE REVIEW</p>
            <h2>{value.title}</h2>
            <Section title="Observed change">
              <p>Clarification frequency increased in the later sample.</p>
            </Section>
            <Section title="Evidence limitations">
              <p>
                Small counts; quote sheet and call volume changed. No sales impact is established.
              </p>
            </Section>
            <Section title="Review decision">
              <p>
                Complete the objective if the behavior is ready for monitoring, or extend the
                observation window.
              </p>
            </Section>
            <div className="b2-actions">
              <Action
                primary
                disabled={saving || !canTransition(value, "completed")}
                onClick={() => setConfirm("completed")}
              >
                Mark objective complete
              </Action>
              <Action
                disabled={saving || !canTransition(value, "observing")}
                onClick={() => setConfirm("observing")}
              >
                Extend the window
              </Action>
            </div>
            <p className="b2-meta">
              Completion records a review decision, not proven effectiveness.
            </p>
          </aside>
        </div>
      )}
      <Modal
        title="Review objective transition"
        description={`Review the same objective ${value.id}, version ${value.version}.`}
        open={confirm !== null}
        onClose={() => setConfirm(null)}
      >
        <p>
          {confirm === "completed"
            ? "Record completion as a review decision. This does not establish effectiveness."
            : "Reopen observation. Existing evidence and sample limits remain unchanged."}
        </p>
        {error && <Notice tone="error">{error}</Notice>}
        {confirm === "observing" && (
          <>
            <Field label="New eligible-situation target">
              <input
                type="number"
                min={(value.followUp?.eligible ?? 0) + 1}
                value={target}
                onChange={(e) => setTarget(Number(e.target.value))}
              />
            </Field>
            <Field label="New observation end">
              <input
                type="date"
                min={value.observationEnd}
                value={end}
                onChange={(e) => setEnd(e.target.value)}
              />
            </Field>
          </>
        )}
        <Action primary disabled={saving} onClick={() => confirm && void change(confirm)}>
          Confirm demonstration review
        </Action>
      </Modal>
    </>
  );
}
