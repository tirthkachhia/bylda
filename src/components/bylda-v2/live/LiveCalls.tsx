import { CallOutcome } from "@/components/app/coaching/CallOutcome";
import { Interpretation } from "@/components/app/coaching/Interpretation";
import { SalesEvidence } from "./SalesEvidence";
import { RepresentativeFilter } from "./WorkspaceScopeControls";
import { BehaviorIcon } from "../visualizations";
import {
  ChevronLeft,
  ChevronRight,
  Clock3,
  MessageSquareText,
  RefreshCw,
  SlidersHorizontal,
} from "lucide-react";
import { Rate } from "../insights";
import { callName, lengthLabel } from "@/lib/bylda-v2/call-display";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useInfiniteQuery, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useWorkspace } from "../context";
import { Action, Empty, Field, Go, Modal, Notice, Section, Tabs } from "../primitives";
import { QueryState } from "./QueryState";
import { useVisibleRefresh } from "./use-visible-refresh";
import { core, counts, prioritize, clean } from "@/lib/bylda-v2/coaching";
import { behaviorLabels } from "@/lib/bylda-v2/types";
import {
  canonicalProfilesQuery,
  canonicalJobActive,
  canonicalRunQuery,
  canonicalObservationsQuery,
} from "@/lib/bylda-v2/canonical";
import { DuplicateRecordings } from "./DuplicateRecordings";
import { RecordingRecovery } from "./RecordingRecovery";
import { ReviewFindings } from "./ReviewFindings";
import { MeasuredFingerprint } from "./MeasuredFingerprint";
import {
  callOutcome,
  loadCoachingCallsPage,
  reviewOutcomesQuery,
  coachingCallQuery,
  formatCallTime,
} from "@/lib/coaching/calls";
import { time } from "@/lib/bylda-v2/format";
import { repsQuery, rescoreCall } from "@/lib/queries";
import { BulkCallUpload } from "@/components/app/coaching/BulkCallUpload";
import { OutcomeImport } from "@/components/app/coaching/OutcomeImport";
import { AddRepresentative } from "@/components/app/coaching/AddRepresentative";
import { CallDetail, type DetailTab } from "@/components/app/coaching/CallDetail";
import { coachingProcessingState } from "../../../../supabase/functions/_shared/coaching/processing-state";
import { behaviorRunSourceQuery } from "@/lib/coaching/behavior";
import { resolveBehaviorSource, type CallSourceTarget } from "@/lib/coaching/source-navigation";

const cardsPerPage = 9;
const profilesPerRequest = 3;

function ResponsivePreview({
  open,
  close,
  children,
}: {
  open: boolean;
  close: () => void;
  children: ReactNode;
}) {
  const [small, setSmall] = useState(false);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const query = window.matchMedia("(max-width: 1120px)");
    const resize = () => setSmall(query.matches);
    resize();
    query.addEventListener("change", resize);
    return () => query.removeEventListener("change", resize);
  }, []);
  const panel = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (small) return;
    const card = panel.current;
    const surface = card?.closest(".b2-surface");
    if (!card || !surface) return;
    // The filter toolbar can wrap or expand above the sticky preview.
    const fit = () => {
      const top = Math.ceil(card.getBoundingClientRect().top) + "px";
      if (card.style.getPropertyValue("--preview-top") !== top)
        card.style.setProperty("--preview-top", top);
    };
    fit();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(fit);
    observer.observe(surface);
    for (const sibling of surface.children) {
      if (sibling.contains(card)) break;
      observer.observe(sibling);
    }
    surface.addEventListener("scroll", fit, { passive: true });
    return () => {
      observer.disconnect();
      surface.removeEventListener("scroll", fit);
    };
  }, [small]);

  const overview = (
    <aside
      ref={panel}
      className="b2-audit-panel b2-call-preview b2-overview"
      aria-label="Call overview"
    >
      {children}
    </aside>
  );
  return small ? (
    <Modal title="Call overview" open={open} onClose={close}>
      {overview}
    </Modal>
  ) : (
    overview
  );
}

