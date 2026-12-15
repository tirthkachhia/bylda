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
import { behaviorLabels, behaviorPractice, type BehaviorKey } from "@/lib/bylda-v2/types";
import { useWorkspace } from "../context";
import { Go } from "../primitives";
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
                  <Go area="call" view={view} id={example.call_id}>
                    Open source exchange
                  </Go>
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
            <p>{behaviorPractice[behavior]}</p>
          </div>
          <Go area="people" view="dossier" id={rep.id}>
            Open {rep.name}’s dossier
          </Go>
          <div className="b2-actions">
            {example && (
              <button
                type="button"
                className="b2-button"
                onClick={() => go("call", `share:${view}`, example.call_id)}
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
