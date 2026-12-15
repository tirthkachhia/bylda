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
import { X } from "lucide-react";
import { canonicalObservationsQuery } from "@/lib/bylda-v2/canonical";
import type { Landscape } from "@/lib/bylda-v2/landscape";
import { coachingFor } from "@/lib/bylda-v2/coaching";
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
    row?.current.eligible ? `${row.current.observed} of ${row.current.eligible}` : "—";
  const view = example ? `canonical:${example.run_id}:${example.anchor}` : "";
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogPortal>
        <DialogOverlay className="bg-transparent" />
        <Content
          className="b2-modal b2-home-inspector"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (trigger.isConnected) trigger.focus({ preventScroll: true });
          }}
        >
          <header>
            <DialogTitle>
              <BehaviorIcon behavior={behavior} />
              {rep.name} · {label}
            </DialogTitle>
            <DialogClose aria-label="Close behavior inspector">
              <X size={16} aria-hidden="true" />
            </DialogClose>
          </header>
          <DialogDescription className="sr-only">
            Representative and team measurements for the selected behavior.
          </DialogDescription>
          <dl className="b2-home-inspector-counts">
            <div>
              <dt className="b2-meta">Representative</dt>
              <dd>{count(sample)}</dd>
            </div>
            <div>
              <dt className="b2-meta">Team</dt>
              <dd>{count(team)}</dd>
            </div>
          </dl>
          <div>
            <h3>What happened</h3>
            <p>
              {sample?.current.eligible
                ? `${sample.current.observed} done in ${sample.current.eligible} chances across ${sample.current.calls} calls.`
                : sample
                  ? "No chances recorded in this period."
                  : "No measurement is available."}
            </p>
          </div>
          {Boolean(sample?.current.eligible) && (
            <QueryState pending={sources.isPending} error={sources.error} retry={sources.refetch}>
              {example && (
                <div>
                  <h3>Example exchange</h3>
                  <p>{example.opportunity}</p>
                  <button
                    className="b2-link"
                    onClick={() => go("call", view, example.call_id, { repId: rep.id, behavior })}
                  >
                    Open source exchange <span aria-hidden="true">›</span>
                  </button>
                </div>
              )}
            </QueryState>
          )}
          {sample?.limitation && (
            <div>
              <h3>Limitations</h3>
              <p>A few chances may not reflect how this rep usually sells.</p>
            </div>
          )}
          <div>
            <h3>Action and measurement</h3>
            <p>{coaching?.action ?? behaviorPractice[behavior]}</p>
            {coaching && <p>{coaching.check}</p>}
          </div>
          <button
            className="b2-link"
            onClick={() => go("people", "dossier", rep.id, { repId: rep.id })}
          >
            Open {rep.name}’s dossier <span aria-hidden="true">›</span>
          </button>
          <div className="b2-actions">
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
