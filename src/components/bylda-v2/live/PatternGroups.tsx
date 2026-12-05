import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useWorkspace } from "../context";
import { Action, Modal, Notice } from "../primitives";
import { BehaviorIcon, FingerprintGlyph } from "../visualizations";
import { QueryState } from "./QueryState";
import { CanonicalSourceReview } from "./CanonicalPatterns";
import {
  canonicalExplorerQuery,
  canonicalProfilesQuery,
  type ExplorerScope,
} from "@/lib/bylda-v2/canonical";
import { behaviorLabels, type BehaviorKey } from "@/lib/bylda-v2/types";
import { landscapeFingerprint } from "@/lib/bylda-v2/landscape";
import { formatDuration } from "@/lib/coaching/calls";

export function CanonicalPatterns({
  initialBehavior,
  ...scope
}: ExplorerScope & { initialBehavior?: BehaviorKey }) {
  const { service, sourceFilter, go } = useWorkspace(),
    c = service.context!;
  const effectiveScope = {
    ...scope,
    days: scope.days ?? sourceFilter?.days ?? 60,
    repId: c.manager ? (scope.repId ?? sourceFilter?.repId) : c.representativeId,
  };
  const q = useQuery(canonicalExplorerQuery(c.organizationId, effectiveScope));
  const [selected, setSelected] = useState<BehaviorKey | null>(initialBehavior ?? null);
  const exampleIds = [
    ...new Set(q.data?.rows.flatMap((row) => row.examples.map((example) => example.id)) ?? []),
  ];
  const profiles = useQuery(canonicalProfilesQuery(c.organizationId, exampleIds));
  return (
    <div className="b2-pattern-groups">
      <p className="b2-meta b2-chart-caption">
        Grouped by observed behavior · a conversation can appear in more than one group ·{" "}
        {q.data?.totalCalls ?? "—"} matching conversations
      </p>
      <QueryState pending={q.isPending} error={q.error} retry={q.refetch}>
        {q.data?.rows.map((row) => (
          <section
            className="b2-pattern-group"
            key={row.behavior}
            aria-label={`${behaviorLabels[row.behavior]} pattern`}
          >
            <div className="b2-pattern-group-heading">
              <h2 className="b2-behavior-label">
                <BehaviorIcon behavior={row.behavior} />
                {behaviorLabels[row.behavior]}
              </h2>
              <p className="b2-meta">
                {row.current.observed} observations · {row.observedCalls} conversations
              </p>
              <p className="b2-meta">
                {row.current.observed}/{row.current.eligible} eligible ·{" "}
                {row.current.eligible
                  ? `${((100 * row.current.observed) / row.current.eligible).toFixed(1)}%`
                  : "Not measured"}
              </p>
              <p className="b2-meta">
                {row.recurring
                  ? "Recurring source sample"
                  : row.current.eligible
                    ? "Small descriptive sample"
                    : "No eligible source evidence"}
              </p>
              <button
                className="b2-link"
                disabled={!row.current.eligible}
                onClick={() => setSelected(row.behavior)}
              >
                Investigate pattern ›
              </button>
            </div>
            <div className="b2-pattern-conversations">
              {row.examples.slice(0, 4).map((example) => (
                <button
                  key={example.id}
                  className="b2-pattern-conversation"
                  onClick={() =>
                    go("call", `canonical:${example.run_id}:${example.anchor}`, example.id)
                  }
                >
                  <FingerprintGlyph
                    values={landscapeFingerprint(
                      profiles.data?.find((profile) => profile.callId === example.id)?.rows,
                    )}
                  />
                  <strong>{example.title}</strong>
                  <span className="b2-secondary">{example.rep_name ?? "Unassigned"}</span>
                  <span className="b2-pattern-finding">{example.opportunity}</span>
                  <span className="b2-count">{formatDuration(example.duration)}</span>
                </button>
              ))}
              {!row.examples.length && (
                <p className="b2-meta">
                  {row.current.eligible
                    ? "No observed occurrence in this eligible sample. Inspect the explicit non-occurrences."
                    : "Analyze a conversation or choose another source window."}
                </p>
              )}
              {row.observedCalls > 4 && (
                <button className="b2-link" onClick={() => setSelected(row.behavior)}>
                  All {row.observedCalls} supporting conversations ›
                </button>
              )}
            </div>
          </section>
        ))}
        {!q.data?.rows.length && <Notice>Canonical behavior metrics are unavailable.</Notice>}
        {profiles.error && (
          <Notice>
            Conversation fingerprints could not load.{" "}
            <Action onClick={() => void profiles.refetch()}>Retry fingerprints</Action>
          </Notice>
        )}
      </QueryState>
      <Modal
        open={!!selected}
        title={
          selected ? `${behaviorLabels[selected]} · source investigation` : "Source investigation"
        }
        description="All eligible source observations, including measured non-occurrences, under the same filters."
        onClose={() => setSelected(null)}
      >
        {selected && (
          <CanonicalSourceReview
            key={selected}
            initialBehavior={selected}
            callIds={scope.callIds}
            repId={effectiveScope.repId}
            search={scope.search}
            outcome={scope.outcome}
            sourcesOnly
            measurement={q.data?.rows.find((row) => row.behavior === selected)?.current}
            period={q.data?.period}
          />
        )}
      </Modal>
    </div>
  );
}
