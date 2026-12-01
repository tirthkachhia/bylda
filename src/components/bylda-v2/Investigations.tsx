import { useState } from "react";
import { measure } from "@/lib/bylda-v2/fixtures";
import { useWorkspace } from "./context";
import { Action, Empty, Field, Go, Notice, Section, Tabs } from "./primitives";
import { ObservationStrip, Position } from "./visualizations";

export function BehavioralInvestigation({ kind }: { kind: string }) {
  const { notify, go, data } = useWorkspace();
  const [group, setGroup] = useState("All"),
    [selected, setSelected] = useState("price-acme"),
    [dismissed, setDismissed] = useState<string[]>([]),
    [segment, setSegment] = useState("Price"),
    [branch, setBranch] = useState("clarified");
  if (!data.investigations) return <Empty title="Investigation data is unavailable" />;
  const {
    suggestedPatterns,
    segments: clarificationSegments,
    weeks: clarificationWeeks,
    evidence: investigationEvidence,
  } = data.investigations;
  const evidence = investigationEvidence.find((e) => e.id === selected) ?? investigationEvidence[0];
  return (
    <>
      <div className="b2-toolbar">
        <Go area="intelligence">Behavioral landscape</Go>
        <h1>{kind}</h1>
        <span className="b2-spacer" />
        <Go area="development" view="recommendation">
          Development recommendation
        </Go>
      </div>
      {kind === "Patterns" ? (
        <>
          <h2>Three sequences recur that your definitions do not cover yet.</h2>
          {suggestedPatterns
            .filter((p) => !dismissed.includes(p.id))
            .map((p) => (
              <Section
                key={p.id}
                title={p.title}
                meta={`${p.calls} calls · ${p.reps} representatives · ${p.maturity}`}
              >
                <p>{p.note}</p>
                <div className="b2-actions">
                  <Go area="intelligence" view="evidence">
                    Review evidence
                  </Go>
                  <Go area="intelligence" view="define">
                    Define as behavior
                  </Go>
                  <Action
                    onClick={() => {
                      setDismissed((v) => [...v, p.id]);
                      notify("Suggestion hidden in this review only. No definition was changed.");
                    }}
                  >
                    Dismiss
                  </Action>
                </div>
              </Section>
            ))}
          <Notice>
            Bylda proposes. A person decides whether a pattern becomes a behavior that is tracked.
          </Notice>
        </>
      ) : kind === "Segmentation" ? (
        <>
          <Field label="Split by">
            <select>
              <option>Objection type</option>
              <option disabled>Representative · not supplied</option>
              <option disabled>Call type · not supplied</option>
              <option disabled>Tenure · not supplied</option>
            </select>
          </Field>
          <table>
            <thead>
              <tr>
                <th>Segment</th>
                <th>Clarified</th>
                <th>Observed</th>
                <th>Evidence</th>
              </tr>
            </thead>
            <tbody>
              {clarificationSegments.map((s) => (
                <tr key={s.name} aria-selected={segment === s.name}>
                  <th>
                    <button className="b2-text-button" onClick={() => setSegment(s.name)}>
                      {s.name}
                    </button>
                  </th>
                  <td>{s.observed}</td>
                  <td>{s.eligible}</td>
                  <td>
                    {s.eligible < 5 ? "Counts only" : s.eligible < 10 ? "Limited" : "Developing"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <Section title={`Selected segment · ${segment}`}>
            {clarificationSegments
              .filter((s) => s.name === segment)
              .map((s) =>
                s.eligible >= 5 ? (
                  <Position key={s.name} value={measure(s.observed, s.eligible)} />
                ) : (
                  <p key={s.name}>
                    {s.observed} of {s.eligible} · too few to interpret a rate
                  </p>
                ),
              )}
          </Section>
          <Notice>
            Smaller segments are noisier. Counts describe this separate illustrative segment cohort,
            not unique calls across the whole product.
          </Notice>
        </>
      ) : kind === "Trends" ? (
        <Section title="Objection clarification over time" meta="weekly counts · 8 weeks">
          <h2>Lower in the last 30 days. Weekly samples are small.</h2>
          <div className="b2-trend-plot">
            {clarificationWeeks.map(([n, d], i) => (
              <button
                key={i}
                onClick={() =>
                  notify(
                    `Week ${40 + i}: ${n} of ${d} eligible situations; source recordings are not mapped.`,
                  )
                }
              >
                <span className="b2-meta">Wk {40 + i}</span>
                <Position value={measure(n, d)} />
              </button>
            ))}
          </div>
          <Notice>
            No trend line is fitted. The uncertainty method is not defined in the specification, so
            a calculated confidence band is not invented.
          </Notice>
          <Go area="intelligence" view="compare-periods">
            Compare two periods
          </Go>
        </Section>
      ) : kind === "Outcome relationships" ? (
        <div className="b2-intelligence-layout">
          <Section title="Observed sequences · not causal effects">
            <div className="b2-flow-diagram">
              <div className="b2-flow-origin">26 objection opportunities</div>
              <div className="b2-flow-branches">
                {[
                  { id: "clarified", title: "Clarified first", n: 8, resolved: 6, persisted: 2 },
                  { id: "responded", title: "Responded first", n: 18, resolved: 5, persisted: 13 },
                ].map((b) => (
                  <div key={b.id} className="b2-flow-branch">
                    <button aria-pressed={branch === b.id} onClick={() => setBranch(b.id)}>
                      {b.title}
                      <strong>{b.n}/26</strong>
                    </button>
                    <div>
                      <span>
                        {b.resolved}/{b.n} resolved
                      </span>
                      <span>
                        {b.persisted}/{b.n} persisted
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <Notice>
              Counts are objection opportunities, not unique calls. Compare concern type, stage and
              representative experience before interpreting a difference.
            </Notice>
          </Section>
          <aside className="b2-inspector">
            <Section title="Selected relationship">
              <h2>{branch === "clarified" ? "Clarified first" : "Responded first"}</h2>
              <p>
                {branch === "clarified"
                  ? "6 of 8 resolved · 2 of 8 persisted"
                  : "5 of 18 resolved · 13 of 18 persisted"}
              </p>
            </Section>
            <Section title="Counterexamples">
              <p>Two clarifications did not resolve the concern. Five direct responses did.</p>
            </Section>
            <Notice>Small, uncontrolled groups. No causal or revenue effect is established.</Notice>
          </aside>
        </div>
      ) : kind === "Fingerprint comparison" ? (
        <>
          <h2>Two comparable price conversations</h2>
          <table>
            <thead>
              <tr>
                <th>Dimension</th>
                <th>Cedar · resolved</th>
                <th>Acme · not resolved</th>
                <th>Reading</th>
              </tr>
            </thead>
            <tbody>
              {[
                ["Clarify", "Asked at 12:15", "Not asked", "Largest difference"],
                ["Next step", "Time confirmed", "No time", "Differs"],
                ["Discovery", "4 questions", "3 questions", "Similar"],
                ["Control", "Rep led recap", "Buyer led close", "Observed, hard to judge"],
              ].map((row) => (
                <tr key={row[0]}>
                  {row.map((c) => (
                    <td key={c}>{c}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <Notice>
            Two calls show what differed, not why one resolved. This comparison cohort is not the
            personal weekly report.
          </Notice>
        </>
      ) : (
        <div className="b2-intelligence-layout">
          <div>
            <Tabs
              items={["All", "Supporting", "Contradictory", "Unclear"]}
              value={group}
              onChange={setGroup}
            />
            {investigationEvidence
              .filter((e) => group === "All" || e.group === group)
              .map((e) => (
                <button
                  key={e.id}
                  className="b2-list-row"
                  aria-pressed={selected === e.id}
                  onClick={() => setSelected(e.id)}
                >
                  <span className="b2-count">{e.time}</span>
                  <span>
                    <strong>{e.name}</strong>
                    <small>{e.reading}</small>
                    <q>{e.quote}</q>
                  </span>
                </button>
              ))}
            {group === "Unclear" && (
              <Notice>
                Three uncertain speaker-separation observations are described by the specification,
                but their source records are unavailable. They are not counted either way.
              </Notice>
            )}
            <Notice>
              These are separate price-objection investigation illustrations. Source recordings are
              not linked; the quotations are not substituted into another conversation's transcript.
            </Notice>
          </div>
          <aside className="b2-inspector">
            <Section title={evidence.reading}>
              <p>
                {evidence.name} · {evidence.time}
              </p>
              <blockquote>{evidence.quote}</blockquote>
            </Section>
            <Section title="Reading this evidence">
              <p>
                Five objections resolved without a clarifying question. Contradictions stay visible.
                Lead source and quote size are not controlled.
              </p>
            </Section>
            <Action onClick={() => go("development", "recommendation")}>
              Review a coaching hypothesis
            </Action>
          </aside>
        </div>
      )}
    </>
  );
}

export function PeopleInvestigation({ kind }: { kind: string }) {
  const { data } = useWorkspace();
  const [context, setContext] = useState("ambiguous"),
    [evidence, setEvidence] = useState(true),
    [call, setCall] = useState(12);
  if (!data.investigations)
    return <Empty title="Comparable personal context data is unavailable" />;
  const { buyerContexts } = data.investigations;
  const chosen = buyerContexts.find((c) => c.id === context)!;
  return (
    <>
      <div className="b2-toolbar">
        <Go area="people" view="dossier" id="jordan">
          Rep dossier
        </Go>
        <h1>Jordan Richards · {kind}</h1>
      </div>
      {kind === "Contextual adaptability" ? (
        <div className="b2-intelligence-layout">
          <div>
            <Section
              title="First response after a buyer concern"
              meta="illustrative context sample"
            >
              <p>
                Compare response frequencies within a context; these are not performance scores.
              </p>
              <table>
                <thead>
                  <tr>
                    <th>Buyer context</th>
                    <th>Direct</th>
                    <th>Clarifies</th>
                  </tr>
                </thead>
                <tbody>
                  {buyerContexts.map((c) => (
                    <tr key={c.id} aria-selected={chosen.id === c.id}>
                      <th>
                        <button className="b2-text-button" onClick={() => setContext(c.id)}>
                          {c.label}
                          <small>{c.description}</small>
                        </button>
                      </th>
                      <td>
                        <Position value={measure(c.direct, c.eligible)} color="premature" />
                      </td>
                      <td>
                        <Position value={measure(c.clarifies, c.eligible)} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Section>
            <Notice>Demo context labels may overlap. Do not sum rows as unique calls.</Notice>
            <Action onClick={() => setEvidence((v) => !v)}>
              {evidence ? "Hide" : "Show"} comparison evidence
            </Action>
            {evidence && (
              <Section title={`Conversation evidence · ${chosen.label}`}>
                <p>Direct response: {chosen.direct} hypothetical observations.</p>
                <p>Clarification first: {chosen.clarifies} hypothetical observations.</p>
                <Notice>
                  Source evidence is not linked. Buyer context, timestamped transcript and audio
                  must be attached before review.
                </Notice>
              </Section>
            )}
          </div>
          <aside className="b2-inspector">
            <Section title={`Selected context · ${chosen.label}`}>
              <p>
                {chosen.eligible} opportunities · {chosen.direct} direct responses ·{" "}
                {chosen.clarifies} clarifies first
              </p>
            </Section>
            <Section title="What this could mean">
              <p>
                Direct answers are more frequent in this illustrative group. That does not establish
                whether they were premature or effective.
              </p>
            </Section>
            <Notice>
              Small hypothetical sample. No source recordings or buyer outcomes are linked.
            </Notice>
          </aside>
        </div>
      ) : (
        <>
          <Section
            title="Discovery is frequent. Clarification varies across calls."
            meta="last 12 calls · order, not elapsed time"
          >
            <div className="b2-toolbar">
              {[8, 12].map((n) => (
                <Action key={n} onClick={() => setCall(n)}>
                  Inspect call {String(n).padStart(2, "0")}
                </Action>
              ))}
            </div>
            <p>
              Call {call}: objection clarification ·{" "}
              {call === 8 ? "observed" : "opportunity, not observed"}
            </p>
            <Notice>
              Only the explicitly described call observations can be inspected here. A complete
              source-bound sequence is unavailable.
            </Notice>
            {[
              ["Needs discovery", 11, 12],
              ["Objection clarification", 3, 10],
              ["Active listening", 10, 12],
              ["Next-step confirmation", 10, 12],
            ].map(([label, n, d]) => (
              <div className="b2-list-row" key={label}>
                <span>{label}</span>
                <ObservationStrip value={measure(Number(n), Number(d))} />
              </div>
            ))}
          </Section>
          <Notice>
            Source recordings and timestamps are not mapped to this illustrative sequence. A gap
            means no eligible opportunity, not a low performance score.
          </Notice>
        </>
      )}
    </>
  );
}

export function ProspectInvestigation({ kind }: { kind: string }) {
  const { data } = useWorkspace();
  const [selected, setSelected] = useState("start");
  if (!data.investigations) return <Empty title="Buyer investigation data is unavailable" />;
  const { buyingSignals, objectionResponses } = data.investigations;
  const signal = buyingSignals.find((s) => s.id === selected) ?? buyingSignals[0];
  return (
    <>
      <div className="b2-toolbar">
        <Go area="prospects">Prospect intelligence</Go>
        <h1>{kind}</h1>
      </div>
      {kind === "Buying signals" ? (
        <div className="b2-intelligence-layout">
          <Section title="Observed buying signals" meta="illustrative data">
            <table>
              <thead>
                <tr>
                  <th>Observed signal</th>
                  <th>Calls</th>
                  <th>Followed by next step</th>
                  <th>Typical response</th>
                </tr>
              </thead>
              <tbody>
                {buyingSignals.map((s) => (
                  <tr key={s.id} aria-selected={signal.id === s.id}>
                    <th>
                      <button className="b2-text-button" onClick={() => setSelected(s.id)}>
                        {s.title}
                      </button>
                    </th>
                    <td>{s.calls}</td>
                    <td>
                      {s.nextStep === null
                        ? "Insufficient evidence"
                        : `${s.nextStep}/${s.calls - s.unknown!} known`}
                      <small>
                        {s.unknown === null
                          ? "Outcome split unavailable"
                          : `${s.unknown} outcomes unavailable`}
                      </small>
                    </td>
                    <td>{s.response}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Notice>
              Signals may overlap. Next-step fractions use known outcomes only. Association does not
              establish buying intent or predict a sale.
            </Notice>
          </Section>
          <aside className="b2-inspector">
            <Section title={signal.title}>
              <p>{signal.calls} calls</p>
              {signal.nextStep !== null ? (
                <>
                  <p>
                    {signal.nextStep} next step set · {signal.noNextStep} no next step recorded ·{" "}
                    {signal.unknown} unavailable
                  </p>
                  <Position value={measure(signal.nextStep, signal.calls - signal.unknown!)} />
                </>
              ) : (
                <Notice>No outcome split is supplied.</Notice>
              )}
            </Section>
            <Section title="Evidence limits">
              <p>A next step is not a sale. No baseline or controlled comparison is available.</p>
            </Section>
          </aside>
        </div>
      ) : (
        <>
          <table>
            <thead>
              <tr>
                <th>Response type</th>
                <th>Used</th>
                <th>Concern settled</th>
                <th>Example</th>
              </tr>
            </thead>
            <tbody>
              {objectionResponses.map((r) => (
                <tr key={r.title}>
                  <th>{r.title}</th>
                  <td>{r.used}</td>
                  <td>
                    {r.resolved} of {r.known}
                  </td>
                  <td>{r.example} · source unavailable</td>
                </tr>
              ))}
            </tbody>
          </table>
          <Notice>
            Settled counts exclude unavailable outcomes. Denominators differ by row; small groups
            are anecdotes. This is a separate illustrative price cohort.
          </Notice>
          <Go area="knowledge" view="edit" id="price-handling">
            Review a playbook draft
          </Go>
        </>
      )}
    </>
  );
}
