import { PracticeReferences } from "./PracticeReferences";
import { methods } from "../../../../supabase/functions/_shared/coaching/sales-methods";
import { useState } from "react";
import type { Practice } from "../../../../supabase/functions/_shared/coaching/next-call-practice";
import { Action, Go } from "../primitives";

export function HandoffEvidence({
  finding,
  call,
  run,
}: {
  finding: NonNullable<Practice["finding"]>;
  call: string;
  run: string;
}) {
  const turns = [...new Set(finding.actionEvidence ?? [])]
    .filter((id) => Number.isSafeInteger(id) && id >= 0 && finding.evidence.includes(id))
    .sort((a, b) => a - b);
  if (!turns.length) return null;
  return (
    <details className="b2-handoff-evidence">
      <summary>Review handoff evidence ({turns.length})</summary>
      <div>
        {turns.map((id) => (
          <Go key={id} area="call" id={call} view={"canonical:" + run + ":" + id}>
            Turn {id + 1}
          </Go>
        ))}
      </div>
    </details>
  );
}

export function CallOutcome({
  finding,
  call,
  run,
}: {
  finding: NonNullable<Practice["finding"]>;
  call: string;
  run: string;
}) {
  return (
    <section className="b2-practice-outcome" aria-label="Call outcome">
      <h4>How the call ended</h4>
      <p>{finding.next}</p>
      <HandoffEvidence finding={finding} call={call} run={run} />
    </section>
  );
}

export function PracticeScript({
  practice,
  call,
  run,
}: {
  practice: Practice;
  call: string;
  run: string;
}) {
  const [step, setStep] = useState<"read" | "ask" | "respond" | "check">("read");
  const [message, setMessage] = useState("");
  const [second, setSecond] = useState(false);
  const { question, check } = practice;
  const method = methods.find((m) => m.id === practice.method?.id);
  const { follow, when } = second && practice.alternate ? practice.alternate : practice;
  const buyer = practice.source === "buyer" && practice.scenario;
  const text = [buyer ? "Practice buyer · " + buyer : "", question, when, follow]
    .filter(Boolean)
    .join("\n");
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setMessage("Script copied");
    } catch {
      setMessage("Select the script to copy it.");
    }
  }
  return (
    <div className="b2-rehearsal">
      {practice.finding && (
        <p className="b2-rehearsal-check">
          <strong>{practice.finding.coaching}</strong>
        </p>
      )}
      {practice.finding && <CallOutcome finding={practice.finding} call={call} run={run} />}
      {method && (
        <details className="b2-handoff-evidence">
          <summary>Practice focus · {method.title}</summary>
          <p>{method.move}</p>
          {practice.method && <PracticeReferences method={practice.method} />}
        </details>
      )}
      {buyer && (
        <p className="b2-rehearsal-check">
          <strong>Simulated buyer</strong> {buyer}
        </p>
      )}
      {practice.skill && <div className="b2-meta">Practice · {practice.topic}</div>}
      <div aria-live="polite" className={step === "ask" ? undefined : "b2-rehearsal-pair"}>
        <div>
          <h4>{step === "ask" ? "Ask this aloud" : buyer ? "Your reply" : "Opening question"}</h4>
          <blockquote>{question}</blockquote>
        </div>
        {step !== "ask" && (
          <div className="b2-rehearsal-follow">
            <h4>{when || "After their answer"}</h4>
            <p>{follow}</p>
          </div>
        )}
        {(step === "read" || step === "check") && (
          <p className="b2-rehearsal-check">
            <strong>Self-check</strong> {check}
          </p>
        )}
      </div>
      {practice.alternate && step !== "ask" && (
        <div className="b2-rehearsal-actions">
          <Action
            onClick={() => {
              setMessage("");
              setSecond((v) => !v);
              if (step === "check") setStep("respond");
            }}
          >
            {second ? "Show first answer" : "Try another buyer answer"}
          </Action>
        </div>
      )}
      <div className="b2-rehearsal-actions">
        <Action
          primary
          onClick={() => {
            setMessage("");
            setStep(step === "ask" ? "respond" : step === "respond" ? "check" : "ask");
          }}
        >
          {step === "read"
            ? "Rehearse"
            : step === "ask"
              ? "Show follow-up"
              : step === "respond"
                ? "Check my approach"
                : "Rehearse again"}
        </Action>
        {step === "read" ? (
          <Action onClick={() => void copy()}>Copy script</Action>
        ) : (
          <Action onClick={() => setStep("read")}>Done</Action>
        )}
      </div>
      {message && <span role="status">{message}</span>}
      {message.startsWith("Select") && (
        <textarea
          readOnly
          rows={4}
          aria-label="Practice script"
          value={text}
          onFocus={(e) => e.target.select()}
        />
      )}
      <details>
        <summary>Why this script?</summary>
        {practice.finding && <p>{practice.finding.need}</p>}
        <p>
          {buyer ? (
            <>Practice responding to {practice.topic}.</>
          ) : practice.skill ? (
            "Use this exchange to practice " + practice.topic + " with a new prospect."
          ) : (
            <>The rep asked about {practice.topic}.</>
          )}{" "}
          The response is hypothetical. This exercise does not affect the grade.
        </p>
        <Go area="call" id={call} view={"canonical:" + run + ":" + practice.turn}>
          {buyer ? "Review the buyer’s words" : "Review the rep’s question"}
        </Go>
        {practice.focus && practice.contextTurn !== undefined && (
          <div>
            <Go area="call" id={call} view={"canonical:" + run + ":" + practice.contextTurn}>
              Buyer context · {practice.focus}
            </Go>
          </div>
        )}
        <small className="b2-meta">AI practice · {practice.model}</small>
      </details>
    </div>
  );
}
