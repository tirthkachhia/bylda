import { libraryEntries } from "../../../../supabase/functions/_shared/coaching/sales-library-data";
import { entries } from "./catalog-search";
import { CoachingCatalog, ReferenceLink } from "./CoachingCatalog";
import { matchLibrary } from "../../../../supabase/functions/_shared/coaching/library-guidance";
import { useId, useState, useRef } from "react";
import {
  bestNote,
  methods,
  selectMethod,
  stageNames,
  type CoachingStage,
} from "../../../../supabase/functions/_shared/coaching/sales-methods";
import {
  salesLimits,
  type SalesContext,
} from "../../../../supabase/functions/_shared/coaching/sales-context";

export function MethodLibrary({
  value,
  change,
}: {
  value: SalesContext;
  change: (update: (previous: SalesContext) => SalesContext) => void;
}) {
  const uid = useId();
  const selector = useRef<HTMLSelectElement>(null);
  const [stage, setStage] = useState<CoachingStage>("discovery");
  const [cue, setCue] = useState("");
  const [choice, setChoice] = useState("");
  const choices = methods.filter((m) => m.stage === stage);
  const selected = choices.find((m) => m.id === choice) ?? choices[0];
  const match = cue.trim() ? selectMethod(cue) : null;
  const note =
    match && value.enabled ? bestNote(value.playbook, match.stage, cue, true, match) : null;
  const guide = match && matchLibrary(match, cue);
  const line = stageNames[stage] + ": " + selected.move;
  const added = value.playbook.split(/\r?\n/).some((t) => t.trim() === line);
  const append = (text: string) => [text.trimEnd(), line].filter(Boolean).join("\n");
  const tooLong = append(value.playbook).length > salesLimits.playbook;
  return (
    <details className="sales-methods">
      <summary>
        Coaching library · {methods.length} exercises and {libraryEntries.length} lessons
      </summary>
      <p>
        Choose an exercise to add its guidance to your draft. Edit it for your team before saving.
      </p>
      <div className="sales-pair">
        <label>
          Conversation stage
          <select
            ref={selector}
            value={stage}
            onChange={(e) => {
              setStage(e.target.value as CoachingStage);
              setChoice("");
            }}
          >
            {Object.entries(stageNames).map(([id, title]) => (
              <option key={id} value={id}>
                {title}
              </option>
            ))}
          </select>
        </label>
        <label>
          Exercise
          <select value={selected.id} onChange={(e) => setChoice(e.target.value)}>
            {choices.map((m) => (
              <option key={m.id} value={m.id}>
                {m.title}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p>{selected.move}</p>
      <blockquote>“{selected.example}”</blockquote>
      <button
        type="button"
        disabled={added || tooLong}
        onClick={() =>
          change((previous) => {
            if (
              previous.playbook.split(/\r?\n/).some((t) => t.trim() === line) ||
              append(previous.playbook).length > salesLimits.playbook
            )
              return previous;
            return { ...previous, playbook: append(previous.playbook) };
          })
        }
      >
        {added ? "Added to draft" : "Add to playbook"}
      </button>
      {tooLong && !added && <p role="status">Shorten the draft before adding another exercise.</p>}
      <label htmlFor={uid}>Test a buyer phrase</label>
      <input
        id={uid}
        value={cue}
        autoComplete="off"
        maxLength={260}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.preventDefault();
        }}
        onChange={(e) => setCue(e.target.value)}
        placeholder="That’s above our budget."
      />
      <p>
        Use a made-up example. This local preview checks your draft only. Rep assignments and call
        history can affect the final exercise.
      </p>
      <div aria-live="polite">
        {cue.trim() &&
          (match ? (
            <>
              <b>
                {stageNames[match.stage]} · {match.title}
              </b>
              <p>
                {note ? "Your draft" : "Bylda guidance"} · {note ?? match.move}
              </p>
              {guide && (
                <p className="sales-references">
                  Related reading ·{" "}
                  {entries
                    .filter((e) => guide.receipt.sourceIds.includes(e.id))
                    .map((e) => (
                      <span key={e.id}>
                        {" "}
                        <ReferenceLink entry={e} />{" "}
                      </span>
                    ))}
                </p>
              )}
            </>
          ) : (
            <p>No exercise selected. Keep the buyer’s limits intact.</p>
          ))}
      </div>
      <CoachingCatalog
        choose={(m) => {
          setStage(m.stage);
          setChoice(m.id);
          selector.current?.focus();
        }}
      />
    </details>
  );
}
