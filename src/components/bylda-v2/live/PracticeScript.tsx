import { useState } from "react";
import type { Practice } from "../../../../supabase/functions/_shared/coaching/next-call-practice";
import { Action, Go } from "../primitives";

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
  const { question, follow, when, check } = practice;
  const text = [question, when, follow].filter(Boolean).join("\n");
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
      {practice.skill && <div className="b2-meta">Practice · {practice.topic}</div>}
      <div aria-live="polite" className={step === "ask" ? undefined : "b2-rehearsal-pair"}>
        <div>
          <h4>{step === "ask" ? "Ask this aloud" : "Opening question"}</h4>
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
        <p>
          {practice.skill ? (
            "Use this exchange to practice " + practice.topic + " with a new prospect."
          ) : (
            <>The rep asked about {practice.topic}.</>
          )}{" "}
          The response is hypothetical. This exercise does not affect the grade.
        </p>
        <Go area="call" id={call} view={"canonical:" + run + ":" + practice.turn}>
          Review the rep’s question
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
