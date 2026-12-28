import { useInfiniteQuery } from "@tanstack/react-query";
import {
  Dialog,
  DialogClose,
  DialogDescription,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
} from "@/components/ui/dialog";
import { Content } from "@radix-ui/react-dialog";
import { ArrowUpRight, Info, X } from "lucide-react";
import { canonicalObservationsQuery } from "@/lib/bylda-v2/canonical";
import type { Landscape } from "@/lib/bylda-v2/landscape";
import { clean, coachingFor } from "@/lib/bylda-v2/coaching";
import { behaviorLabels, behaviorPractice, type BehaviorKey } from "@/lib/bylda-v2/types";
import { useWorkspace } from "../context";

import { BehaviorIcon } from "../visualizations";
import { QueryState } from "./QueryState";

export function HomeBehaviorInspector({
  rep,
  behavior,
  sample,
  team,
  trigger,
  onClose,
}: {
  rep: { id: string; name: string };
  behavior: BehaviorKey;
  sample?: Landscape;
  team?: Landscape;
  trigger: HTMLButtonElement;
  onClose: () => void;
}) {
  const { go, service } = useWorkspace();
  const period = sample?.current.period;
  const sources = useInfiniteQuery({
    ...canonicalObservationsQuery(service.context!.organizationId, {
      since: period?.start,
      until: period?.end,
      repId: rep.id,
      behavior,
    }),
    enabled: Boolean(period && sample?.current.eligible),
  });
  const sampleEvents = new Set(sample?.current.eventIds);
  const examples = (sources.data?.pages[0]?.items ?? []).filter((item) =>
    sampleEvents.has(item.id),
  );
  const example = examples.find((item) => !item.observed) ?? examples[0];
  const coaching = example ? coachingFor(example) : null;
  const label = behaviorLabels[behavior];
  const count = (row?: Landscape) =>
    row?.current.eligible ? (
      <>
        {row.current.observed} <span>of {row.current.eligible}</span>
      </>
    ) : (
      "—"
    );
  const explanation = clean(example?.explanation ?? "");
  const calls = sample?.current.calls ?? 0;
  const view = example ? `canonical:${example.run_id}:${example.anchor}` : "";
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogPortal>
        <DialogOverlay className="b2-overview-backdrop" />
        <Content
          className="b2-modal b2-home-inspector b2-overview"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (trigger.isConnected) trigger.focus({ preventScroll: true });
          }}
        >
          <div className="b2-overview-body">
            <header className="b2-overview-head">
              <DialogTitle className="b2-overview-title">
                <span className="b2-overview-label">{rep.name}</span>
                <span className="b2-skill-name">
                  <BehaviorIcon behavior={behavior} />
                  {label}
                </span>
              </DialogTitle>
              <DialogClose aria-label="Close behavior inspector">
                <X size={18} aria-hidden="true" />
              </DialogClose>
            </header>
            <DialogDescription className="sr-only">
              Representative and team measurements for the selected behavior.
            </DialogDescription>
            <dl
              className="b2-home-inspector-counts"
              aria-label="Behavior observed out of eligible opportunities"
            >
              <div>
                <dt>Rep</dt>
                <dd>{count(sample)}</dd>
              </div>
              <div>
                <dt>Team</dt>
                <dd>{count(team)}</dd>
              </div>
            </dl>
            <div className="b2-sample-context">
              {sample?.current.eligible ? (
                <span>
                  {calls} {calls === 1 ? "call" : "calls"} reviewed for {rep.name}
                </span>
              ) : sample ? (
                "No chances recorded in this period."
              ) : (
                "No measurement is available."
              )}
              {sample?.limitation && !!sample.current.eligible && (
                <span>
                  <Info size={14} aria-hidden />
                  Small sample. This may not reflect typical calls.
                </span>
              )}
            </div>
            {Boolean(sample?.current.eligible) && (
              <QueryState pending={sources.isPending} error={sources.error} retry={sources.refetch}>
                {example && (
                  <section className="b2-overview-section">
                    <h3 className="b2-overview-label">Example exchange</h3>
                    <p className="b2-overview-lead">{explanation || example.opportunity}</p>
                    {explanation &&
                      example.opportunity &&
                      explanation !== clean(example.opportunity) && (
                        <p className="b2-overview-note">{example.opportunity}</p>
                      )}
                    <button
                      className="b2-link"
                      onClick={() => go("call", view, example.call_id, { repId: rep.id, behavior })}
                    >
                      Open source exchange <ArrowUpRight size={15} aria-hidden />
                    </button>
                  </section>
                )}
              </QueryState>
            )}
            <section className="b2-overview-section">
              <h3 className="b2-overview-label">Try next</h3>
              <p className="b2-overview-lead">{coaching?.action ?? behaviorPractice[behavior]}</p>
              {coaching && <p className="b2-overview-note">{coaching.check}</p>}
              <button
                className="b2-link"
                onClick={() => go("people", "dossier", rep.id, { repId: rep.id })}
              >
                Open {rep.name}’s dossier <ArrowUpRight size={15} aria-hidden />
              </button>
            </section>
          </div>
          <div className="b2-overview-actions">
            {example && (
              <button
                type="button"
                className="b2-button"
                onClick={() =>
                  go("call", `share:${view}`, example.call_id, { repId: rep.id, behavior })
                }
              >
                Share with {rep.name}
              </button>
            )}
            <button
              type="button"
              className="b2-button b2-primary"
              onClick={() => go("development", `create:${behavior}`, rep.id)}
            >
              Set coaching focus
            </button>
          </div>
        </Content>
      </DialogPortal>
    </Dialog>
  );
}
