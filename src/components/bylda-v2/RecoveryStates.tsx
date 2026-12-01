import { useEffect, useRef, useState } from "react";
import { useWorkspace } from "./context";
import { Action, Empty, Field, Go, Modal, Notice, Section } from "./primitives";
import { SpecimenTable } from "./AdminReview";
import { Home } from "./Home";
import { Calls, CallAnalysis } from "./Calls";
import { Behavioral } from "./Intelligence";
import { ReportReader } from "./Reports";

const recoveryNames: Record<string, string> = {
  empty: "No conversations yet",
  loading: "Loading conversations…",
  processing: "Analysis in progress",
  partial: "Some data is unavailable",
  "no-results": "No conversations match",
  error: "maple-intro.wav could not be analyzed",
  connection: "CRM connection lost",
  source: "Recording no longer available",
  transcript: "Incomplete transcript",
  conflicting: "The evidence points both ways",
  periods: "Change is not shown",
  permission: "Peer measurements are restricted",
  success: "Demonstration action completed",
  "reduced-motion": "Reduced motion is on",
  limited: "4 conversations · limited evidence",
  developing: "31 conversations · patterns emerging",
  "first-use": "Your first findings will appear here.",
  skeleton: "Loading available evidence…",
  stale: "Showing data from Nov 27",
  outcome: "Calls without an outcome",
  disabled: "This action is unavailable",
  confirmation: "Review before executing",
  undo: "Call removed from review list",
  retry: "Evidence did not load",
  disputed: "Disputed · awaiting review",
  health: "Source health",
};
export function RecoveryStates() {
  const { location, go, service } = useWorkspace();
  const [state, setState] = useState(location.view ?? "partial");
  if (service.mode !== "demo")
    return <Empty title="Review specimens are available only in development" />;
  return (
    <>
      {!location.node && (
        <>
          <h1>System and recovery states</h1>
          <Field label="Review state">
            <select value={state} onChange={(e) => setState(e.target.value)}>
              {Object.entries(recoveryNames).map(([key, label]) => (
                <option value={key} key={key}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
        </>
      )}
      <RecoveryPresentation key={state} state={state} />
      {!location.node && <Action onClick={() => go("home")}>Return to home</Action>}
      <p className="b2-meta">
        Illustrative review specimen. Actual loading, job, source, permission and action state must
        come from the authorized service.
      </p>
    </>
  );
}
function RecoveryPresentation({ state }: { state: string }) {
  const { data, setData, callView, role, go, notify } = useWorkspace();
  const [ready, setReady] = useState(false),
    [dialog, setDialog] = useState(true),
    [reply, setReply] = useState(""),
    [decision, setDecision] = useState(""),
    [attempt, setAttempt] = useState(0);
  const initialized = useRef(false);
  useEffect(() => {
    if (initialized.current || state !== "undo") return;
    initialized.current = true;
    if (state === "undo" && !data.reviewQueueExclusions?.includes("summit"))
      setData({
        ...data,
        reviewQueueExclusions: [...(data.reviewQueueExclusions ?? []), "summit"],
      });
  }, [data, setData, state]);
  useEffect(() => {
    if (state !== "skeleton") return;
    const timer = setTimeout(() => setReady(true), 10000);
    return () => clearTimeout(timer);
  }, [state, attempt]);
  const title = recoveryNames[state] ?? recoveryNames.partial;
  if (state === "loading" || state === "skeleton")
    return ready ? (
      <Empty
        title="Conversations are taking longer to load"
        action={
          <Action
            onClick={() => {
              setReady(false);
              setAttempt((n) => n + 1);
            }}
          >
            Retry loading specimen
          </Action>
        }
      >
        Your selection is preserved. No service request was repeated.
      </Empty>
    ) : (
      <div role="status" aria-busy="true" className="b2-skeleton">
        <h1>{title}</h1>
        <span />
        <span />
        <span />
        {state === "skeleton" && (
          <p>
            Layout is held so content does not jump. After 10 seconds this becomes a retry state.
          </p>
        )}
      </div>
    );
  if (state === "stale")
    return (
      <>
        <Notice tone="warning">
          <strong>{title}</strong>
          <p>No new calls received for 3 days. Counts are not current.</p>
          <Go area="admin" view="integration-disconnected">
            Check connection
          </Go>
        </Notice>
        <Home />
      </>
    );
  if (state === "retry")
    return (
      <>
        <Behavioral />
        {!ready ? (
          <Notice tone="error">
            <strong>Evidence did not load</strong>
            <p>The finding and counts above are unchanged. Retrying will not repeat any action.</p>
            <Action primary onClick={() => setReady(true)}>
              Retry
            </Action>
            <Go area="calls">Open calls list instead</Go>
          </Notice>
        ) : (
          <Notice>
            Demonstration retry completed. Existing finding and counts are unchanged; no write was
            repeated.
          </Notice>
        )}
      </>
    );
  if (state === "disabled")
    return (
      <>
        <Calls />
        <Section title="Unavailable actions">
          <Action disabled>Compare</Action>
          <Action disabled>Export</Action>
          <p>
            Select two or more calls to compare. Export requires backend integration and an
            authorized Manager role. A disabled control always says why.
          </p>
          <Notice>
            This is the canonical disabled-action specimen. Production availability must use actual
            selection and server authorization.
          </Notice>
        </Section>
      </>
    );
  if (state === "undo")
    return (
      <>
        <Calls />
        <Notice>
          <strong>{ready ? "Review-list change undone" : "Call removed from review list"}</strong>
          <p>
            The conversation and its analysis remain available. Only the local review list changed.
          </p>
          <Action
            disabled={ready}
            onClick={() => {
              setData({
                ...data,
                reviewQueueExclusions: (data.reviewQueueExclusions ?? []).filter(
                  (id) => id !== "summit",
                ),
              });
              setReady(true);
            }}
          >
            Undo
          </Action>
        </Notice>
      </>
    );
  if (state === "confirmation")
    return (
      <>
        <ReportReader />
        <Modal
          title="Send this report to 8 representatives?"
          description="Each person receives only their own section. You cannot recall an email after it is sent."
          open={dialog}
          onClose={() => setDialog(false)}
        >
          <Notice>
            Delivery is not connected. Reviewing this demonstration will not send any email.
          </Notice>
          <Go area="report" view="share" id="team-2026-11">
            Review recipients
          </Go>
          <Action
            primary
            onClick={() => {
              setDialog(false);
              notify("Delivery draft reviewed. No email was sent.");
            }}
          >
            Review demonstration send
          </Action>
        </Modal>
      </>
    );
  if (state === "disputed")
    return (
      <>
        <CallAnalysis />
        <Modal
          title="Disputed · awaiting review"
          description="Disputed by Jordan Richards · original reading preserved."
          open={dialog}
          onClose={() => setDialog(false)}
        >
          <Section title="Original reading">
            <p>Premature response at 09:18.</p>
          </Section>
          <Section title="Representative’s context">
            <p>Dana had asked for the document before the recording started.</p>
          </Section>
          <Section title="Effect on counts">
            <p>
              The canonical review excludes this event until reviewed. This demonstration does not
              change the existing aggregate snapshots.
            </p>
          </Section>
          <Field label="Manager reply">
            <textarea value={reply} onChange={(e) => setReply(e.target.value)} />
          </Field>
          {decision ? (
            <Notice>
              {decision} recorded locally. No production dispute or aggregate was changed.
            </Notice>
          ) : (
            <div className="b2-actions">
              <Action
                primary
                disabled={role !== "manager" || !reply.trim()}
                onClick={() => setDecision("Uphold dispute")}
              >
                Review demonstration uphold
              </Action>
              <Action
                disabled={role !== "manager" || !reply.trim()}
                onClick={() => setDecision("Keep reading")}
              >
                Review demonstration reading
              </Action>
            </div>
          )}
        </Modal>
      </>
    );
  if (state === "health")
    return (
      <>
        <h1>Source health</h1>
        <p>What Bylda can and cannot see</p>
        <SpecimenTable
          headers={["Source", "State", "What it affects"]}
          rows={[
            ["Dialer", "Disconnected since Nov 29", "New calls missing; recent counts incomplete"],
            ["Recording storage", "3 recordings removed at source", "Excluded from counts"],
            [
              "Transcription",
              "1 transcript has a gap 10:05–12:15",
              "Listening and pace not measured for that segment",
            ],
            ["CRM outcomes", "Reconnect needed since Nov 22", "Outcomes after Nov 22 are missing"],
          ]}
        />
        <Go area="admin" view="integrations">
          Integrations
        </Go>
      </>
    );
  if (state === "conflicting")
    return (
      <>
        <h1>{title}</h1>
        <div className="b2-two-columns">
          <Section title="Concern resolved after pause">
            <SpecimenTable
              headers={["Conversation", "Moment"]}
              rows={[
                ["Cedar · Qualification", "12:40"],
                ["Northstar · Follow-up", "07:02"],
              ]}
            />
          </Section>
          <Section title="Concern persisted after pause">
            <SpecimenTable
              headers={["Conversation", "Moment"]}
              rows={[
                ["Summit · Review", "19:15"],
                ["Lakeside · Quote review", "08:30"],
              ]}
            />
          </Section>
        </div>
        <Notice tone="warning">
          No direction is stated. Compare the contexts before treating this as a technique. Separate
          design examples; source recordings are not linked.
        </Notice>
      </>
    );
  if (state === "periods")
    return (
      <>
        <h1>{title}</h1>
        <p>
          “Next-step confirmation” was redefined on Nov 10, so before and after count different
          things. Both periods are shown without a difference.
        </p>
        <SpecimenTable
          headers={["Definition", "Period", "Observed"]}
          rows={[
            ["Earlier: any mention of a next step", "Oct 1 – Nov 9", "22 of 30"],
            ["Current: action, time and owner confirmed", "Nov 10 – 29", "11 of 17"],
          ]}
        />
        <Go area="intelligence">Back to behavioral intelligence</Go>
      </>
    );
  if (state === "processing")
    return (
      <>
        <h1>Analysis in progress · 3 of 5 stages complete</h1>
        <p className="b2-meta">rowan-qualification.m4a</p>
        <ol className="b2-job-stages">
          {[
            "Upload received",
            "Transcript prepared",
            "Speakers separated",
            "Behaviors being identified",
            "Findings and evidence",
          ].map((s, i) => (
            <li key={s} data-stage={i < 3 ? "complete" : i === 3 ? "current" : "pending"}>
              {s} · {i < 3 ? "complete" : i === 3 ? "in progress" : "waiting"}
            </li>
          ))}
        </ol>
        <Section title="Available now">
          <Action
            onClick={() =>
              notify(
                "The transcript document is not supplied for this separate processing specimen. No unrelated transcript was opened.",
              )
            }
          >
            Read the transcript
          </Action>
          <p>Behaviors and findings appear when that stage completes.</p>
        </Section>
      </>
    );
  if (state === "transcript")
    return (
      <>
        <h1>2 minutes 10 seconds could not be transcribed</h1>
        <p className="b2-meta">Orchard · Follow-up</p>
        <Notice tone="warning">No transcript · 10:05–12:15</Notice>
        <p>
          Behaviors inside the gap are unknown, not absent. This call is excluded from talk-time and
          clarification measures.
        </p>
        <Go area="call" id="orchard">
          Open the analyzed parts
        </Go>
      </>
    );
  if (state === "source")
    return (
      <>
        <h1>{title}</h1>
        <p>
          Deleted under the retention setting on Nov 28. The finding stays with its date and
          transcript reference; playback is disabled.
        </p>
        <Section title="Finding">
          <p>Concern resurfaced after next step · observed Nov 26</p>
        </Section>
        <Section title="Provenance">
          <p>Summit · Review · 26:40 · transcript excerpt retained</p>
        </Section>
        <Action disabled>Playback unavailable</Action>
        <Go area="calls">Back to calls</Go>
      </>
    );
  if (state === "outcome")
    return (
      <>
        <h1>Calls without an outcome</h1>
        <p>11 of 26 price objections</p>
        <Notice>
          These calls are analyzed but left out of outcome relationships. Add an outcome to include
          them. Behavior counts are unaffected.
        </Notice>
        <SpecimenTable
          headers={["Call", "Representative", "Date", "Outcome"]}
          rows={[
            ["Birch · Renewal", "Sarah Lin", "Nov 24"],
            ["Delta · Quote", "Priya Kapoor", "Nov 22"],
            ["Orchard · Follow-up", "Casey Wood", "Nov 23"],
          ].map((row) => [
            ...row,
            <Action
              onClick={() =>
                notify(
                  "Outcome editing requires an authorized backend adapter. No result was inferred or saved.",
                )
              }
            >
              Add outcome
            </Action>,
          ])}
        />
      </>
    );
  if (state === "limited")
    return (
      <>
        <h1>{title}</h1>
        <p>
          Observations are listed. No rates, patterns, comparisons or change are calculated yet.
        </p>
        <SpecimenTable
          headers={["Observed", "Conversation", "Moment"]}
          rows={[
            ["Follow-up question about consequences", "Acme · Discovery", "03:12"],
            ["Response before clarification", "Acme · Discovery", "09:18"],
            ["Next step with owner and time", "Northstar · Follow-up", "16:09"],
          ]}
        />
      </>
    );
  if (state === "developing")
    return (
      <>
        <h1>{title}</h1>
        <p>
          Preliminary: “response before clarification” seen 5 times in 4 conversations. Coverage: 3
          of 8 representatives.
        </p>
        <Notice>
          Rates and comparisons wait for more eligible opportunities. Thresholds are not yet
          validated.
        </Notice>
        <Go area="calls">See supporting conversations</Go>
      </>
    );
  if (state === "reduced-motion")
    return (
      <>
        <h1>{title}</h1>
        <SpecimenTable
          headers={["Interaction", "Standard", "Reduced"]}
          rows={[
            ["Open inspector", "Spring slide with depth", "Instant, 100ms fade"],
            ["Expand a finding", "Shared-element growth from source", "Cross-fade in place"],
            ["Switch library view", "Records reorganize", "Immediate swap"],
            ["Background", "Slight parallax", "Static"],
            ["Processing", "Progress animation", "Stage text updates"],
          ]}
        />
        <p>
          The application respects the system reduced-motion preference. This is a description of
          the design behavior; it does not change your device settings.
        </p>
        <Go area="admin" view="account">
          Account preferences
        </Go>
      </>
    );
  if (state === "permission")
    return (
      <Empty
        title={title}
        action={
          <Go area="people" id="jordan">
            My dossier
          </Go>
        }
      >
        You can see your own measurements and examples shared with you.{" "}
        <Go area="calls" view="shared">
          Shared examples
        </Go>
      </Empty>
    );
  if (state === "connection")
    return (
      <Empty
        title={title}
        action={
          <Go area="admin" view="connect-source" id="crm">
            Reconnect
          </Go>
        }
      >
        Last successful sync Nov 22 at 06:00. Existing analyses are unaffected; outcomes after that
        date are missing.{" "}
        <Go area="admin" view="integrations">
          Integration settings
        </Go>
      </Empty>
    );
  if (state === "no-results")
    return (
      <>
        <div className="b2-toolbar">
          <span>Declined</span>
          <span>Price resistance</span>
          <span>Riley Brooks</span>
        </div>
        <Empty
          title={title}
          action={
            <Action
              onClick={() => {
                callView.current = null;
                go("calls");
              }}
            >
              Clear filters
            </Action>
          }
        >
          Your filters are kept. Remove one or widen the date range.{" "}
          <Go area="calls" view="filters">
            Edit filters
          </Go>
        </Empty>
      </>
    );
  if (state === "error")
    return (
      <Empty
        title={title}
        action={
          <Go area="calls" view="import">
            Upload again
          </Go>
        }
      >
        The audio file appears to be damaged. Nothing was added to your intelligence.{" "}
        <Go area="calls">Back to calls</Go>
      </Empty>
    );
  if (state === "success")
    return (
      <Empty title="Demonstration action completed" action={<Go area="home">Return home</Go>}>
        This is a local presentation state. No backend change was saved.
      </Empty>
    );
  if (state === "empty" || state === "first-use")
    return (
      <Empty
        title={title}
        action={
          <Go area="calls" view="import">
            {state === "empty" ? "Import a conversation" : "Upload recordings"}
          </Go>
        }
      >
        Import one recording or connect a source. Bylda shows what a single conversation supports,
        then builds patterns as more arrive.{" "}
        <Go area="admin" view="connect-source" id="dialer">
          Connect a source
        </Go>
        {state === "first-use" && (
          <>
            <Go area="admin" view="team">
              Invite your team
            </Go>
            <Notice>
              Pattern maturity thresholds require validation; a fixed call count alone does not
              establish a pattern.
            </Notice>
          </>
        )}
      </Empty>
    );
  return (
    <Empty
      title="Some data is unavailable"
      action={
        <Go area="admin" view="integrations">
          Review source health
        </Go>
      }
    >
      Showing 128 of 142 conversations. The CRM connection has not delivered outcomes since Nov 22.
      Missing evidence remains unavailable.
    </Empty>
  );
}
