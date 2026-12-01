import {
  BehavioralInvestigation,
  PeopleInvestigation,
  ProspectInvestigation,
} from "./Investigations";
import { KnowledgeWorkflow } from "./KnowledgeWorkflow";
import { useState } from "react";
import {
  behaviorKeys,
  behaviorLabels,
  type BehaviorKey,
  type KnowledgeObject,
} from "@/lib/bylda-v2/types";
import { measure } from "@/lib/bylda-v2/fixtures";
import { useWorkspace } from "./context";
import { Action, Empty, Field, Go, Modal, Notice, Section, Tabs } from "./primitives";
import { EvidenceTimeline, FingerprintView, ObservationStrip, Position } from "./visualizations";
export function IntelligenceNav() {
  const { location, go, role } = useWorkspace();
  return (
    <Tabs
      label="Intelligence areas"
      items={["Behavioral", ...(role === "manager" ? ["People"] : []), "Prospects", "Knowledge"]}
      value={
        {
          intelligence: "Behavioral",
          people: "People",
          prospects: "Prospects",
          knowledge: "Knowledge",
        }[location.area as "intelligence"] ?? "Behavioral"
      }
      onChange={(v) =>
        go(
          (
            {
              Behavioral: "intelligence",
              People: "people",
              Prospects: "prospects",
              Knowledge: "knowledge",
            } as const
          )[v as "Behavioral"],
        )
      }
    />
  );
}
export function Behavioral() {
  const { data, service, role, go, personalId, location } = useWorkspace(),
    [selected, setSelected] = useState<BehaviorKey>(
      behaviorKeys.includes(location.id as BehaviorKey)
        ? (location.id as BehaviorKey)
        : "clarification",
    ),
    [lens, setLens] = useState(
      (
        {
          patterns: "Patterns",
          segmentation: "Segmentation",
          trends: "Trends",
          evidence: "Evidence",
          "outcome-relationships": "Outcome relationships",
          "fingerprint-comparison": "Fingerprint comparison",
          "behavior-detail": "Behavior detail",
          "compare-periods": "Compare periods",
        } as Record<string, string>
      )[location.view ?? ""] ?? "Landscape",
    ),
    [definition, setDefinition] = useState(location.view === "define"),
    [name, setName] = useState("");
  const totals = behaviorKeys.map((key) => data.teamFingerprint?.[key] ?? null);
  const selectedIndex = behaviorKeys.indexOf(selected),
    finding = data.findings[0];
  if (!finding)
    return (
      <>
        <IntelligenceNav />
        <Empty
          title="Behavioral intelligence is not connected"
          action={<Go area="calls">Inspect existing calls</Go>}
        >
          Existing event extraction is present in the repository. Its eligibility and version
          mapping must be verified before this view can display rates.
        </Empty>
      </>
    );
  if (role === "representative") {
    const person = data.people.find((p) => p.id === personalId);
    return (
      <>
        <IntelligenceNav />
        <Section title="Your behavioral evidence">
          {person && <FingerprintView values={person.fingerprint} />}
          <Notice>
            Only your own observations and explicitly shared examples are shown. No team comparison
            is available here.
          </Notice>
          <Go area="call" id="acme">
            Inspect your supporting exchange
          </Go>
          <Go area="development" view="create">
            Create a personal objective
          </Go>
        </Section>
      </>
    );
  }
  if (
    [
      "Patterns",
      "Segmentation",
      "Trends",
      "Outcome relationships",
      "Evidence",
      "Fingerprint comparison",
      "Behavior detail",
    ].includes(lens)
  )
    return (
      <>
        <IntelligenceNav />
        <BehavioralInvestigation kind={lens} />
      </>
    );
  return (
    <>
      <IntelligenceNav />
      <div className="b2-toolbar">
        <Tabs
          items={[
            "Landscape",
            "Patterns",
            "Compare periods",
            "Segmentation",
            "Outcome relationships",
            "Trends",
            "Evidence",
            "Fingerprint comparison",
          ]}
          value={lens}
          onChange={setLens}
        />
        <span className="b2-spacer" />
        {role === "manager" && (
          <Action onClick={() => setDefinition(true)}>Define custom behavior</Action>
        )}
      </div>
      <div className="b2-intelligence-layout">
        <div>
          <Section
            title={lens === "Landscape" ? "Behavioral landscape" : lens}
            meta="ordered by significance of change"
          >
            <div className="b2-table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Behavior</th>
                    <th>Occurrence</th>
                    <th>Change</th>
                    <th>Observations</th>
                    <th>Outcome association</th>
                  </tr>
                </thead>
                <tbody>
                  {behaviorKeys.map((key, i) => (
                    <tr key={key} aria-selected={key === selected}>
                      <th>
                        <button className="b2-text-button" onClick={() => setSelected(key)}>
                          {behaviorLabels[key]}
                        </button>
                      </th>
                      <td>
                        <Position value={totals[i]} color={key} />
                      </td>
                      <td className="b2-count">
                        {["+15pp", "−12pp", "+8pp", "+12pp", "+15pp"][i]}
                      </td>
                      <td>
                        <ObservationStrip value={totals[i]} />
                      </td>
                      <td>
                        {
                          [
                            "Next step set more often",
                            "Resolved more often when clarified first",
                            "Continued engagement",
                            "Concern persists more often",
                            "Fewer undecided outcomes",
                          ][i]
                        }
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Notice>
              Associations are observed co-occurrence. Buyer readiness, concern type and
              representative experience are not controlled.
            </Notice>
          </Section>
          {lens === "Compare periods" ? (
            <Section title="Comparable observation periods">
              <div className="b2-two-columns">
                <div>
                  <p>Previous period</p>
                  <Position value={measure(12, 28)} color="clarification" />
                </div>
                <div>
                  <p>Current period</p>
                  <Position value={measure(8, 26)} color="clarification" />
                </div>
              </div>
              <Notice>
                Distinct periods; changing eligibility or classification versions can invalidate
                comparison. A change in rate does not explain its cause.
              </Notice>
            </Section>
          ) : lens === "Segmentation" ? (
            <Section title="Explore a comparable segment">
              <Field label="Context">
                <select>
                  <option>All contexts</option>
                  <option>Insurance · phone sales</option>
                  <option>Presentation and concern</option>
                </select>
              </Field>
              <Notice>
                Segment-specific counts are unavailable. The overview counts above have not been
                recalculated for this selection.
              </Notice>
            </Section>
          ) : (
            <Section title="Recurring sequences" meta="26 eligible objection opportunities">
              <div className="b2-association">
                <div>
                  <strong>Clarified first</strong>
                  <ObservationStrip value={measure(6, 8)} />
                  <p>6/8 resolved · 2/8 persisted</p>
                </div>
                <div>
                  <strong>Responded first</strong>
                  <ObservationStrip value={measure(5, 18)} />
                  <p>5/18 resolved · 13/18 persisted</p>
                </div>
              </div>
              <p className="b2-meta">
                Observed association · not causation. Small, uncontrolled groups.
              </p>
            </Section>
          )}
          <Section title="Supporting conversations">
            {data.patterns[0]?.conversationIds.map((id) => {
              const c = data.conversations.find((c) => c.id === id);
              return (
                c && (
                  <button
                    key={id}
                    className="b2-list-row"
                    onClick={() => go("call", undefined, id)}
                  >
                    <span>{c.title}</span>
                    <span>{c.finding}</span>
                  </button>
                )
              );
            })}
          </Section>
        </div>
        <aside className="b2-inspector">
          <p className="b2-meta">SELECTED BEHAVIOR</p>
          <h1>{behaviorLabels[selected]}</h1>
          <Position value={totals[selectedIndex]} color={selected} />
          <Section title="Interpretation">
            <p>
              {selected === "clarification"
                ? finding.interpretation
                : "Frequency describes observed behavior in eligible situations. Review its context before recommending a change."}
            </p>
          </Section>
          <Section title="Evidence limitation">
            <p>{finding.limitation}</p>
          </Section>
          <Section title="What to test">
            <p>{finding.recommendation}</p>
            <p>
              Track clarification and concern resolution in comparable opportunities. Do not infer
              revenue impact.
            </p>
          </Section>
          <div className="b2-actions">
            <Go area="call" id="acme">
              Supporting evidence
            </Go>
            <Go area="development" view="monitoring">
              Monitor
            </Go>
            <Go area="development" view="create">
              Experiment
            </Go>
          </div>
        </aside>
      </div>
      <Modal
        title="Define a behavior"
        description="A draft definition needs eligibility rules and evidence criteria before it can be measured."
        open={definition}
        onClose={() => setDefinition(false)}
      >
        <Field label="Behavior name">
          <input value={name} onChange={(e) => setName(e.target.value)} required />
        </Field>
        <Field label="Eligible opportunity">
          <textarea placeholder="When could this behavior reasonably occur?" />
        </Field>
        <Field label="Evidence rule">
          <textarea placeholder="What observable event establishes occurrence?" />
        </Field>
        <Notice>
          Definitions are not sent to the extraction pipeline. Backend review is required.
        </Notice>
        <Action onClick={() => setDefinition(false)}>Close draft</Action>
      </Modal>
    </>
  );
}
export function People() {
  const { data, location, go, role, personalId } = useWorkspace(),
    [selected, setSelected] = useState(location.id ?? personalId),
    [lens, setLens] = useState(
      location.view === "consistency"
        ? "Consistency"
        : location.view === "contextual-adaptability"
          ? "Contextual adaptability"
          : location.view === "coaching-history"
            ? "Coaching history"
            : "Behavioral profile",
    ),
    [compare, setCompare] = useState(location.view === "compare"),
    [other, setOther] = useState("alex");
  const rows = data.people.filter((p) => role === "manager" || p.id === personalId),
    person = rows.find((p) => p.id === selected) ?? rows[0];
  if (!person)
    return (
      <>
        <IntelligenceNav />
        <Empty title="Representative profiles are not connected" />
      </>
    );
  if (person.id === "jordan" && ["Consistency", "Contextual adaptability"].includes(lens))
    return (
      <>
        <IntelligenceNav />
        <PeopleInvestigation kind={lens} />
      </>
    );
  return (
    <>
      <IntelligenceNav />
      <div className="b2-toolbar">
        <h1>{person.name}</h1>
        <span className="b2-meta">
          {person.calls} analyzed conversations · Observed behaviors, not personality
        </span>
        <span className="b2-spacer" />
        {role === "manager" && (
          <Action onClick={() => setCompare(true)}>Compare representatives</Action>
        )}
      </div>
      <div className="b2-people-layout">
        {role === "manager" && (
          <nav aria-label="Representatives" className="b2-people-list">
            {rows.map((p) => (
              <button
                key={p.id}
                aria-current={p.id === person.id ? "true" : undefined}
                onClick={() => setSelected(p.id)}
              >
                {p.name}
                <small>{p.calls} conversations</small>
              </button>
            ))}
          </nav>
        )}
        <div>
          <Tabs
            items={[
              "Behavioral profile",
              "Coaching history",
              "Consistency",
              "Contextual adaptability",
            ]}
            value={lens}
            onChange={setLens}
          />
          {lens === "Behavioral profile" ? (
            <>
              <FingerprintView values={person.fingerprint} />
              <Section title="Behavioral profile" meta="filled point: representative · mark: team">
                {behaviorKeys.map((key) => (
                  <div className="b2-list-row" key={key}>
                    <span>{behaviorLabels[key]}</span>
                    <Position
                      value={person.fingerprint[key]}
                      color={key}
                      comparison={key === "clarification" ? 8 / 26 : 0.75}
                    />
                  </div>
                ))}
              </Section>
            </>
          ) : lens === "Coaching history" ? (
            <Section title="Coaching history">
              {[
                "Nov 23 · Priority agreed: clarify before responding",
                "Nov 11 · Shared: next-step confirmation example",
                "Nov 02 · First analyzed conversations",
              ].map((x) => (
                <p key={x}>{x}</p>
              ))}
            </Section>
          ) : (
            <Section title={lens}>
              <Notice>
                Comparable context and period samples must be attached to this representative before
                a difference can be interpreted.
              </Notice>
              {behaviorKeys.map((key) => (
                <div className="b2-list-row" key={key}>
                  <span>{behaviorLabels[key]}</span>
                  <Position value={person.fingerprint[key]} color={key} />
                </div>
              ))}
            </Section>
          )}
        </div>
        <aside className="b2-inspector">
          <Section title="Finding · objection clarification">
            <h2 className="b2-editorial">
              {person.name.split(" ")[0]} clarified {person.fingerprint.clarification?.observed} of{" "}
              {person.fingerprint.clarification?.eligible} eligible objections.
            </h2>
            <p>
              Ask one clarifying question before responding. Track the next 6 eligible
              opportunities.
            </p>
            {person.id === "jordan" ? (
              <Go area="call" id="acme">
                Source conversation · Acme
              </Go>
            ) : (
              <Notice>
                Supporting source references have not been supplied for this representative.
              </Notice>
            )}
          </Section>
          <Section title="Because · coaching rationale">
            <p>Clarifying first helps establish the buyer’s actual concern before responding.</p>
          </Section>
          <Notice>
            Small samples are insufficient to establish a reliable difference from the team.
          </Notice>
          <div className="b2-actions">
            <Go area="development" view="create" id={person.id}>
              Plan coaching
            </Go>
            {person.id === "jordan" && (
              <Go area="report" id="weekly-jordan-2026-11-29">
                Weekly report
              </Go>
            )}
          </div>
        </aside>
      </div>
      <Modal
        title="Compare representatives"
        description="Compare context and evidence without ranking people."
        open={compare}
        onClose={() => setCompare(false)}
      >
        <Field label="Compare with">
          <select value={other} onChange={(e) => setOther(e.target.value)}>
            {rows
              .filter((p) => p.id !== person.id)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
          </select>
        </Field>
        <div className="b2-two-columns">
          <div>
            <h2>{person.name}</h2>
            <FingerprintView values={person.fingerprint} />
          </div>
          <div>
            <h2>{data.people.find((p) => p.id === other)?.name}</h2>
            {data.people.find((p) => p.id === other) && (
              <FingerprintView values={data.people.find((p) => p.id === other)!.fingerprint} />
            )}
          </div>
        </div>
        <Notice>Differences are descriptive, with unequal small samples.</Notice>
      </Modal>
    </>
  );
}
export function Prospects() {
  const { data, go, location } = useWorkspace(),
    [selected, setSelected] = useState("decision"),
    [stage, setStage] = useState<number | null>(null);
  const concern = data.concerns.find((c) => c.id === selected) ?? data.concerns[0];
  if (!concern)
    return (
      <>
        <IntelligenceNav />
        <Empty title="Buyer concerns are not connected" />
      </>
    );
  if (["buying-signals", "objections-and-responses"].includes(location.view ?? ""))
    return (
      <>
        <IntelligenceNav />
        <ProspectInvestigation
          kind={location.view === "buying-signals" ? "Buying signals" : "Objections and responses"}
        />
      </>
    );
  return (
    <>
      <IntelligenceNav />
      <div className="b2-intelligence-layout">
        <div>
          <Section
            title="Observed buyer concerns"
            meta="occurrences, not unique buyers · illustrative data"
          >
            {data.concerns.map((c) => (
              <button
                key={c.id}
                className="b2-concern-row"
                aria-pressed={c.id === concern.id}
                onClick={() => setSelected(c.id)}
              >
                <span>
                  <h2>{c.title}</h2>
                  <p>{c.description}</p>
                </span>
                <strong className="b2-count">
                  {c.occurrences}
                  <small>situations</small>
                </strong>
              </button>
            ))}
          </Section>
          <Section title="Where concerns emerge" meta="select a stage dot to investigate">
            <table>
              <thead>
                <tr>
                  <th>Concern</th>
                  {["Discovery", "Presentation", "Summary", "Logistics"].map((t) => (
                    <th key={t}>{t}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.concerns.map((c) => (
                  <tr key={c.id}>
                    <th>{c.title}</th>
                    {c.stages.map((n, i) => (
                      <td key={i}>
                        <button
                          className="b2-stage-dot"
                          aria-label={`${c.title}, ${["Discovery", "Presentation", "Summary", "Logistics"][i]}, ${n} occurrences`}
                          onClick={() => {
                            setSelected(c.id);
                            setStage(i);
                          }}
                        >
                          {n}
                        </button>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            <Notice>
              Occurrence counts are not rates or buyer trajectories. Stage exposure is unknown.
            </Notice>
          </Section>
          {stage !== null && (
            <Section title="Selected stage evidence">
              <p>
                {concern.title} · {["Discovery", "Presentation", "Summary", "Logistics"][stage]}
              </p>
              <Go area="call" id="acme">
                Inspect summarized exchange
              </Go>
              <Notice>The selected stage has no linked recording in the demonstration.</Notice>
            </Section>
          )}
        </div>
        <aside className="b2-inspector">
          <p className="b2-meta">SELECTED BUYER CONCERN · DEMO</p>
          <h1>{concern.title}</h1>
          <Section title="Buyer-stated · paraphrase">
            <p>{concern.description}</p>
          </Section>
          <Section title="Hypothesis · not buyer-stated">
            <p>{concern.hypothesis}</p>
          </Section>
          <Section title="Observed response outcomes">
            {concern.id === "decision" ? (
              <>
                <p>Clarification: 7/10 resolved · 70%</p>
                <p>Answer / material: 4/15 resolved · 27%</p>
                <p>Moved to logistics: 0/3 resolved</p>
              </>
            ) : (
              <Notice>No resolution measurements were supplied for this concern.</Notice>
            )}
          </Section>
          <Notice>
            Small observational samples. Concern resolution is not a sale or evidence of causation.
          </Notice>
          {concern.evidenceIds.length > 0 && (
            <Go area="call" id="acme">
              Investigate evidence
            </Go>
          )}
        </aside>
      </div>
    </>
  );
}
export function Knowledge() {
  const { data, setData, service, role, location, notify } = useWorkspace(),
    [selected, setSelected] = useState("clarify"),
    [filter, setFilter] = useState("All objects"),
    [edit, setEdit] = useState(location.view === "save"),
    [draft, setDraft] = useState(""),
    [history, setHistory] = useState(false);
  const objects = data.knowledge
      .filter((k) => role === "manager" || k.visibility === "personal" || k.maturity === "reviewed")
      .filter((k) => filter !== "Needs review" || k.maturity === "candidate"),
    item = objects.find((k) => k.id === selected) ?? objects[0];
  const save = () => {
    if (service.mode !== "demo") {
      notify("Knowledge editing is awaiting integration. No changes saved.");
      return;
    }
    if (!draft.trim()) return;
    const object: KnowledgeObject = {
      id: crypto.randomUUID(),
      title: draft.trim(),
      maturity: "candidate",
      version: 1,
      guidance: draft.trim(),
      evidenceIds: [],
      visibility: role === "manager" ? "organization" : "personal",
    };
    setData({ ...data, knowledge: [...data.knowledge, object] });
    setEdit(false);
    setDraft("");
    notify("Demonstration draft added in memory. No organization knowledge was saved.");
  };
  if (["edit", "approval", "version-history", "playbook", "object"].includes(location.view ?? ""))
    return <KnowledgeWorkflow />;
  return (
    <>
      <IntelligenceNav />
      <div className="b2-toolbar">
        <Tabs
          items={["All objects", "Needs review", "Reviewed guidance"]}
          value={filter}
          onChange={setFilter}
        />
        <span className="b2-spacer" />
        <Action onClick={() => setEdit(true)}>New knowledge draft</Action>
      </div>
      {!item ? (
        <Empty title="No knowledge objects" />
      ) : (
        <div className="b2-intelligence-layout">
          <div>
            <Section
              title="Knowledge library"
              meta="maturity is review status, not an effectiveness score"
            >
              <table>
                <thead>
                  <tr>
                    <th>Knowledge object</th>
                    <th>Maturity</th>
                    <th>Version</th>
                  </tr>
                </thead>
                <tbody>
                  {objects
                    .filter((k) => filter !== "Reviewed guidance" || k.maturity === "reviewed")
                    .map((k) => (
                      <tr key={k.id} aria-selected={k.id === item.id}>
                        <th>
                          <button className="b2-text-button" onClick={() => setSelected(k.id)}>
                            {k.title}
                          </button>
                        </th>
                        <td>{k.maturity}</td>
                        <td className="b2-count">v{k.version}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </Section>
            <Section title="Knowledge maturity">
              {[
                ["Observation", "A single observed exchange"],
                ["Pattern", "Repeated observation"],
                ["Candidate", "Awaiting human review"],
                ["Reviewed", "Approved, not proven"],
              ].map(([t, b]) => (
                <div className="b2-list-row" key={t}>
                  <strong>{t}</strong>
                  <span>{b}</span>
                </div>
              ))}
            </Section>
            <Section title="Methodology and playbook">
              <p>Clarify before responding. Name the open point back. Confirm who else decides.</p>
              <Notice>
                Guidance needs supporting evidence and human review. Review does not establish
                effectiveness.
              </Notice>
            </Section>
          </div>
          <aside className="b2-inspector">
            <p className="b2-meta">SELECTED KNOWLEDGE</p>
            <h1>{item.title}</h1>
            <p className="b2-meta">
              {item.maturity} · v{item.version} · {item.visibility}
            </p>
            <p>{item.guidance}</p>
            <Section title="Evidence foundation">
              <p>{item.evidenceIds.length} linked summarized moments</p>
              <Go area="call" id="acme">
                Review evidence
              </Go>
            </Section>
            <Section title="Use and applicability">
              <p>Insurance phone sales · presentation and summary. Not for a clear refusal.</p>
            </Section>
            <div className="b2-actions">
              <Action onClick={() => setHistory(true)}>Version history</Action>
              <Action
                onClick={() => {
                  setDraft(item.title);
                  setEdit(true);
                }}
              >
                Edit draft
              </Action>
              {role === "manager" && (
                <Action
                  onClick={() =>
                    notify(
                      "Approval requires server authorization and a versioned review. No approval was recorded.",
                    )
                  }
                >
                  Review approval
                </Action>
              )}
            </div>
          </aside>
        </div>
      )}
      <Modal
        title="Knowledge draft"
        description="Save a candidate for review; it is not automatically an approved playbook."
        open={edit}
        onClose={() => setEdit(false)}
      >
        <Field label="Guidance">
          <textarea value={draft} onChange={(e) => setDraft(e.target.value)} required />
        </Field>
        <Notice>
          Demonstration changes are held in memory only. Source evidence must be attached before
          review.
        </Notice>
        <Action disabled={!draft.trim()} primary onClick={save}>
          Save demonstration draft
        </Action>
      </Modal>
      <Modal
        title="Version history"
        description="Only the current version is available in this adapter."
        open={history}
        onClose={() => setHistory(false)}
      >
        <p>
          {item?.title} · version {item?.version}
        </p>
        <Notice>
          Historical versions have not been loaded. No previous content has been fabricated.
        </Notice>
      </Modal>
    </>
  );
}
