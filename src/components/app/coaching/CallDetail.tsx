import { recordingError } from "@/lib/coaching/recording-error";
import { callName } from "@/lib/bylda-v2/call-display";
import { Link } from "@tanstack/react-router";
import { FigmaCallTimeline } from "./FigmaCallTimeline";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { RefreshCw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  callOutcome,
  formatDuration,
  formatCallTime,
  segmentLines,
  type CoachingCall,
} from "@/lib/coaching/calls";
import {
  secondsFromCitation,
  timeLabel,
  type BehaviorAnalysis,
  type Evidence,
} from "@/lib/coaching/behavior";
import { BehaviorInsights, EvidenceLinks } from "./BehaviorInsights";
import { CallOutcome } from "./CallOutcome";
import { CallRecording } from "./CallRecording";
import { CallScores } from "./CallScores";
import { CallNotes } from "./CallNotes";
import { AssignmentForm } from "./CoachingAssignments";
import type { ParsedTurn } from "../../../../supabase/functions/_shared/coaching/transcript-parse";
import { coachingProcessingState } from "../../../../supabase/functions/_shared/coaching/processing-state";
export type DetailTab = "summary" | "transcript" | "analysis" | "methodology" | "scores" | "notes";
export function CallDetail({
  call,
  tab,
  onTab,
  onReanalyze,
  reviewRefreshing = false,
  onDuration,
  onDelete,
  canAssign = true,
  seekSeconds = null,
  seekRequest = 0,
  sourceTurns = null,
  sourceStructuredTurns = null,
  sourceAnalysis = null,
  sourceRunId = null,
  sourceState = "legacy",
  highlightedTurnId = null,
  focusedOccurrenceKey = null,
  confidenceFloor = "medium",
  presentation = "default",
  behaviorSupplement,
  workspaceSource = "source",
  openShare = false,
}: {
  call: CoachingCall;
  tab: DetailTab;
  onTab: (tab: DetailTab) => void;
  onDuration?: (seconds: number) => void;
  onReanalyze?: (id: string) => Promise<void>;
  reviewRefreshing?: boolean;
  onDelete?: (id: string) => Promise<void>;
  canAssign?: boolean;
  seekSeconds?: number | null;
  seekRequest?: number;
  sourceTurns?: Evidence[] | null;
  sourceStructuredTurns?: ParsedTurn[] | null;
  sourceAnalysis?: BehaviorAnalysis | null;
  sourceRunId?: string | null;
  sourceState?: "loading" | "unavailable" | "ready" | "legacy";
  highlightedTurnId?: number | null;
  focusedOccurrenceKey?: string | null;
  confidenceFloor?: "medium" | "high";
  presentation?: "default" | "workspace";
  behaviorSupplement?: ReactNode;
  workspaceSource?: "source" | "canonical";
  openShare?: boolean;
}) {
  const workspace = presentation === "workspace";
  const screened = call.coaching_stage === "screened";
  const root = useRef<HTMLDivElement>(null);
  const dialogTrigger = useRef<HTMLButtonElement>(null);
  const restoreFocus = (event: Event) => {
    event.preventDefault();
    (dialogTrigger.current?.isConnected ? dialogTrigger.current : root.current)?.focus({
      preventScroll: true,
    });
  };
  const [assigning, setAssigning] = useState(false);
  const [shareLink, setShareLink] = useState("");
  useEffect(() => {
    if (!openShare || !sourceRunId || highlightedTurnId === null) return;
    const url = new URL("/app/v2", window.location.origin);
    url.searchParams.set("area", "call");
    url.searchParams.set("id", call.id);
    url.searchParams.set("view", `${workspaceSource}:${sourceRunId}:${highlightedTurnId}`);
    setShareLink(url.toString());
  }, [openShare, call.id, sourceRunId, highlightedTurnId, workspaceSource]);
  const [reviewRequest, setReviewRequest] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [playbackPosition, setPlaybackPosition] = useState<number | null>(null);
  const [localSeek, setLocalSeek] = useState(seekSeconds),
    [request, setRequest] = useState(seekRequest),
    [highlight, setHighlight] = useState<number | null>(highlightedTurnId),
    [moment, setMoment] = useState<string | null>(focusedOccurrenceKey),
    [transcriptSearch, setTranscriptSearch] = useState(""),
    [busy, setBusy] = useState(false),
    [deleting, setDeleting] = useState(false);
  useEffect(() => {
    setTranscriptSearch("");
    setLocalSeek(seekSeconds);
    setRequest(seekRequest);
    setHighlight(highlightedTurnId);
    setMoment(focusedOccurrenceKey);
  }, [seekSeconds, seekRequest, highlightedTurnId, focusedOccurrenceKey, sourceRunId]);
  const { processing, unconfirmed, canRetry } = coachingProcessingState(
    call.coaching_stage,
    call.coaching_updated_at,
  );
  const analysis = sourceAnalysis;
  const vertical = call.insight?.vertical_insights ?? {};
  const legacyLines = useMemo(() => segmentLines(call), [call]);
  const lines = sourceTurns
    ? sourceTurns.map((e) => ({
        key: `${sourceRunId}:${e.turn_id}`,
        turnId: e.turn_id,
        time: timeLabel(e.start_s),
        seconds: e.start_s,
        speaker: e.speaker,
        text: e.text,
      }))
    : sourceState === "legacy"
      ? legacyLines.map((line) => ({
          ...line,
          turnId: null,
          seconds: secondsFromCitation(line.time),
        }))
      : [];
  const playingLine =
    playbackPosition === null
      ? undefined
      : lines.reduce<(typeof lines)[number] | undefined>(
          (active, line) =>
            line.seconds !== null &&
            line.seconds <= playbackPosition &&
            (!active || line.seconds >= (active.seconds ?? 0))
              ? line
              : active,
          undefined,
        );
  const visible = lines.filter((line) =>
    `${line.speaker === "rep" ? "Rep" : line.speaker === "customer" ? "Buyer" : line.speaker} ${line.text}`
      .toLowerCase()
      .includes(transcriptSearch.toLowerCase()),
  );
  useEffect(() => {
    if (tab !== "summary" && tab !== "transcript") return;
    const id = requestAnimationFrame(() => {
      const scope = root.current;
      if (!scope) return;
      const exact =
        highlight !== null
          ? scope.querySelector<HTMLElement>(`[data-source-turn="${highlight}"]`)
          : null;
      const timed =
        localSeek === null
          ? null
          : [...scope.querySelectorAll<HTMLElement>("[data-call-time]")]
              .filter((e) => Number(e.dataset.callTime) <= localSeek)
              .at(-1);
      (exact ?? timed)?.scrollIntoView?.({
        block: "nearest",
        behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
          ? "instant"
          : "smooth",
      });
    });
    return () => cancelAnimationFrame(id);
  }, [tab, highlight, localSeek, request, sourceRunId]);
  const seek = (seconds: number) => {
    setLocalSeek(seconds);
    setRequest((v) => v + 1);
  };
  const selectEvidence = (e: Evidence, destination?: DetailTab) => {
    setHighlight(e.turn_id);
    setTranscriptSearch("");
    setLocalSeek(e.start_s);
    setRequest((v) => v + 1);
    if (destination && destination !== tab) onTab(destination);
    else if (!destination && tab !== "summary") onTab("transcript");
  };
  async function reanalyze() {
    if (!onReanalyze || busy || reviewRefreshing || !canRetry) return;
    setBusy(true);
    try {
      await onReanalyze(call.id);
      toast.success("Call queued for re-analysis");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Re-analysis failed");
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    if (!onDelete || deleting) return;
    setDeleting(true);
    try {
      await onDelete(call.id);
      setDeleteOpen(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Delete failed");
    } finally {
      setDeleting(false);
    }
  }
  const transcript = (
    <section
      className="min-w-0 overflow-hidden rounded-xl border border-by-border-engraved"
      aria-label="Call transcript"
    >
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-by-border-engraved px-4 py-3">
        <h2 className="text-xs font-medium uppercase">Transcript</h2>
        <input
          aria-label="Search transcript"
          placeholder="Search transcript…"
          value={transcriptSearch}
          onChange={(event) => setTranscriptSearch(event.target.value)}
          className="max-w-full rounded-md border border-by-border-control px-2 py-1.5 text-xs"
        />
      </header>
      {sourceState === "ready" && (
        <p className="border-b border-by-border-engraved px-4 py-2 text-[10px] text-by-text-tertiary">
          Speaker names and times are estimates.
        </p>
      )}
      <div className="max-h-[760px] overflow-y-auto">
        {visible.map((line) => (
          <div
            key={line.key}
            aria-current={
              playingLine?.key === line.key || (highlight !== null && highlight === line.turnId)
                ? true
                : undefined
            }
            data-source-turn={line.turnId ?? undefined}
            data-call-time={line.seconds ?? undefined}
            className="page30-transcript-line grid grid-cols-[75px_minmax(0,1fr)] gap-3 border-b border-by-border-engraved p-4 text-[13px]"
          >
            <div>
              <button
                type="button"
                disabled={line.seconds === null && line.turnId === null}
                onClick={() => {
                  if (line.seconds !== null) seek(line.seconds);
                  setHighlight(line.turnId);
                }}
                className="font-mono text-[11px] underline-offset-4 hover:underline disabled:text-by-text-tertiary"
              >
                {line.time}
              </button>
              <p className="mt-1 break-words text-[10px] font-medium uppercase text-by-text-secondary">
                {line.speaker === "rep"
                  ? "Rep"
                  : line.speaker === "customer"
                    ? "Buyer"
                    : line.speaker}
              </p>
            </div>
            <p className="whitespace-pre-wrap break-words leading-6">{line.text}</p>
          </div>
        ))}
        {!visible.length && (
          <p className="p-6 text-sm leading-6 text-by-text-secondary">
            {sourceState === "loading"
              ? "Loading the retained transcript…"
              : sourceState === "unavailable"
                ? "The cited source snapshot is unavailable. Another transcript has not been substituted."
                : transcriptSearch
                  ? "No transcript lines match your search."
                  : unconfirmed || call.coaching_stage?.includes("failed")
                    ? "No usable transcript. See the processing status above."
                    : "No transcript available yet."}
          </p>
        )}
      </div>
    </section>
  );
  const execution = analysis?.execution;
  const playbook = execution?.playbook ?? vertical.playbook;
  const legacyItems = Array.isArray(vertical.playbook_adherence) ? vertical.playbook_adherence : [];
  const items = (execution?.items ?? legacyItems).filter(
    (item: { status: string; source_evidence?: unknown[] }) =>
      item.status !== "missed" || item.source_evidence?.length,
  );
  return (
    <div
      ref={root}
      tabIndex={-1}
      className={
        presentation === "workspace"
          ? "b2-call-review space-y-4"
          : "page30-glass space-y-4 p-4 sm:p-6"
      }
      data-design-screen="call-review"
    >
      <header>
        <div className="b2-review-heading flex flex-wrap items-start justify-between gap-4">
          <div className="b2-review-meta min-w-0">
            <h1 className="break-words text-xl">
              {workspace ? callName(call) : (call.dealName ?? call.contactName)}
            </h1>
            <p className="mt-2 text-xs leading-6 text-by-text-secondary">
              {[
                call.repName ?? "Unassigned rep",

                formatCallTime(call),
                call.duration != null && formatDuration(call.duration),
                call.direction,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
            {workspace && <CallOutcome outcome={callOutcome(call)} />}
            {(!workspace || call.dealStage || typeof call.dealValue === "number") && (
              <p className="text-xs leading-6 text-by-text-secondary">
                {[
                  !workspace && call.company,
                  call.dealStage && "CRM stage: " + call.dealStage,
                  typeof call.dealValue === "number" &&
                    "CRM value: " + call.dealValue.toLocaleString(),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="figma-button"
              onClick={(event) => {
                dialogTrigger.current = event.currentTarget;
                const url = new URL(
                  workspace ? "/app/v2" : "/app/crm/calls",
                  window.location.origin,
                );
                if (workspace) {
                  url.searchParams.set("area", "call");
                  url.searchParams.set("id", call.id);
                  if (sourceRunId && highlight !== null) {
                    url.searchParams.set("view", `${workspaceSource}:${sourceRunId}:${highlight}`);
                  } else if (tab !== "summary") {
                    url.searchParams.set("view", tab);
                  }
                } else {
                  url.searchParams.set("callId", call.id);
                  if (sourceRunId) url.searchParams.set("runId", sourceRunId);
                  if (call.rep_id) url.searchParams.set("repId", call.rep_id);
                  if (localSeek !== null) url.searchParams.set("at", String(localSeek));
                }
                setShareLink(url.toString());
              }}
            >
              Share
            </button>
            <button type="button" className="figma-button" onClick={() => onTab("notes")}>
              Add note
            </button>
            {workspace && !screened && (
              <button className="figma-button" onClick={() => onTab("methodology")}>
                Playbook
              </button>
            )}
            {canAssign && call.rep_id && !workspace && !screened && (
              <button
                type="button"
                className="figma-button"
                onClick={(event) => {
                  dialogTrigger.current = event.currentTarget;
                  setAssigning(true);
                }}
              >
                Assign coaching
              </button>
            )}
            {onReanalyze && call.transcript?.trim() && (
              <button
                type="button"
                disabled={busy || reviewRefreshing || !canRetry}
                onClick={(event) => {
                  dialogTrigger.current = event.currentTarget;
                  setReviewRequest(call.id);
                }}
                className="flex items-center gap-2 rounded-md border border-by-border-control px-3 py-2 text-xs disabled:opacity-40"
              >
                <RefreshCw size={13} className={busy ? "animate-spin" : ""} />
                Re-analyze
              </button>
            )}
            {onDelete && (
              <button
                type="button"
                disabled={deleting}
                aria-label="Delete call"
                onClick={(event) => {
                  dialogTrigger.current = event.currentTarget;
                  setDeleteOpen(true);
                }}
                className="rounded-md border border-by-border-control p-2 text-red-700 disabled:opacity-40"
              >
                <Trash2 size={14} />
              </button>
            )}
          </div>
        </div>
      </header>
      <Dialog
        open={Boolean(shareLink)}
        onOpenChange={(open) => {
          if (!open) setShareLink("");
        }}
      >
        <DialogContent className="page30-dialog" onCloseAutoFocus={restoreFocus}>
          <DialogTitle>Share call</DialogTitle>
          <DialogDescription>
            Only signed-in members with access to this call can open the link.
          </DialogDescription>
          <input
            aria-label="Call share link"
            readOnly
            value={shareLink}
            onFocus={(event) => event.target.select()}
          />
          <button
            type="button"
            className="figma-button page30-primary"
            onClick={() =>
              void navigator.clipboard.writeText(shareLink).then(
                () => toast.success("Link copied"),
                () => toast.error("Select and copy the link above."),
              )
            }
          >
            Copy link
          </button>
        </DialogContent>
      </Dialog>
      <Dialog
        open={reviewRequest === call.id}
        onOpenChange={(open) => {
          if (!open) setReviewRequest(null);
        }}
      >
        <DialogContent className="page30-dialog" onCloseAutoFocus={restoreFocus}>
          <DialogTitle>Re-analyze this call?</DialogTitle>
          <DialogDescription>
            This runs a new analysis on the saved transcript and may change the current findings.
          </DialogDescription>
          <div className="flex flex-wrap justify-end gap-3">
            <button type="button" className="figma-button" onClick={() => setReviewRequest(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="figma-button figma-button-primary"
              disabled={busy || reviewRefreshing || !canRetry || !onReanalyze}
              onClick={() => {
                setReviewRequest(null);
                void reanalyze();
              }}
            >
              Run analysis
            </button>
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={assigning} onOpenChange={setAssigning}>
        <DialogContent
          className="page30-dialog max-h-[85dvh] overflow-auto"
          onCloseAutoFocus={restoreFocus}
          aria-describedby={undefined}
        >
          <DialogTitle className="sr-only">Assign coaching</DialogTitle>
          <AssignmentForm
            presetRepId={call.rep_id ?? undefined}
            callId={call.id}
            runId={sourceRunId}
            onSaved={() => {
              setAssigning(false);
              toast.success("Coaching focus assigned");
            }}
          />
        </DialogContent>
      </Dialog>
      <Dialog
        open={deleteOpen}
        onOpenChange={(open) => {
          if (!deleting) setDeleteOpen(open);
        }}
      >
        <DialogContent className="page30-dialog" onCloseAutoFocus={restoreFocus}>
          <DialogTitle>Delete call?</DialogTitle>
          <DialogDescription>
            This removes the call, recording and retained analysis history.
          </DialogDescription>
          <div className="flex justify-end gap-3">
            <button
              type="button"
              className="figma-button"
              onClick={() => setDeleteOpen(false)}
              disabled={deleting}
            >
              Cancel
            </button>
            <button
              type="button"
              className="figma-button text-red-700"
              onClick={() => void remove()}
              disabled={deleting}
            >
              {deleting ? "Deleting…" : "Delete call"}
            </button>
          </div>
        </DialogContent>
      </Dialog>
      {processing && (
        <p
          role="status"
          className="rounded-lg border border-by-border-engraved bg-white p-3 text-xs"
        >
          {unconfirmed
            ? call.transcript?.trim()
              ? onReanalyze
                ? "The earlier analysis has no recent progress confirmation. Choose Re-analyze to retry the saved transcript."
                : "The earlier analysis has no recent progress confirmation. The saved transcript is available."
              : "Transcription has no recent progress confirmation. No usable transcript is available."
            : "Call analysis is being prepared."}
          {!unconfirmed &&
            (analysis
              ? " Retained evidence stays visible until the new result is ready."
              : " Evidence will appear when processing completes.")}
        </p>
      )}
      {call.coaching_stage?.includes("failed") && (
        <p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs">
          {recordingError(call.coaching_error)?.message ||
            (onReanalyze && call.transcript?.trim()
              ? "Latest processing did not complete. Choose Re-analyze to retry the saved transcript."
              : "Latest processing did not complete. Previous results are preserved.")}
          {!workspace &&
            !call.transcript &&
            recordingError(call.coaching_error)?.canReupload !== false && (
              <Link
                className="figma-button ml-2"
                to="/app/crm/calls"
                search={{ upload: true, repId: call.rep_id ?? undefined }}
              >
                Upload recording again
              </Link>
            )}
        </p>
      )}
      {!workspace && analysis && (
        <section className="page30-glass grid gap-4 p-4 md:grid-cols-[minmax(0,1fr)_230px]">
          <div>
            <h2 className="text-[11px] font-medium uppercase">Bylda summary</h2>
            <p className="mt-2 text-[13px] leading-6">{analysis.final_state.label}</p>
            <p className="mt-1 text-[11px] text-by-text-secondary">
              {analysis.final_state.verification.replaceAll("_", " ")}
            </p>
          </div>
          <dl className="space-y-2 text-xs">
            <div className="flex justify-between gap-3">
              <dt>Call objective</dt>
              <dd>{analysis.context.objective}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt>Transcript coverage</dt>
              <dd>
                {analysis.coverage.analyzed_turns}/{analysis.coverage.total_turns} turns
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt>Playbook version</dt>
              <dd>{execution?.playbook ? `v${execution.playbook.version}` : "None recorded"}</dd>
            </div>
          </dl>
        </section>
      )}
      {sourceState === "unavailable" && (
        <p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs">
          The requested analysis source is unavailable. The current call’s transcript has not
          replaced it.
        </p>
      )}
      <nav
        hidden={screened && workspace}
        aria-label="Call review sections"
        className="page30-call-tabs flex gap-2 overflow-x-auto"
      >
        {(
          [
            ["summary", workspace ? "Review" : "Overview"],
            ["transcript", "Transcript"],
            ["analysis", workspace ? "Behaviors" : "Analysis"],
            ["methodology", "Methodology"],
            ["scores", "Learning moments"],
            ["notes", "Notes"],
          ] as const
        )
          .filter(([key]) =>
            screened
              ? !workspace && (key === "notes" || key === "summary")
              : !workspace || key === "summary" || key === "transcript",
          )
          .map(([key, label]) => (
            <button
              type="button"
              key={key}
              aria-pressed={tab === key}
              onClick={() => onTab(key)}
              className="shrink-0 rounded-full px-3 py-2 text-[13px]"
            >
              {label}
            </button>
          ))}
      </nav>
      <CallRecording
        key={call.id}
        path={call.audio_path}
        recordingUrl={call.recording_url}
        seekSeconds={localSeek}
        seekRequest={request}
        onDuration={onDuration}
        onPositionChange={setPlaybackPosition}
      />
      {!workspace && !screened && (
        <FigmaCallTimeline
          analysis={analysis ?? null}
          duration={call.duration}
          turns={sourceTurns ?? []}
          structuredTurns={sourceStructuredTurns}
          position={playbackPosition ?? localSeek}
          activeMoment={moment}
          onSelect={(e, key) => {
            if (key) setMoment(key);
            selectEvidence(e, workspace && tab === "analysis" ? "analysis" : "summary");
          }}
        />
      )}
      {screened && (workspace || tab !== "notes") ? (
        <p role="status" className="b2-meta">
          Automated screening only. No buyer conversation to score.
        </p>
      ) : tab === "notes" ? (
        <CallNotes key={call.id} callId={call.id} />
      ) : tab === "scores" ? (
        <>
          <p className="text-xs leading-5 text-by-text-secondary">
            Exchange-scoring moments are observations for review, not verified outcomes or
            compliance decisions.
          </p>
          <CallScores
            callId={call.id}
            onSeek={(seconds) => {
              setHighlight(null);
              setTranscriptSearch("");
              seek(seconds);
              onTab("transcript");
            }}
          />
        </>
      ) : tab === "methodology" ? (
        <section className="call-playbook" aria-label="Playbook review">
          <h2>{playbook ? playbook.name + " · v" + playbook.version : "Playbook review"}</h2>
          <ul>
            {items.map((item, index) => (
              <li key={item.guideline_id ?? item.code ?? index}>
                <div className="playbook-step">
                  <h3>
                    {item.code && <span>{item.code} </span>}
                    {item.guideline}
                  </h3>
                  <span className="playbook-status" data-status={item.status}>
                    {item.status === "not_observable"
                      ? "Unknown"
                      : (item.status?.replaceAll("_", " ") ?? "Unknown")}
                  </span>
                </div>
                {item.note && <p>{item.note}</p>}
                {item.source_evidence?.length ? (
                  <EvidenceLinks
                    evidence={item.source_evidence}
                    onSeek={seek}
                    onSelect={selectEvidence}
                  />
                ) : item.evidence_quote ? (
                  <blockquote>“{item.evidence_quote}”</blockquote>
                ) : null}
              </li>
            ))}
          </ul>
          {!items.length && (
            <p className="py-8 text-sm text-by-text-secondary">
              No playbook steps were assessed for this call.
            </p>
          )}
        </section>
      ) : tab === "transcript" ? (
        transcript
      ) : workspace && behaviorSupplement ? (
        behaviorSupplement
      ) : (
        <div className={`grid gap-4 ${!workspace && tab === "summary" ? "xl:grid-cols-2" : ""}`}>
          {!workspace && tab === "summary" && transcript}
          <section
            className={
              workspace ? "min-w-0" : "min-w-0 rounded-xl border border-by-border-engraved p-4"
            }
          >
            {analysis && sourceRunId ? (
              <BehaviorInsights
                key={sourceRunId}
                analysis={analysis}
                confidenceFloor={confidenceFloor}
                runId={sourceRunId}
                onSeek={seek}
                onSelectEvidence={selectEvidence}
                mode={tab === "analysis" ? "analysis" : "overview"}
                workspace={workspace}
                onOpenTranscript={(e) => selectEvidence(e, "transcript")}
                onOpenBehaviors={() => onTab("analysis")}
                focusedOccurrenceKey={moment}
                onChooseMoment={(key, e) => {
                  setMoment(key);
                  if (e) selectEvidence(e, tab === "analysis" ? "analysis" : "summary");
                }}
              />
            ) : sourceState === "loading" ? (
              <p role="status" className="text-sm text-by-text-secondary">
                Loading retained analysis…
              </p>
            ) : sourceState === "unavailable" ? (
              <p className="text-sm text-by-text-secondary">
                The retained analysis could not be opened. Return to Calls or retry the source link.
              </p>
            ) : (
              <LegacySummary
                call={call}
                workspace={workspace}
                onOpenTranscript={() => onTab("transcript")}
              />
            )}
          </section>
          {tab === "analysis" && behaviorSupplement}
        </div>
      )}
      <p className="text-[10px] leading-5 text-by-text-tertiary">
        AI review · recordings may be incomplete. Speakers and times are estimates.
        {vertical.analysis_coverage?.partial
          ? ` Legacy extraction is partial: ${vertical.analysis_coverage.analyzed_characters} of ${vertical.analysis_coverage.total_characters} characters.`
          : ""}
      </p>
    </div>
  );
}
function LegacySummary({
  call,
  workspace,
  onOpenTranscript,
}: {
  call: CoachingCall;
  workspace: boolean;
  onOpenTranscript: () => void;
}) {
  const vertical = call.insight?.vertical_insights ?? {};
  if (workspace) {
    const coaching = vertical.coaching;
    const sourced = [...(coaching?.strengths ?? []), ...(coaching?.improvements ?? [])]
      .filter(
        (point: { point: string; evidence_quote?: string }) => point.point && point.evidence_quote,
      )
      .slice(0, 4);
    return (
      <div className="b2-evidence-review">
        <section className="b2-evidence-findings">
          <h2>What happened</h2>
          {sourced.length ? (
            <ul className="b2-call-observations">
              {sourced.map((point: { point: string; evidence_quote?: string }, i: number) => (
                <li key={i}>
                  <strong>{point.point}</strong>
                  <blockquote>“{point.evidence_quote}”</blockquote>
                </li>
              ))}
            </ul>
          ) : (
            <p className="b2-meta">
              {call.transcript
                ? "No source-linked observations are available yet."
                : "Waiting for a transcript."}
            </p>
          )}
          <button type="button" className="b2-link" onClick={onOpenTranscript}>
            Open transcript
          </button>
          {call.insight?.summary && (
            <details className="b2-observation-details">
              <summary>Earlier call summary</summary>
              <p>{call.insight.summary}</p>
            </details>
          )}
        </section>
        <aside className="b2-inspector b2-call-coaching">
          <h2>Coaching focus</h2>
          {sourced.length > 0 && coaching?.next_call_focus ? (
            <div className="b2-call-next-action">
              <h3>Earlier coaching suggestion</h3>
              <p>{coaching.next_call_focus}</p>
            </div>
          ) : (
            <p className="b2-meta">No supported coaching action yet.</p>
          )}
          {call.insight && (
            <p className="b2-meta">
              Re-analyze to review the exact timestamp and behavior evidence.
            </p>
          )}
        </aside>
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <h2 className="text-base">Call summary</h2>
      <p className="text-[13px] leading-6 text-by-text-secondary">
        {call.insight?.summary ??
          (call.transcript ? "Analysis pending." : "Waiting for a transcript.")}
      </p>
      {vertical.coaching?.next_call_focus && (
        <p className="rounded-lg border border-by-border-engraved p-3 text-sm">
          Next call: {vertical.coaching.next_call_focus}
        </p>
      )}
      {[...(vertical.coaching?.strengths ?? []), ...(vertical.coaching?.improvements ?? [])].map(
        (point: { point: string; evidence_quote?: string }, i: number) => (
          <article
            key={i}
            className="rounded-lg border border-by-border-engraved p-3 text-xs leading-6"
          >
            <p>{point.point}</p>
            {point.evidence_quote && (
              <blockquote className="mt-2 text-by-text-secondary">
                “{point.evidence_quote}”
              </blockquote>
            )}
          </article>
        ),
      )}
      <p className="text-xs text-by-text-tertiary">
        This is a legacy analysis. Re-analyze to create source-linked behavioral history.
      </p>
    </div>
  );
}
