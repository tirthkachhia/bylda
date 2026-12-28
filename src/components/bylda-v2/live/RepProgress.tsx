import type { LiveObjective } from "@/lib/bylda-v2/development-service";
import {
  matchesFocus,
  practiceFor,
  type FocusEvidence,
  type Moment,
} from "@/lib/bylda-v2/focus-review";

const actions = {
  discovery: "asked about needs",
  clarification: "clarified before answering",
  listening: "checked understanding",
  "next-step": "confirmed a next step",
};

/** The authorized rep projection contains at most the latest 30 events, oldest
 * first, plus the most recent reviewed example of each observed state. */
export function RepProgress({
  objective: o,
  data,
  open,
}: {
  objective: LiveObjective;
  data: FocusEvidence;
  open: (m: Moment) => void;
}) {
  const w = data.windows.followUp,
    sample = data.followUp;
  if (
    o.scope !== "personal_projection" ||
    o.participantIds.length !== 1 ||
    !matchesFocus(o, data) ||
    o.behavior === "premature" ||
    o.status === "disputed" ||
    data.windows.baseline.state !== "current" ||
    data.windows.baseline.pending ||
    w?.state !== "current" ||
    w.pending ||
    !sample ||
    w.protocols?.length !== 1 ||
    !sample.rateAvailable ||
    sample.eligible < 5 ||
    sample.calls < 3 ||
    !Number.isSafeInteger(sample.calls) ||
    sample.calls > sample.eligible ||
    !Number.isSafeInteger(sample.observed) ||
    sample.observed < 0 ||
    sample.observed > sample.eligible ||
    new Set(sample.eventIds).size !== sample.eligible ||
    w.timeline.length !== Math.min(30, sample.eligible) ||
    w.timeline.some((v) => typeof v !== "boolean")
  )
    return null;
  const known = w.timeline.filter(Boolean).length;
  if (known > sample.observed || w.timeline.length - known > sample.eligible - sample.observed)
    return null;
  if (
    w.examples.some(
      (m) =>
        m.repId !== o.participantIds[0] ||
        !sample.eventIds.includes(m.id) ||
        !Number.isSafeInteger(m.anchor) ||
        m.anchor < 0 ||
        !m.callId ||
        !m.runId ||
        practiceFor(m, o.behavior)?.refused !== false,
    )
  )
    return null;
  const recent = w.timeline.slice(-5).filter(Boolean).length;
  const example = w.examples.find((m) => m.observed === (recent === 5));
  if (!example) return null;
  return (
    <div className="b2-actions" aria-label="Recent practice" role="group">
      <strong>
        You {actions[o.behavior]} in {recent} of your last 5 opportunities.
      </strong>
      <button type="button" onClick={() => open(example)}>
        {recent === 5 ? "Review latest example" : "Review latest miss"}
      </button>
    </div>
  );
}