export function LiveCalls() {
  const { service, go, location, sourceFilter, callView } = useWorkspace(),
    c = service.context!;
  // Keep observed lengths in this identity's QueryClient. Never preload private audio just to populate the list.
  const lengths = useQuery<Record<string, number>>({
    queryKey: ["v2-playback-lengths", c.organizationId],
    queryFn: () => ({}),
    enabled: false,
    staleTime: Infinity,
  });
  const [inspecting, setInspecting] = useState(false);
  const importTrigger = useRef<HTMLButtonElement>(null);
  const outcomeTrigger = useRef<HTMLButtonElement>(null);
  const [transferring, setTransferring] = useState(false);
  const [importOutcomes, setImportOutcomes] = useState(c.manager && location.view === "outcomes");
  const [initialUntil] = useState(() => new Date().toISOString());
  const windowEnd = useRef(initialUntil);
  const qc = useQueryClient();
  const behavior = core.find((k) => k === location.behavior);
  const rep = c.manager ? (location.repId ?? "") : (c.representativeId ?? "");
  const remembered =
    callView.current?.rep === rep && callView.current.lens === (behavior ?? "")
      ? callView.current
      : null;
  const days = sourceFilter?.days ?? 60;
  const sameResults = remembered?.days === days && (!location.q || location.q === remembered.q);
  const [fingerprints, setFingerprints] = useState(
    location.view ? location.view === "fingerprints" : (remembered?.fingerprints ?? false),
  );
  const [cardPage, setCardPage] = useState(sameResults ? (remembered.cardPage ?? 0) : 0);
  const [filters, setFilters] = useState(remembered?.filters ?? false);
  const [search, setSearch] = useState(location.q ?? remembered?.q ?? ""),
    [query, setQuery] = useState(search),
    [outcome, setOutcome] = useState(remembered?.outcome ?? ""),
    [order, setOrder] = useState(remembered?.sort ?? "Worth reviewing"),
    [queue, setQueue] = useState(remembered?.queue ?? "All calls"),
    [selected, setSelected] = useState(sameResults ? remembered.selected : ""),
    [checked, setChecked] = useState<string[]>(sameResults ? remembered.checked : []),
    [compare, setCompare] = useState(false),
    [importing, setImporting] = useState(location.view === "import");
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 250);
    return () => clearTimeout(timer);
  }, [search]);
  useEffect(() => {
    callView.current = {
      rep,
      q: search,
      outcome,
      sort: order,
      queue,
      selected,
      checked,
      lens: behavior ?? "",
      density: "Compact",
      filters,
      fingerprints,
      cardPage,
      days,
    };
  }, [
    rep,
    search,
    outcome,
    order,
    queue,
    selected,
    checked,
    behavior,
    callView,
    filters,
    fingerprints,
    cardPage,
    days,
  ]);
  const scope = {
    organizationId: c.organizationId,
    repId: rep || null,
    days,
    userId: c.userId,
    manager: c.manager,
    search: query,
    outcome: outcome || null,
    review: { behavior, result: queue, order },
  };
  const unavailable = !c.manager && !!location.repId && location.repId !== rep;
  function requestScope(until: string) {
    return {
      ...scope,
      since: new Date(Date.parse(until) - scope.days * 86400000).toISOString(),
      review: { ...scope.review, until },
    };
  }
  const q = useInfiniteQuery({
    queryKey: ["v2-calls", c.organizationId, scope],
    enabled: !unavailable,
    staleTime: 0,
    refetchOnWindowFocus: false,
    initialPageParam: null as { offset: number; until: string } | null,
    queryFn: async ({ pageParam, signal }) => {
      const until = pageParam?.until ?? windowEnd.current;
      const page = await loadCoachingCallsPage(requestScope(until), pageParam?.offset ?? 0, signal);
      return { ...page, until };
    },
    getNextPageParam: (p) =>
      p.nextOffset == null ? undefined : { offset: p.nextOffset, until: p.until },
    refetchInterval: (state) =>
      state.state.data?.pages.some((p) =>
        p.calls.some((x) => {
          const progress = coachingProcessingState(x.coaching_stage, x.coaching_updated_at);
          return progress.processing && !progress.unconfirmed;
        }),
      )
        ? 10000
        : false,
  });
  const choices = useQuery({
    ...reviewOutcomesQuery(requestScope(q.data?.pages[0]?.until ?? windowEnd.current)),
    enabled: filters && !unavailable,
  });
  function refreshCalls() {
    windowEnd.current = new Date().toISOString();
    void q.refetch();
    void qc.refetchQueries({
      queryKey: ["canonical-call-profiles", c.organizationId],
      type: "active",
    });
    void qc.refetchQueries({
      queryKey: ["sales-evidence", c.organizationId, c.userId],
      type: "active",
    });
  }
  // Keep an active review or draft and a paged snapshot stable until the user refreshes it.
  useVisibleRefresh(
    !unavailable &&
      !selected &&
      !checked.length &&
      !compare &&
      !inspecting &&
      !importing &&
      !importOutcomes &&
      !transferring &&
      search.trim() === query &&
      (q.data?.pages.length ?? 0) <= 1,
    () => {
      if (!q.isFetching) refreshCalls();
    },
  );
  const reps = useQuery(repsQuery(c.organizationId));
  const rows = (q.data?.pages.flatMap((p) => p.calls) ?? []).map((call) =>
    call.duration || !lengths.data?.[call.id] ? call : { ...call, duration: lengths.data[call.id] },
  );
  const hasDuration = rows.some((x) => x.duration && x.duration > 0);
  const compared = rows.filter((x) => checked.includes(x.id));
  const lastCardPage = Math.max(0, Math.ceil(rows.length / cardsPerPage) - 1);
  const page = Math.min(cardPage, lastCardPage);
  const visibleCards = rows.slice(page * cardsPerPage, (page + 1) * cardsPerPage);
  const displayed = fingerprints ? visibleCards : rows;
  const current = displayed.find((x) => x.id === selected) ?? displayed[0];
  const cardIds = [...new Set([...visibleCards.map((x) => x.id), ...compared.map((x) => x.id)])];
  // A slow profile request must not hide the call list or the other chart groups.
  const cardProfiles = useQueries({
    queries:
      fingerprints && !unavailable
        ? Array.from({ length: Math.ceil(cardIds.length / profilesPerRequest) }, (_, index) =>
            canonicalProfilesQuery(
              c.organizationId,
              cardIds.slice(index * profilesPerRequest, (index + 1) * profilesPerRequest),
            ),
          )
        : [],
  });
  const tableProfiles = useQuery({
    ...canonicalProfilesQuery(c.organizationId, fingerprints ? [] : rows.map((x) => x.id)),
    enabled: !fingerprints && !unavailable && rows.length > 0,
    // A call arriving at the head changes this batch key. Keep measures for IDs
    // still present in the authorized list while the expanded batch loads.
    placeholderData: (previous) =>
      previous?.filter((profile) => rows.some((row) => row.id === profile.callId)),
  });
  const profileQuery = (id: string) =>
    fingerprints
      ? cardProfiles[Math.floor(cardIds.indexOf(id) / profilesPerRequest)]
      : tableProfiles;
  const profile = (id: string) => profileQuery(id)?.data?.find((x) => x.callId === id);
  const profileFailed = fingerprints
    ? cardProfiles.some((query) => query.isError)
    : tableProfiles.isError;
  const profilesLoading = fingerprints
    ? visibleCards.some((call) => profileQuery(call.id)?.isPending)
    : tableProfiles.isPending;
  const sources = useInfiniteQuery(
    canonicalObservationsQuery(c.organizationId, {
      callIds: current ? [current.id] : [],
      revision: current ? profile(current.id)?.runId : null,
      behavior,
    }),
  );
  const active = current && canonicalJobActive(profile(current.id));
  const stalled = (call: (typeof rows)[number]) =>
    profile(call.id)?.reviewState === "processing" &&
    !canonicalJobActive(profile(call.id)) &&
    coachingProcessingState(call.coaching_stage, call.coaching_updated_at).unconfirmed;
  const inProgress = active || (current && profile(current.id)?.reviewState === "processing");
  const moments = prioritize(
    sources.data?.pages.flatMap((p) => p.items).filter((item) => item.call_id === current?.id) ??
      [],
    behavior,
  );
  const outcomes = [...new Set([outcome, ...(choices.data ?? [])].filter(Boolean))];
  // Returning from a review remounts the library with the same result set.
  const resultKey = JSON.stringify([query, outcome, behavior, rep, queue, order, days]);
  const previousResults = useRef(resultKey);
  useEffect(() => {
    if (previousResults.current === resultKey) return;
    previousResults.current = resultKey;
    setChecked([]);
    setSelected("");
    setCardPage(0);
  }, [resultKey]);
  function changePage(next: number) {
    setCardPage(next);
    setSelected(rows[next * cardsPerPage]?.id ?? "");
  }
  function inspect(id: string) {
    setSelected(id);
    setInspecting(true);
  }
  function compareCheckbox(call: (typeof rows)[number]) {
    return (
      <input
        type="checkbox"
        aria-label={"Compare " + callName(call) + " " + call.id.replaceAll("-", "").slice(-6)}
        onClick={(event) => event.stopPropagation()}
        checked={checked.includes(call.id)}
        disabled={!checked.includes(call.id) && checked.length >= 2}
        onChange={(event) =>
          setChecked(
            event.target.checked ? [...checked, call.id] : checked.filter((id) => id !== call.id),
          )
        }
      />
    );
  }
  if (unavailable) return <Empty title="Representative unavailable" />;
  const total = q.data?.pages[0]?.total;
  return (
    <>
      <header className="studio-page-title">
        <h1>Calls</h1>
        <div className="studio-title-actions flex flex-wrap gap-2">
          {c.manager && <DuplicateRecordings />}
          {c.manager && (
            <Action ref={outcomeTrigger} onClick={() => setImportOutcomes(true)}>
              Import outcomes
            </Action>
          )}
          <Action ref={importTrigger} primary onClick={() => setImporting(true)}>
            <img src="/figma/calls-upload.svg" alt="" width={14} height={14} />
            Import calls
          </Action>
        </div>
      </header>
      <SalesEvidence quality rep={rep || null} days={sourceFilter?.days ?? 60} />
      <div className="b2-toolbar ph-tools">
        <Tabs
          label="Call display"
          items={["Table", "Fingerprints"]}
          value={fingerprints ? "Fingerprints" : "Table"}
          onChange={(view) => {
            if (view === "Fingerprints") {
              const position = rows.findIndex((row) => row.id === current?.id);
              setCardPage(Math.max(0, Math.floor(position / cardsPerPage)));
            }
            setFingerprints(view === "Fingerprints");
          }}
        />
        <input
          type="search"
          className="b2-search"
          aria-label="Search calls"
          placeholder="Search calls…"
          maxLength={200}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <button
          className="b2-button"
          aria-expanded={filters}
          aria-controls="ph-filters"
          onClick={() => setFilters(!filters)}
        >
          <SlidersHorizontal size={16} /> Filters
          {(c.manager && rep) ||
          behavior ||
          outcome ||
          order !== "Worth reviewing" ||
          (sourceFilter?.days ?? 60) !== 60
            ? " •"
            : ""}
        </button>
        <button
          className="b2-button"
          aria-label="Refresh calls"
          onClick={refreshCalls}
          disabled={q.isFetching}
        >
          <RefreshCw size={16} />
        </button>
        <span className="b2-spacer" />
        <Action disabled={compared.length !== 2} onClick={() => setCompare(true)}>
          Compare ({compared.length}/2)
        </Action>
      </div>
      <div id="ph-filters" hidden={!filters}>
        <div className="b2-toolbar b2-calls-toolbar">
          <select
            aria-label="Call source period"
            value={sourceFilter?.days ?? 60}
            onChange={(e) => sourceFilter?.setDays(Number(e.target.value))}
          >
            {[30, 60, 90].map((d) => (
              <option key={d} value={d}>
                Last {d} days
              </option>
            ))}
          </select>
          {c.manager && <RepresentativeFilter label="Representative" />}
          <select
            aria-label="Behavior"
            value={behavior ?? ""}
            onChange={(e) =>
              go("calls", undefined, undefined, { behavior: e.target.value || undefined })
            }
          >
            <option value="">All behaviors</option>
            {core.map((k) => (
              <option key={k} value={k}>
                {behaviorLabels[k]}
              </option>
            ))}
          </select>
          <select
            aria-label="Outcome"
            value={outcome}
            disabled={choices.isPending && !outcome}
            onChange={(e) => setOutcome(e.target.value)}
          >
            <option value="">{choices.isPending ? "Loading outcomes…" : "Any outcome"}</option>
            {outcomes.map((o) => (
              <option key={o} value={o}>
                {o.replaceAll("_", " ")}
              </option>
            ))}
          </select>
          {choices.isError && (
            <p role="alert">
              Outcomes could not load. <Action onClick={() => void choices.refetch()}>Retry</Action>
            </p>
          )}
          <select aria-label="Call order" value={order} onChange={(e) => setOrder(e.target.value)}>
            {["Worth reviewing", "Newest", "Oldest"].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </div>
      </div>
      <div className="b2-toolbar ph-queues">
        <Tabs
          items={[
            "All calls",
            "Missed",
            "Done",
            "No chance",
            "Not enough evidence",
            "Processing",
            "Failed",
          ]}
          value={queue}
          onChange={setQueue}
        />
      </div>
      <QueryState pending={q.isPending} error={q.error} retry={refreshCalls}>
        <p className="b2-meta ph-result-count">
          {total ?? rows.length} {total === 1 ? "call" : "calls"}
          {" · Last " + (sourceFilter?.days ?? 60) + " days"}
          {c.manager &&
            rep &&
            " · " + (reps.data?.find((r) => r.id === rep)?.name ?? "Selected rep")}
          {outcome && " · " + outcome.replaceAll("_", " ")}
          {behavior ? " · " + behaviorLabels[behavior] : ""}
          {queue === "Processing" && " · Includes calls with no recent progress"}
        </p>
        {profileFailed && (
          <div className="b2-fingerprint-status" role="status">
            <span>
              {fingerprints ? "Some fingerprints couldn’t load." : "Call measures couldn’t load."}
            </span>
            <button
              className="b2-link"
              onClick={() => {
                if (fingerprints)
                  cardProfiles.forEach((query) => {
                    if (query.isError) void query.refetch();
                  });
                else void tableProfiles.refetch();
              }}
            >
              Retry
            </button>
          </div>
        )}
        {!rows.length ? (
          <Empty
            title="No calls match these filters"
            action={
              <Action
                onClick={() => {
                  setQueue("All calls");
                  setOutcome("");
                  setSearch("");
                  go("calls", undefined, undefined, { behavior: undefined, repId: undefined });
                }}
              >
                Clear filters
              </Action>
            }
          >
            Try a different period or import a call.
          </Empty>
        ) : (
          <div className="b2-library">
            <div>
              {fingerprints ? (
                <>
                  {profilesLoading && (
                    <div className="b2-fingerprint-status" role="status">
                      Loading fingerprints…
                    </div>
                  )}
                  <div className="b2-live-fingerprints">
                    {visibleCards.map((call) => (
                      <div
                        className="b2-live-fingerprint-card"
                        key={call.id}
                        data-current={call.id === current?.id}
                      >
                        <button
                          className="b2-live-fingerprint-open"
                          aria-label={`Preview ${callName(call)}`}
                          aria-describedby={`fingerprint-${call.id}`}
                          aria-pressed={call.id === current?.id}
                          onClick={() => inspect(call.id)}
                        >
                          <span
                            className="b2-live-fingerprint-visual"
                            id={`fingerprint-${call.id}`}
                          >
                            <MeasuredFingerprint
                              rows={profile(call.id)?.rows}
                              pending={profileQuery(call.id)?.isPending}
                              unavailable={profileQuery(call.id)?.isError}
                            />
                          </span>
                          <span className="b2-live-fingerprint-copy">
                            <strong>{callName(call)}</strong>
                            {call.coaching_stage === "screened" && <small>Screening only</small>}
                            {stalled(call) && <small>No recent progress</small>}
                            <small>
                              <Clock3 size={13} aria-hidden />{" "}
                              <span>
                                {call.repName ?? "Unassigned"} · {formatCallTime(call)}
                              </span>
                            </small>
                            <span className="b2-live-fingerprint-outcome">
                              <MessageSquareText size={14} aria-hidden />
                              <span>{callOutcome(call)}</span>
                            </span>
                          </span>
                        </button>
                        <label className="b2-live-fingerprint-select" title="Select for comparison">
                          {compareCheckbox(call)}
                        </label>
                      </div>
                    ))}
                  </div>
                  {lastCardPage > 0 && (
                    <nav className="b2-fingerprint-pages" aria-label="Fingerprint pages">
                      <span className="b2-meta">
                        {page * cardsPerPage + 1}–{page * cardsPerPage + visibleCards.length} of{" "}
                        {rows.length}
                        {q.hasNextPage ? " loaded" : ""}
                      </span>
                      <button
                        type="button"
                        className="b2-button"
                        aria-label="Previous fingerprints"
                        disabled={page === 0}
                        onClick={() => changePage(page - 1)}
                      >
                        <ChevronLeft size={16} aria-hidden />
                      </button>
                      <button
                        type="button"
                        className="b2-button"
                        aria-label="Next fingerprints"
                        disabled={page === lastCardPage}
                        onClick={() => changePage(page + 1)}
                      >
                        <ChevronRight size={16} aria-hidden />
                      </button>
                    </nav>
                  )}
                </>
              ) : (
                <div className="b2-table-scroll">
                  <table className="b2-library-table" data-length={hasDuration}>
                    <thead>
                      <tr>
                        {["Prospect", "Length", "Outcome", "Key finding", "Review"].map((h) => (
                          <th key={h}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((x) => {
                        const reviewState = profile(x.id)?.reviewState;
                        const samples = profile(x.id)?.rows.filter(
                          (r) =>
                            r.behavior !== "premature" &&
                            (!behavior || behavior === r.behavior) &&
                            r.current.eligible,
                        );
                        const lead =
                          samples?.find((r) => r.current.observed < r.current.eligible) ??
                          samples?.[0];
                        const state =
                          x.coaching_stage === "screened"
                            ? "Screening only"
                            : canonicalJobActive(profile(x.id))
                              ? "Processing"
                              : lead
                                ? lead.current.observed < lead.current.eligible
                                  ? "Missed"
                                  : "Done"
                                : reviewState === "complete"
                                  ? "No chance"
                                  : reviewState === "failed"
                                    ? "Failed"
                                    : reviewState === "processing"
                                      ? stalled(x)
                                        ? "No recent progress"
                                        : "Processing"
                                      : "Not enough evidence";
                        return (
                          <tr
                            key={x.id}
                            data-selected={x.id === current?.id}
                            onClick={() => inspect(x.id)}
                          >
                            <td data-label="Prospect">
                              <div className="b2-call-name">
                                {compareCheckbox(x)}
                                <button
                                  className="b2-text-button"
                                  title={callName(x)}
                                  onClick={() => inspect(x.id)}
                                >
                                  <strong>{callName(x)}</strong>
                                  <small>
                                    {x.repName ?? "Unassigned"} · {formatCallTime(x)}
                                  </small>
                                </button>
                              </div>
                            </td>
                            <td data-label="Length">{lengthLabel(x)}</td>
                            <td data-label="Outcome">
                              <span className="ph-outcome" title={callOutcome(x)}>
                                {callOutcome(x)}
                              </span>
                            </td>
                            <td data-label="Key finding">
                              {lead ? (
                                <span className="b2-key-finding">
                                  <span>
                                    {behaviorLabels[lead.behavior]} ·{" "}
                                    <span className="b2-meta">{counts(lead.current)}</span>
                                  </span>
                                </span>
                              ) : profilesLoading ? (
                                "Checking…"
                              ) : (
                                "—"
                              )}
                            </td>
                            <td
                              data-label="Review"
                              data-state={state}
                              onClick={(event) => event.stopPropagation()}
                            >
                              <Go area="call" id={x.id}>
                                {profilesLoading
                                  ? "Checking…"
                                  : profileFailed && !profile(x.id)
                                    ? "Review"
                                    : state}
                              </Go>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              {q.hasNextPage && (
                <Action disabled={q.isFetching} onClick={() => void q.fetchNextPage()}>
                  Load more calls
                </Action>
              )}
              {!!checked.length && <Action onClick={() => setChecked([])}>Clear selection</Action>}
            </div>
            {current && (
              <ResponsivePreview open={inspecting} close={() => setInspecting(false)}>
                <div className="b2-overview-body" key={current.id}>
                  <header className="b2-overview-head">
                    <div>
                      <p className="b2-overview-label">Call overview</p>
                      <h2 className="b2-overview-title">{callName(current)}</h2>
                      <p className="b2-overview-note">
                        {[
                          current.repName,
                          formatCallTime(current),
                          current.duration ? lengthLabel(current) : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    </div>
                  </header>
                  <CallOutcome outcome={callOutcome(current)} />
                  <section className="b2-section b2-overview-section" aria-label="Call findings">
                    {active && moments.length > 0 && (
                      <Notice>Reanalyzing · showing previous review.</Notice>
                    )}
                    <QueryState
                      pending={sources.isPending}
                      error={sources.error}
                      retry={sources.refetch}
                    >
                      {moments[0] && (
                        <>
                          <div className="b2-selected-finding">
                            <h3 className="b2-skill-name" data-behavior={moments[0].behavior_key}>
                              <BehaviorIcon behavior={moments[0].behavior_key} />
                              {behaviorLabels[moments[0].behavior_key]}
                            </h3>
                            <Interpretation text={clean(moments[0].explanation || "")} />
                            {moments[0].evidence.rep[0] && (
                              <details key={moments[0].id} open={!moments[0].explanation?.trim()}>
                                <summary>
                                  Rep’s words · {time(moments[0].evidence.rep[0].start_s)}
                                </summary>
                                <blockquote>{moments[0].evidence.rep[0].text}</blockquote>
                              </details>
                            )}
                          </div>
                          <section className="b2-overview-section">
                            <h3 className="b2-overview-label">Key moments</h3>
                            {moments.slice(0, 3).map((item) => {
                              const turn = item.evidence.rep[0];
                              return (
                                <button
                                  type="button"
                                  key={item.id}
                                  className="b2-link b2-overview-moment"
                                  onClick={() =>
                                    go(
                                      "call",
                                      "canonical:" +
                                        item.run_id +
                                        ":" +
                                        (turn?.turn_id ?? item.anchor),
                                      item.call_id,
                                    )
                                  }
                                >
                                  <time>{time(turn?.start_s ?? null)}</time>
                                  <span>{behaviorLabels[item.behavior_key]}</span>
                                  <strong data-observed={item.observed}>
                                    {item.observed ? "Done" : "Missed"}
                                  </strong>
                                  <ChevronRight size={14} aria-hidden />
                                </button>
                              );
                            })}
                          </section>
                        </>
                      )}
                      {!moments.length && (
                        <p>
                          {current.coaching_stage === "screened"
                            ? "Automated screening only. No buyer conversation to score."
                            : stalled(current)
                              ? "No recent progress. Open the call review for recovery options."
                              : inProgress
                                ? "Analysis is in progress"
                                : profile(current.id)?.reviewState === "complete"
                                  ? "This behavior didn’t come up."
                                  : "No verified finding available yet."}
                        </p>
                      )}
                    </QueryState>
                  </section>
                </div>
                <div className="b2-overview-actions">
                  <Action primary onClick={() => go("call", undefined, current.id)}>
                    Open call review
                  </Action>
                  {current.coaching_stage !== "screened" && (
                    <Action onClick={() => go("call", "transcript", current.id)}>
                      Read transcript
                    </Action>
                  )}
                </div>
              </ResponsivePreview>
            )}
          </div>
        )}
      </QueryState>
      <Modal
        title="Import calls"
        description="Use one recording or TXT file per call to avoid duplicates."
        open={importing}
        returnFocus={importTrigger}
        onClose={() => {
          if (!transferring) setImporting(false);
        }}
      >
        <LiveImport
          onViewCalls={() => setImporting(false)}
          onImported={refreshCalls}
          busy={transferring}
          onBusyChange={setTransferring}
        />
      </Modal>
      {c.manager && (
        <Modal
          title="Import outcomes"
          open={importOutcomes}
          returnFocus={outcomeTrigger}
          onClose={() => setImportOutcomes(false)}
        >
          <OutcomeImport key={c.organizationId} callIds={rows.map((r) => r.id)} />
        </Modal>
      )}
      <Modal
        title="Compare calls"
        description="Done out of total chances on each call."
        open={compare}
        onClose={() => setCompare(false)}
      >
        <div className="ph-compare">
          <div>
            <strong>Prospect</strong>
            {compared.map((x) => (
              <div key={x.id}>
                <strong>{callName(x)}</strong>
                <small>{[x.repName, formatCallTime(x)].filter(Boolean).join(" · ")}</small>
                <div className="b2-comparison-fingerprint">
                  <MeasuredFingerprint
                    rows={profile(x.id)?.rows}
                    pending={profileQuery(x.id)?.isPending}
                    unavailable={profileQuery(x.id)?.isError}
                  />
                </div>
              </div>
            ))}
          </div>
          <div>
            <strong>Outcome</strong>
            {compared.map((x) => (
              <span key={x.id}>{callOutcome(x)}</span>
            ))}
          </div>
          {core.map((k) => (
            <div key={k}>
              <strong>{behaviorLabels[k]}</strong>
              {compared.map((x) => {
                const value = profile(x.id)?.rows.find((r) => r.behavior === k)?.current;
                return (
                  <div key={x.id}>
                    {value ? (
                      <>
                        <Rate value={value} />
                        {value.eligible > 0 && <small>{counts(value)}</small>}
                      </>
                    ) : (
                      "Unavailable"
                    )}
                  </div>
                );
              })}
            </div>
          ))}
          <div>
            <span />
            {compared.map((x) => (
              <Go key={x.id} area="call" id={x.id}>
                Review call
              </Go>
            ))}
          </div>
        </div>
      </Modal>
    </>
  );
}
function LiveImport({
  onViewCalls,
  onImported,
  busy,
  onBusyChange,
}: {
  onViewCalls: () => void;
  onImported: () => void;
  busy: boolean;
  onBusyChange: (busy: boolean) => void;
}) {
  const { service, sourceFilter } = useWorkspace(),
    c = service.context!,
    qc = useQueryClient();
  const reps = useQuery(repsQuery(c.organizationId)),
    [selected, setSelected] = useState(
      (c.manager ? sourceFilter?.repId : c.representativeId) ?? "",
    );
  const rep = reps.data?.find((r) => r.id === selected);
  return (
    <>
      <QueryState pending={reps.isPending} error={reps.error} retry={reps.refetch}>
        {c.manager && !busy && (
          <AddRepresentative
            organizationId={c.organizationId}
            userId={c.userId}
            onCreated={(rep) => setSelected(rep.id)}
          />
        )}
        {c.manager && (
          <Field label="Assign recordings to">
            <select disabled={busy} value={selected} onChange={(e) => setSelected(e.target.value)}>
              <option value="" disabled>
                Choose a representative
              </option>
              {reps.data?.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        {rep ? (
          <BulkCallUpload
            key={`${c.organizationId}:${c.userId}`}
            onViewCalls={onViewCalls}
            representatives={c.manager ? reps.data : undefined}
            organizationId={c.organizationId}
            userId={c.userId}
            repId={rep.id}
            repName={rep.name}
            embedded
            personal={!c.manager}
            onBusyChange={onBusyChange}
            onImported={() => {
              onImported();
              void qc.invalidateQueries({
                queryKey: ["v2-calls", c.organizationId],
                refetchType: "none",
              });
              void qc.invalidateQueries({ queryKey: ["v2-home-calls", c.organizationId] });
              void qc.invalidateQueries({ queryKey: ["canonical-explorer", c.organizationId] });
            }}
          />
        ) : (
          <Notice>
            {!c.manager
              ? "Your recording profile is unavailable. Ask your manager to check your team access."
              : reps.data?.length
                ? "Choose a default representative. You can assign individual files before uploading."
                : "Add a rep profile to import without an invite."}
          </Notice>
        )}
      </QueryState>
    </>
  );
}

export function LiveCallReview() {
  const { service, location, go } = useWorkspace(),
    c = service.context!;
  const qc = useQueryClient(),
    q = useQuery({
      ...coachingCallQuery(
        c.organizationId,
        location.id ?? null,
        c.manager ? undefined : (c.representativeId ?? undefined),
      ),
      refetchInterval: (state) =>
        !coachingProcessingState(
          state.state.data?.coaching_stage,
          state.state.data?.coaching_updated_at,
        ).canRetry
          ? 10000
          : false,
    });
  const shareRequested = location.view?.startsWith("share:canonical:") ?? false;
  const sourceView = shareRequested ? location.view?.slice("share:".length) : location.view;
  const tab: DetailTab = /^(source|canonical):/.test(sourceView ?? "")
    ? "transcript"
    : sourceView === "transcript" || sourceView === "methodology" || sourceView === "notes"
      ? sourceView
      : "summary";
  const setTab = (next: DetailTab) =>
    go("call", next === "summary" ? undefined : next, location.id);
  // The upload can finish before the worker creates its first review job.
  // Keep checking during that gap, even if the first profile was empty.
  const preparing = !coachingProcessingState(q.data?.coaching_stage, q.data?.coaching_updated_at)
    .canRetry;
  // A completed earlier run can remain visible until the replacement is committed.
  const [pendingReview, setPendingReview] = useState<{
    id: string;
    run?: string | null;
    until: number;
  }>();
  const watching =
    pendingReview?.id === location.id && !!pendingReview && Date.now() < pendingReview.until;
  const currentProfile = useQuery({
    ...canonicalProfilesQuery(c.organizationId, location.id ? [location.id] : []),
    refetchOnMount: "always",
    refetchInterval: ({ state }) => {
      const profile = state.data?.[0];
      if (
        canonicalJobActive(profile) ||
        preparing ||
        (watching && pendingReview?.run === profile?.runId && profile?.reviewState !== "failed")
      )
        return 5000;
      if (profile?.runId || profile?.reviewState === "failed") return false;
      return preparing || (location.view === "review" && state.dataUpdateCount < 10) ? 3000 : false;
    },
  });
  const active =
    canonicalJobActive(currentProfile.data?.[0]) ||
    (watching &&
      pendingReview?.run === currentProfile.data?.[0]?.runId &&
      currentProfile.data?.[0]?.reviewState !== "failed" &&
      q.data?.coaching_stage !== "analysis_failed");
  const reviewState = currentProfile.data?.[0]?.reviewState;
  const hasReview = reviewState === "complete" || reviewState === "partial";
  // A separate summary job may have failed. Its status does not describe this review.
  const call =
    q.data &&
    (active || hasReview || currentProfile.isPending || sourceView?.startsWith("canonical:"))
      ? { ...q.data, coaching_stage: null, coaching_error: null }
      : q.data;
  const source = /^source:([^:]+):(\d+)$/.exec(sourceView ?? "");
  const canonicalSource = /^canonical:([^:]+):(\d+)$/.exec(sourceView ?? "");
  const canonicalRetained = useQuery(
    canonicalRunQuery(c.organizationId, call?.id ?? "", canonicalSource?.[1] ?? null),
  );
  const canonicalSnapshot = canonicalRetained.data?.source_snapshot;
  const canonicalTurn = canonicalSnapshot?.resolved_turns.find(
    (turn) => turn.turn_id === Number(canonicalSource?.[2]),
  );
  const runId = canonicalSource
    ? null
    : (source?.[1] ?? call?.insight?.vertical_insights?.behavior_analysis?.run_id ?? null);
  const target: CallSourceTarget | null =
    call && runId
      ? {
          organizationId: c.organizationId,
          repId: call.rep_id,
          callId: call.id,
          startSeconds: null,
          source: { kind: "behavior", runId, ...(source ? { turnId: Number(source[2]) } : {}) },
        }
      : null;
  const retained = useQuery(behaviorRunSourceQuery(target));
  const resolution = target ? resolveBehaviorSource(target, retained.data ?? null) : null;
  return (
    <>
      <button type="button" className="b2-link call-back" onClick={() => go("calls")}>
        <ChevronLeft size={16} aria-hidden />
        Back to calls
      </button>
      <QueryState pending={q.isPending} error={q.error} retry={q.refetch}>
        {!call ? (
          <Empty title="Conversation unavailable" />
        ) : (
          <>
            {canonicalSource ? (
              <Section title="Selected exchange">
                <QueryState
                  pending={canonicalRetained.isPending}
                  error={canonicalRetained.error}
                  retry={canonicalRetained.refetch}
                >
                  {canonicalTurn ? (
                    <blockquote>
                      {canonicalTurn.speaker === "rep"
                        ? "Rep"
                        : canonicalTurn.speaker === "customer"
                          ? "Buyer"
                          : "Speaker"}
                      : {canonicalTurn.text}
                    </blockquote>
                  ) : (
                    <Notice tone="warning">
                      The requested source turn is unavailable. No replacement turn was selected.
                    </Notice>
                  )}
                  {canonicalTurn && (
                    <p className="b2-meta">This transcript matches the selected exchange.</p>
                  )}
                </QueryState>
              </Section>
            ) : null}
            {active && (
              <Notice>
                New analysis is in progress.{" "}
                {hasReview
                  ? "Retained evidence is shown below."
                  : "Findings will appear when the review finishes."}
              </Notice>
            )}
            {!source &&
              !canonicalSource &&
              !currentProfile.isError &&
              !active &&
              !hasReview &&
              !preparing && (
                <RecordingRecovery
                  key={call.id}
                  call={call}
                  checking={currentProfile.isFetching || q.isFetching}
                />
              )}
            <CallDetail
              onDuration={(seconds) =>
                qc.setQueryData<Record<string, number>>(
                  ["v2-playback-lengths", c.organizationId],
                  (previous) => ({ ...previous, [call.id]: seconds }),
                )
              }
              presentation="workspace"
              workspaceSource={canonicalSource ? "canonical" : "source"}
              openShare={shareRequested && !!canonicalTurn}
              key={`${call.id}:${canonicalSource?.[1] ?? runId ?? "legacy"}`}
              call={
                canonicalSource
                  ? {
                      ...call,

                      transcript: canonicalSnapshot?.transcript_text ?? null,
                      segments: [],
                      audio_path:
                        canonicalSnapshot?.audio_path === call.audio_path ? call.audio_path : null,
                      recording_url: null,
                    }
                  : call
              }
              tab={tab}
              onTab={setTab}
              behaviorSupplement={
                <ReviewFindings
                  call={call}
                  preparing={preparing && !hasReview && !currentProfile.error}
                />
              }
              canAssign={c.manager}
              reviewRefreshing={currentProfile.isFetching}
              onReanalyze={
                c.manager &&
                !active &&
                !preparing &&
                !currentProfile.isPending &&
                !currentProfile.isError
                  ? async (id) => {
                      await rescoreCall(id);
                      setPendingReview({
                        id,
                        run: currentProfile.data?.[0]?.runId,
                        until: Date.now() + 600000,
                      });
                      await qc.invalidateQueries({
                        queryKey: ["canonical-call-profiles", c.organizationId],
                      });
                      await qc.invalidateQueries({ queryKey: ["coaching-call", c.organizationId] });
                    }
                  : undefined
              }
              sourceState={
                canonicalSource
                  ? canonicalRetained.isPending
                    ? "loading"
                    : canonicalSnapshot
                      ? "ready"
                      : "unavailable"
                  : runId
                    ? retained.isPending
                      ? "loading"
                      : retained.error || resolution?.status !== "available"
                        ? "unavailable"
                        : "ready"
                    : "legacy"
              }
              sourceTurns={
                canonicalSource
                  ? (canonicalSnapshot?.resolved_turns ?? null)
                  : resolution?.status === "available"
                    ? resolution.turns
                    : null
              }
              sourceStructuredTurns={
                resolution?.status === "available"
                  ? retained.data?.source_snapshot.structured_turns
                  : null
              }
              sourceAnalysis={resolution?.status === "available" ? retained.data?.analysis : null}
              sourceRunId={
                canonicalSource
                  ? (canonicalRetained.data?.id ?? null)
                  : resolution?.status === "available"
                    ? runId
                    : null
              }
              highlightedTurnId={
                canonicalSource
                  ? (canonicalTurn?.turn_id ?? null)
                  : resolution?.status === "available"
                    ? resolution.highlightedTurnId
                    : null
              }
              seekSeconds={
                canonicalSource
                  ? (canonicalTurn?.start_s ?? null)
                  : resolution?.status === "available"
                    ? resolution.seekSeconds
                    : null
              }
            />
            {retained.error && (
              <Notice tone="warning">
                Retained evidence could not load.{" "}
                <Action onClick={() => void retained.refetch()}>Retry source</Action>
              </Notice>
            )}
          </>
        )}
      </QueryState>
    </>
  );
}
