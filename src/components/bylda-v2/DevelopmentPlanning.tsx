import { useState } from "react";
import type { DevelopmentObjective, Measurement } from "@/lib/bylda-v2/types";
import { transitionObjective } from "@/lib/bylda-v2/objectives";
import { useWorkspace } from "./context";
import { Action, Empty, Field, Go, Modal, Notice, Section } from "./primitives";
import { Position } from "./visualizations";

export function DevelopmentPlanning() {
  const { data, setData, service, location, role, personalId, go, notify } = useWorkspace();
  const recommendation = location.view === "recommendation";
  const object = data.objectives.find((o) => o.id === location.id);
  const [participants, setParticipants] = useState<string[]>(
      () =>
        object?.participantIds ??
        (role === "manager" ? ["jordan", "morgan", "priya"] : [personalId]),
    ),
    [informed, setInformed] = useState(false),
    [review, setReview] = useState(false),
    [sharing, setSharing] = useState(false),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  if (!data.findings.length)
    return (
      <Empty
        title="A development recommendation needs supporting evidence"
        action={<Go area="calls">Inspect calls</Go>}
      />
    );
  const measurements = participants.map(
    (id) => data.people.find((p) => p.id === id)?.fingerprint.clarification,
  );
  const known =
    measurements.length > 0 &&
    measurements.every((m): m is Measurement => !!m && m.eligible > 0) &&
    measurements.every(
      (m) =>
        m!.period.start === measurements[0]!.period.start &&
        m!.period.end === measurements[0]!.period.end,
    );
  const baseline: Measurement = known
    ? {
        observed: measurements.reduce((n, m) => n + m!.observed, 0),
        eligible: measurements.reduce((n, m) => n + m!.eligible, 0),
        period: measurements[0]!.period,
      }
    : { observed: 0, eligible: 0, period: { start: "", end: "", label: "Baseline unavailable" } };
  async function persist(assign: boolean) {
    if (!participants.length) return;
    setBusy(true);
    setError("");
    const end = new Date();
    end.setUTCDate(end.getUTCDate() + 42);
    const draft: DevelopmentObjective = object ?? {
      id: crypto.randomUUID(),
      version: 1,
      title: "Clarify before answering",
      behavior: "clarification",
      participantIds: participants,
      baseline,
      followUp: null,
      targetEligible: 20,
      status: "draft",
      evidenceIds: data.findings[0].evidenceIds,
      observationEnd: end.toISOString().slice(0, 10),
      history: [{ status: "draft", at: new Date().toISOString() }],
    };
    const updated = { ...draft, participantIds: participants, baseline };
    try {
      const next = assign
        ? transitionObjective(updated, "assigned", new Date().toISOString())
        : updated;
      const receipt = await service.saveObjective(next, object?.version ?? 0);
      setData({
        ...data,
        objectives: [...data.objectives.filter((o) => o.id !== next.id), receipt.value],
      });
      notify(
        receipt.persisted
          ? "Objective saved."
          : "Demonstration objective saved locally. No participant was notified.",
      );
      go("development", assign ? undefined : "plan", next.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The objective could not be saved.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="b2-toolbar">
        <Go area="intelligence" view="behavior" id="clarification">
          Back
        </Go>
        <h1>{recommendation ? "Clarify before answering" : "Set up a coaching objective"}</h1>
        <span className="b2-meta">Coaching from evidence · illustrative</span>
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      <div className="b2-intelligence-layout">
        <div>
          {recommendation ? (
            <>
              <p className="b2-meta">
                Recommended development focus · 6 representatives · 11 supporting conversations ·
                demo
              </p>
              <div className="b2-measurements">
                <div>
                  <small>Clarified first</small>
                  <strong>8/26</strong>
                  <small>31% observed</small>
                </div>
                <div>
                  <small>Responded first</small>
                  <strong>18/26</strong>
                  <small>69% observed</small>
                </div>
              </div>
              <p>Responses frequently preceded clarification of underlying concerns.</p>
              <Section title="One adjustment to practice">
                <h3>Ask one question that isolates the concern, confirm it, then answer.</h3>
                <p className="b2-meta">Suggested language · not a transcript quote</p>
                <blockquote className="b2-report-quotation">
                  “If we solved that, is there anything else holding you back?”
                </blockquote>
                <Notice tone="warning">
                  Do not apply after a clear refusal. Respect the buyer's answer.
                </Notice>
              </Section>
              <Section title="Supporting exchanges">
                <Go area="call" id="acme" view="moment-546">
                  Acme · 09:06–09:44
                </Go>
                <p className="b2-meta">
                  Other examples are not source-linked in this demonstration.
                </p>
              </Section>
            </>
          ) : (
            <>
              <Field label="Behavioral adjustment">
                <input readOnly value="Ask one clarifying question before answering an objection" />
              </Field>
              <Field label="Comparable situations">
                <textarea defaultValue="Price, hesitation and product objections where a response is possible" />
              </Field>
              <Field label="Observation window">
                <input readOnly value="Until 20 eligible situations or six weeks" />
              </Field>
              <p>Also watch: concern resolution · explicit refusals respected</p>
              <Notice>
                No control group. Observed change cannot establish that coaching caused better
                outcomes.
              </Notice>
              <label className="b2-checkbox">
                <input
                  type="checkbox"
                  checked={informed}
                  onChange={(e) => setInformed(e.target.checked)}
                />
                Participants have been told what is measured and why.
              </label>
              <Action
                primary
                disabled={
                  !informed ||
                  !participants.length ||
                  busy ||
                  (!!object && object.status !== "draft")
                }
                onClick={() => setReview(true)}
              >
                Review assignment
              </Action>
            </>
          )}
        </div>
        <aside className="b2-inspector">
          <Section title="Choose participants">
            {data.people
              .filter((p) =>
                role === "manager" ? !["alex", "sarah"].includes(p.id) : p.id === personalId,
              )
              .map((p) => (
                <label className="b2-checkbox" key={p.id}>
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
          </Section>
          <Section title="Selected participants’ baseline">
            <Position value={known ? baseline : null} />
            <Notice>
              Team reference: 8/26. Follow-up uses the same selected participants and eligibility
              rules.
            </Notice>
          </Section>
          {recommendation && (
            <div className="b2-actions">
              <Action disabled={!participants.length} onClick={() => setSharing(true)}>
                Share with selected
              </Action>
              <Action
                primary
                disabled={!participants.length || busy}
                onClick={() => void persist(false)}
              >
                Set up tracking
              </Action>
            </div>
          )}
        </aside>
      </div>
      <Modal
        title="Review objective assignment"
        description="This creates the assigned state of the same objective. Acceptance is a separate step."
        open={review}
        onClose={() => setReview(false)}
      >
        <p>
          Clarify before answering ·{" "}
          {participants.map((id) => data.people.find((p) => p.id === id)?.name).join(", ")}
        </p>
        <p>
          Baseline: {known ? `${baseline.observed}/${baseline.eligible}` : "Not measured"} · next 20
          eligible situations or six weeks.
        </p>
        <Notice>Demonstration only. No notification or real assignment is sent.</Notice>
        <Action primary disabled={busy} onClick={() => void persist(true)}>
          Confirm demonstration assignment
        </Action>
      </Modal>
      <Modal
        title="Share development recommendation"
        description="Review selected participants and evidence scope before delivery."
        open={sharing}
        onClose={() => setSharing(false)}
      >
        <p>{participants.map((id) => data.people.find((p) => p.id === id)?.name).join(", ")}</p>
        <Field label="Message">
          <textarea defaultValue="Review clarification before answering in your next eligible objection situations." />
        </Field>
        <Notice>
          No recommendation was sent. Delivery and source access require server authorization.
        </Notice>
        <Action onClick={() => setSharing(false)}>Close review</Action>
      </Modal>
    </>
  );
}
