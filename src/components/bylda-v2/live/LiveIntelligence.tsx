import { Interpretation } from "@/components/app/coaching/Interpretation";
import { SalesEvidence } from "./SalesEvidence";
import { useState } from "react";
import { useLiveEvidence } from "./use-live-evidence";
import { useWorkspace } from "../context";
import { Action, Empty, Go, Section } from "../primitives";
import { QueryState } from "./QueryState";
import { BEHAVIOR_LABELS } from "@/lib/coaching/behavior";
import { ScopedRecordedOutcomes } from "@/components/app/coaching/RecordedOutcomes";
import { IntelligenceNav } from "../Intelligence";

export function LiveProspects() {
  const { service, sourceFilter } = useWorkspace();
  const c = service.context!;
  const e = useLiveEvidence();
  const [visible, setVisible] = useState(100);
  const [buyerFamily, setBuyerFamily] = useState<keyof typeof BEHAVIOR_LABELS | null>(null);
  const observations = (e.summary?.usable ?? []).filter((item) => item.evidence.buyer.length > 0);
  const groups = [...new Set(observations.map((item) => item.family))]
    .map((family) => ({ family, items: observations.filter((item) => item.family === family) }))
    .sort((a, b) => b.items.length - a.items.length);
  const group = groups.find(({ family }) => family === buyerFamily) ?? groups[0];
  const example = group?.items[0];
  const source = example?.evidence.buyer[0];
  return (
    <>
      <IntelligenceNav />
      <SalesEvidence
        days={sourceFilter?.days ?? 60}
        rep={c.manager ? sourceFilter?.repId : c.representativeId}
      />
      <QueryState pending={e.pending} error={e.error} retry={e.retry}>
        {!group || !example || !source ? (
          <Empty
            title="No usable observations in this period"
            action={<Go area="calls">Inspect calls</Go>}
          />
        ) : (
          <div className="b2-behavioral-layout">
            <div>
              <Section title="Observed buyer responses" meta="Examples grouped by behavior">
                <ul className="b2-buyer-groups">
                  {groups.map(({ family, items }) => (
                    <li key={family}>
                      <button
                        type="button"
                        aria-pressed={family === group.family}
                        onClick={() => {
                          setBuyerFamily(family);
                          setVisible(100);
                        }}
                      >
                        <span>
                          <strong>{BEHAVIOR_LABELS[family]}</strong>
                          <small>{items[0].evidence.buyer[0].text}</small>
                        </span>
                        <meter
                          min={0}
                          max={groups[0].items.length}
                          value={items.length}
                          aria-label={`${BEHAVIOR_LABELS[family]} exchanges`}
                        />
                        <span className="b2-count">{items.length}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </Section>
              <Section title="Supporting conversations">
                <div className="b2-table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Buyer response</th>
                        <th>Stage</th>
                        <th>Source</th>
                      </tr>
                    </thead>
                    <tbody>
                      {group.items.slice(0, visible).map((item) => (
                        <tr key={item.id}>
                          <td>{item.evidence.buyer[0].text}</td>
                          <td>{item.assessment.stage.replaceAll("_", " ")}</td>
                          <td>
                            <Go
                              area="call"
                              view={`source:${item.run_id}:${item.evidence.buyer[0].turn_id}`}
                              id={item.call_id}
                            >
                              View exchange
                            </Go>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {group.items.length > visible && (
                  <Action onClick={() => setVisible((n) => n + 100)}>Show more observations</Action>
                )}
              </Section>
            </div>
            <aside className="b2-inspector b2-call-coaching" aria-label="Selected buyer response">
              <p className="b2-meta">Example exchange · {group.items.length} observations</p>
              <h2>{BEHAVIOR_LABELS[group.family]}</h2>
              <Interpretation text={example.assessment.interpretation} />
              <h3>Buyer’s words</h3>
              <blockquote>{source.text}</blockquote>
              {example.evidence.rep[0] && (
                <>
                  <h3>Rep’s words</h3>
                  <blockquote>{example.evidence.rep[0].text}</blockquote>
                </>
              )}
              <Go
                area="call"
                view={`source:${example.run_id}:${source.turn_id}`}
                id={example.call_id}
              >
                Read full exchange
              </Go>
            </aside>
          </div>
        )}
      </QueryState>
      <details className="b2-observation-details">
        <summary>Recorded outcomes</summary>
        <ScopedRecordedOutcomes
          organizationId={c.organizationId}
          repId={c.manager ? sourceFilter?.repId : c.representativeId}
        />
      </details>
    </>
  );
}
