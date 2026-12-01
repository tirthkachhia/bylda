import { useWorkspace } from "./context";
import { Empty, Go, Section, Notice } from "./primitives";
import { FingerprintView, Position } from "./visualizations";
import { behaviorKeys, behaviorLabels } from "@/lib/bylda-v2/types";
export function Home() {
  const { data, role, personalId, go } = useWorkspace();
  const personal = role === "representative",
    rep = data.people.find((p) => p.id === personalId),
    finding = data.findings[0];
  if (!finding)
    return (
      <Empty
        title="Your intelligence starts with evidence"
        action={<Go area="calls">Open conversations</Go>}
      >
        Your existing calls remain available. The new intelligence views need an adapter for
        verified behavioral events and eligibility counts.
      </Empty>
    );
  if (personal)
    return (
      <div className="b2-personal-home">
        <div>
          <Section title="Development briefing">
            <h1>Clarify the concern before answering.</h1>
            <p>
              You clarified before responding in 2 of 6 situations. Try one clarifying question,
              then review your next 6 opportunities.
            </p>
            <Go area="development">Open briefing</Go>
          </Section>
          <Section title="Recent conversations" action={<Go area="calls">All</Go>}>
            {data.conversations
              .filter((c) => c.representativeId === personalId)
              .slice(0, 4)
              .map((c) => (
                <button
                  className="b2-list-row"
                  key={c.id}
                  onClick={() => go("call", undefined, c.id)}
                >
                  <span>
                    <strong>{c.title}</strong>
                    <small>
                      {c.occurredAt} · {c.outcome}
                    </small>
                  </span>
                  <span>{c.finding}</span>
                </button>
              ))}
          </Section>
          <Section title="Winning behaviors" meta="observed strengths">
            {[
              "Consequence-focused discovery",
              "Specific next-step confirmation",
              "Summarizing before moving on",
            ].map((t, i) => (
              <div className="b2-list-row" key={t}>
                <span>{t}</span>
                <Position
                  value={rep?.fingerprint[behaviorKeys[i]] ?? null}
                  color={behaviorKeys[i]}
                />
              </div>
            ))}
            <Go area="knowledge">Learn from shared examples</Go>
          </Section>
        </div>
        <div>
          <Section title="Your behavioral profile" meta="dot = your observed rate">
            {rep && <FingerprintView values={rep.fingerprint} />}
            <p>
              You explore needs and confirm next steps. Clarifying objections is your next
              development focus.
            </p>
          </Section>
          <Section title="Personal progression" meta="previous 30 → last 30">
            {["discovery", "clarification", "next-step"].map((key) => (
              <div className="b2-list-row" key={key}>
                <span>{behaviorLabels[key as keyof typeof behaviorLabels]}</span>
                <Position
                  value={rep?.fingerprint[key as keyof typeof behaviorLabels] ?? null}
                  color={key}
                />
              </div>
            ))}
            <Notice>Small samples. Read direction, not precision.</Notice>
          </Section>
        </div>
      </div>
    );
  return (
    <>
      <div className="b2-home-intro">
        <div>
          <h1>Discovery is improving. Objections need attention.</h1>
          <p className="b2-secondary">
            Representatives identify buyer needs more often. When they respond before clarifying
            concerns, buyers can remain uncertain as the conversation moves toward commitment.
          </p>
          <Go area="reports">Read the full team report</Go>
        </div>
        <Section title="Significant developments" meta="vs previous 30 days">
          {[
            ["Needs discovery", "Improvement across six representatives", "+15pp", "discovery"],
            [
              "Objection clarification",
              "Recurring unresolved buyer uncertainty",
              "−12pp",
              "clarification",
            ],
            ["Coverage assurances", "Supporting exchanges require review", "2 events", "premature"],
          ].map(([name, desc, delta, key]) => (
            <button
              key={key}
              className="b2-development-row"
              data-behavior={key}
              onClick={() => go("intelligence", "behavior", key)}
            >
              <strong>{name}</strong>
              <span className="b2-secondary">{desc}</span>
              <span className="b2-count">{delta}</span>
            </button>
          ))}
        </Section>
      </div>
      <div className="b2-home-main">
        <Section
          title="Team behavioral landscape"
          meta="rate by representative"
          action={<Go area="intelligence">Open behavioral intelligence</Go>}
        >
          <div className="b2-table-scroll b2-landscape">
            <table>
              <thead>
                <tr>
                  <th>Representative</th>
                  {behaviorKeys.map((key) => (
                    <th key={key}>{behaviorLabels[key]}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.people.map((person) => (
                  <tr key={person.id}>
                    <th>
                      <button
                        className="b2-text-button"
                        onClick={() => go("people", "dossier", person.id)}
                      >
                        {person.name}
                      </button>
                    </th>
                    {behaviorKeys.map((key) => (
                      <td key={key}>
                        <button
                          className="b2-cell-button"
                          onClick={() => go("intelligence", "behavior", key)}
                          aria-label={`${person.name}, ${behaviorLabels[key]}`}
                        >
                          <Position
                            value={person.fingerprint[key]}
                            color={key}
                            comparison={key === "clarification" ? 8 / 26 : 0.75}
                          />
                        </button>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="b2-meta">
              Observed / eligible opportunities · dot = representative · tick = team · small
              denominators are not rankings
            </p>
          </div>
          <div className="b2-mobile-rates">
            {behaviorKeys.map((key, i) => (
              <div className="b2-list-row" key={key}>
                <span>{behaviorLabels[key]}</span>
                <Position value={data.teamFingerprint?.[key] ?? null} color={key} />
              </div>
            ))}
            <Notice>Team comparisons are available on a larger screen.</Notice>
          </div>
        </Section>
        <div>
          <Section title="Development priority">
            <h3>{finding.title}</h3>
            <p className="b2-meta">Relevant to six representatives · 11 supporting conversations</p>
            <div className="b2-actions">
              <Go area="call" id="acme">
                Inspect evidence
              </Go>
              <Go area="development" view="create">
                Create experiment
              </Go>
            </div>
          </Section>
          <Section title="Emerging patterns">
            {data.patterns.map((p) => (
              <button
                key={p.id}
                className="b2-pattern"
                onClick={() => go("calls", "Patterns", p.id)}
              >
                <h3>{p.title}</h3>
                <p className="b2-meta">
                  {p.observations} observations · {p.conversationIds.length} illustrative
                  conversations shown
                </p>
                <p>
                  {p.id === "response-first"
                    ? "Surface objections are answered before the underlying concern is explored."
                    : "Enrollment discussion begins while uncertainty is unresolved."}
                </p>
              </button>
            ))}
          </Section>
        </div>
      </div>
      <div className="b2-home-bottom">
        <Section title="Behavioral relationships" meta="observed association, not cause">
          <table>
            <thead>
              <tr>
                <th>Observed behavior</th>
                <th>Buyer response</th>
                <th>Rate</th>
              </tr>
            </thead>
            <tbody>
              {[
                ["Clarification first", "Concern resolved", "75% · 6/8"],
                ["Direct response", "Concern persists", "72% · 13/18"],
                ["Acknowledgment", "Continued engagement", "68% · 17/25"],
              ].map((row) => (
                <tr key={row[0]}>
                  {row.map((s) => (
                    <td key={s}>{s}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
        <Section title="Progression" meta="change in rate">
          {behaviorKeys.map((key, i) => (
            <div className="b2-list-row" key={key}>
              <span>{behaviorLabels[key]}</span>
              <span className="b2-count" data-behavior={key}>
                {["+15pp", "−12pp", "+8pp", "+12pp ↑ unfavorable", "+15pp"][i]}
              </span>
            </div>
          ))}
        </Section>
        <Section
          title="Monitored intelligence"
          action={
            <Go area="development" view="monitoring">
              Configure
            </Go>
          }
        >
          <p>Clarification before response</p>
          <p className="b2-meta">Below your watch level since Nov 23</p>
          <p>Next-step confirmation</p>
          <p className="b2-meta">New supporting conversations: 6</p>
          <p>Coverage assurance statements</p>
          <p className="b2-meta">2 events waiting for review</p>
        </Section>
      </div>
    </>
  );
}
