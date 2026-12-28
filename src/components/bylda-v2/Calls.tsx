import { CallExchangeActions } from "./CallExchangeActions";
import { time } from "@/lib/bylda-v2/format";
import { useEffect, useRef, useState } from "react";
import { useWorkspace } from "./context";
import { Action, Empty, Field, Go, Modal, Notice, Section, Tabs } from "./primitives";
import { EvidenceTimeline, FingerprintView } from "./visualizations";
import type { Conversation } from "@/lib/bylda-v2/types";
export function Calls() {
  const { data, role, personalId, go, location, service, notify, callView, setData } =
    useWorkspace();
  const [lens, setLens] = useState(
      ["Table", "Fingerprints", "Patterns"].includes(location.view ?? "")
        ? location.view!
        : (callView.current?.lens ?? "Table"),
    ),
    [q, setQ] = useState(callView.current?.q ?? ""),
    [rep, setRep] = useState(callView.current?.rep ?? ""),
    [outcome, setOutcome] = useState(callView.current?.outcome ?? ""),
    [queue, setQueue] = useState(
      location.view === "review-queue" ? "Review queue" : (callView.current?.queue ?? "All calls"),
    ),
    [sort, setSort] = useState(callView.current?.sort ?? "newest"),
    [density, setDensity] = useState(
      location.view === "comfortable"
        ? "Comfortable"
        : location.view === "technical"
          ? "Technical"
          : (callView.current?.density ?? "Compact"),
    ),
    [selected, setSelected] = useState(location.id ?? callView.current?.selected ?? ""),
    [checked, setChecked] = useState<string[]>(callView.current?.checked ?? []),
    [filters, setFilters] = useState(
      callView.current?.filters ?? ["filters", "sort"].includes(location.view ?? ""),
    ),
    [importOpen, setImportOpen] = useState(location.view === "import"),
    [compare, setCompare] = useState(false);
  const [pageLoading, setPageLoading] = useState(false);
  const pageRequest = useRef<AbortController | null>(null);
  useEffect(() => () => pageRequest.current?.abort(), []);
  useEffect(() => {
    callView.current = { q, rep, outcome, queue, sort, density, selected, checked, filters, lens };
  }, [callView, q, rep, outcome, queue, sort, density, selected, checked, filters, lens]);
  async function loadMore() {
    if (pageLoading || !service.loadMoreCalls || data.callPage?.nextOffset == null) return;
    const controller = new AbortController();
    pageRequest.current = controller;
    setPageLoading(true);
    try {
      const next = await service.loadMoreCalls(data.callPage.nextOffset, controller.signal);
      if (!controller.signal.aborted)
        setData({
          ...data,
          conversations: [
            ...new Map(
              [...data.conversations, ...next.conversations].map((c) => [c.id, c]),
            ).values(),
          ],
          callPage: { total: next.total, nextOffset: next.nextOffset },
        });
    } catch (error) {
      if (!controller.signal.aborted)
        notify(error instanceof Error ? error.message : "The next call page could not load.");
    } finally {
      if (!controller.signal.aborted) setPageLoading(false);
    }
  }
  const authorizedCalls = data.conversations.filter(
    (c) => role === "manager" || c.representativeId === personalId || c.shared,
  );
  const rows = authorizedCalls
    .filter(
      (c) =>
        (role === "manager" || c.representativeId === personalId || c.shared) &&
        (!rep || c.representativeId === rep) &&
        (!outcome || c.outcome === outcome) &&
        `${c.title} ${c.finding} ${c.representative}`.toLowerCase().includes(q.toLowerCase()) &&
        (queue !== "Review queue" ||
          (/uncertain|before|hesitation|not isolated|resurfaced/i.test(c.finding) &&
            !data.reviewQueueExclusions?.includes(c.id))) &&
        (queue !== "Strong examples" || c.outcome === "Next step set"),
    )
    .sort((a, b) =>
      sort === "title"
        ? a.title.localeCompare(b.title)
        : sort === "oldest"
          ? a.occurredAt.localeCompare(b.occurredAt)
          : b.occurredAt.localeCompare(a.occurredAt),
    );
  const current = rows.find((c) => c.id === selected) ?? rows[0];
  return (
    <>
      <div className="b2-toolbar">
        <Tabs items={["Table", "Fingerprints", "Patterns"]} value={lens} onChange={setLens} />
        <input
          className="b2-search"
          type="search"
          aria-label="Search conversations"
          placeholder="Search conversations…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <select aria-label="Representative" value={rep} onChange={(e) => setRep(e.target.value)}>
          <option value="">
            All {role === "manager" ? "representatives" : "authorized calls"}
          </option>
          {data.people
            .filter((p) => role === "manager" || p.id === personalId)
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
        </select>
        <select aria-label="Outcome" value={outcome} onChange={(e) => setOutcome(e.target.value)}>
          <option value="">Any outcome</option>
          {[...new Set(authorizedCalls.map((c) => c.outcome).filter(Boolean))].map((o) => (
            <option key={o!}>{o}</option>
          ))}
        </select>
        <Action onClick={() => setFilters((v) => !v)}>More filters</Action>
        <span className="b2-spacer" />
        <Action onClick={() => setImportOpen(true)}>Import</Action>
      </div>
      {filters && (
        <div className="b2-toolbar b2-filter-panel">
          <Field label="Sort">
            <select value={sort} onChange={(e) => setSort(e.target.value)}>
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
              <option value="title">Conversation A–Z</option>
            </select>
          </Field>
          <Field label="Density">
            <select value={density} onChange={(e) => setDensity(e.target.value)}>
              {["Compact", "Comfortable", "Technical"].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </Field>
          <Action
            onClick={() => {
              setQ("");
              setRep("");
              setOutcome("");
              setQueue("All calls");
            }}
          >
            Clear filters
          </Action>
        </div>
      )}
      <Section
        title={service.mode === "demo" ? "Responding before clarifying" : "Conversation review"}
        meta="review focus · current development priority"
        action={
          <Go area="intelligence" view="behavior" id="clarification">
            Investigate pattern
          </Go>
        }
      >
        <p className="b2-secondary">
          {service.mode === "live"
            ? "Existing call summaries are available. Pattern and eligibility adapters have not been connected to this presentation."
            : role === "manager"
              ? "18 observations across 11 conversations. Start with Acme, Lakeside, Orchard or Summit."
              : "Inspect your own exchanges and explicitly shared examples before choosing a development priority."}
        </p>
      </Section>
      <div className="b2-calls-layout">
        <div>
          <Tabs
            items={["All calls", "Review queue", "Strong examples"]}
            value={queue}
            onChange={setQueue}
            label="Call collection"
          />
          {queue === "Review queue" &&
            !!data.reviewQueueExclusions?.length &&
            service.mode === "demo" && (
              <Action onClick={() => setData({ ...data, reviewQueueExclusions: [] })}>
                Undo review-list removal
              </Action>
            )}
          <p className="b2-meta">
            {rows.length} loaded conversations
            {service.mode === "demo"
              ? " · illustrative speaker sequences"
              : ` · ${data.callPage?.total ?? "unknown"} total in the existing call library`}
          </p>
          {checked.length > 0 && (
            <div className="b2-toolbar">
              <span>{checked.length} selected</span>
              <Action onClick={() => setCompare(true)} disabled={checked.length !== 2}>
                Compare two calls
              </Action>
              <Action onClick={() => setChecked([])}>Clear selection</Action>
            </div>
          )}
          {!rows.length ? (
            <Empty
              title="No matching conversations"
              action={
                <Action
                  onClick={() => {
                    setQ("");
                    setRep("");
                    setOutcome("");
                    setQueue("All calls");
                  }}
                >
                  Clear filters
                </Action>
              }
            />
          ) : lens === "Table" ? (
            <div className="b2-table-scroll">
              <table className={`b2-calls-table b2-density-${density.toLowerCase()}`}>
                <thead>
                  <tr>
                    <th>
                      <input
                        type="checkbox"
                        aria-label="Select all visible conversations"
                        checked={rows.length > 0 && rows.every((c) => checked.includes(c.id))}
                        onChange={(e) => setChecked(e.target.checked ? rows.map((c) => c.id) : [])}
                      />
                    </th>
                    <th>
                      <button onClick={() => setSort(sort === "title" ? "newest" : "title")}>
                        Conversation ↕
                      </button>
                    </th>
                    <th>Finding</th>
                    <th className="b2-hide-small">Sequence · R / B</th>
                    <th>Representative</th>
                    <th className="b2-hide-small">Outcome</th>
                    {density === "Technical" && <th>Source ID / status</th>}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((c) => (
                    <tr
                      key={c.id}
                      aria-selected={current?.id === c.id}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") setSelected(c.id);
                      }}
                    >
                      <td>
                        <input
                          type="checkbox"
                          aria-label={`Select ${c.title}`}
                          checked={checked.includes(c.id)}
                          onChange={(e) =>
                            setChecked((v) =>
                              e.target.checked ? [...v, c.id] : v.filter((id) => id !== c.id),
                            )
                          }
                        />
                      </td>
                      <td>
                        <button className="b2-text-button" onClick={() => setSelected(c.id)}>
                          {c.title}
                        </button>
                      </td>
                      <td>{c.finding}</td>
                      <td className="b2-hide-small">
                        <EvidenceTimeline
                          evidence={c.evidence}
                          onSelect={() => setSelected(c.id)}
                        />
                      </td>
                      <td>{c.representative}</td>
                      <td className="b2-hide-small">{c.outcome ?? "Outcome unavailable"}</td>
                      {density === "Technical" && (
                        <td className="b2-meta">
                          {c.id} / {c.status}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : lens === "Fingerprints" ? (
            <div className="b2-fingerprint-list">
              {rows.map((c) => (
                <button
                  key={c.id}
                  className="b2-fingerprint-item"
                  aria-pressed={selected === c.id}
                  onClick={() => setSelected(c.id)}
                >
                  <strong>{c.title}</strong>
                  <FingerprintView values={c.fingerprint} compact />
                </button>
              ))}
            </div>
          ) : (
            <div>
              {data.patterns.map((p) => (
                <Section key={p.id} title={p.title} meta={`${p.observations} observations`}>
                  {rows
                    .filter((c) => p.conversationIds.includes(c.id))
                    .map((c) => (
                      <button className="b2-list-row" key={c.id} onClick={() => setSelected(c.id)}>
                        <span>{c.title}</span>
                        <span>{c.finding}</span>
                      </button>
                    ))}
                </Section>
              ))}
            </div>
          )}
          {data.callPage?.nextOffset != null && (
            <Action disabled={pageLoading} onClick={() => void loadMore()}>
              {pageLoading ? "Loading more conversations…" : "Load more conversations"}
            </Action>
          )}
          <Notice tone="warning">
            {service.mode === "demo"
              ? "Orchard has a partial transcript. Verify evidence before using it for coaching."
              : "Behavioral sequence and fingerprint adapters are not yet connected. Missing data remains unavailable."}
          </Notice>
        </div>
        {current && (
          <aside className="b2-inspector b2-overview" aria-label="Selected conversation">
            <p className="b2-meta">CONVERSATION INTELLIGENCE · Selected</p>
            <h1>{current.title}</h1>
            <p className="b2-meta">
              {current.representative} · {current.occurredAt} · {time(current.duration)} ·{" "}
              {current.outcome ?? "Outcome missing"}
            </p>
            <Section title="Why review this call?">
              <h3>{current.finding}</h3>
              <p>The evidence and its limitations remain attached to this conversation.</p>
            </Section>
            <Section title="Key moments · evidence zoom">
              <EvidenceTimeline
                evidence={current.evidence}
                onSelect={() => go("call", undefined, current.id)}
              />
              {current.evidence.map((e) => (
                <p key={e.id}>
                  <span className="b2-count">{time(e.start)}</span> {e.summary}
                </p>
              ))}
              {!current.evidence.length && <p>Timed evidence is unavailable.</p>}
            </Section>
            <Notice>
              {service.mode === "demo" && current.id === "acme"
                ? "Why the buyer hesitated is inferred, not stated."
                : "Interpret the source evidence before drawing conclusions about buyer intent."}
            </Notice>
            <div className="b2-actions">
              {queue === "Review queue" && service.mode === "demo" && (
                <Action
                  onClick={() => {
                    setData({
                      ...data,
                      reviewQueueExclusions: [
                        ...new Set([...(data.reviewQueueExclusions ?? []), current.id]),
                      ],
                    });
                    notify(
                      "Call removed from the local review list. Its conversation, evidence and counts are unchanged.",
                    );
                  }}
                >
                  Remove from review list
                </Action>
              )}
              <Action primary onClick={() => go("call", undefined, current.id)}>
                Open call analysis
              </Action>
              <Action
                onClick={() => notify("Choose two conversations using their selection checkboxes.")}
              >
                Compare
              </Action>
              <Go area="knowledge" view="save" id={current.id}>
                Save example
              </Go>
            </div>
          </aside>
        )}
      </div>
      <ImportDialog open={importOpen} onClose={() => setImportOpen(false)} />
      <Modal
        title="Compare conversations"
        description="Side-by-side evidence; not a representative ranking."
        open={compare}
        onClose={() => setCompare(false)}
      >
        <div className="b2-two-columns">
          {data.conversations
            .filter((c) => checked.includes(c.id))
            .map((c) => (
              <section key={c.id}>
                <h2>{c.title}</h2>
                <p>{c.finding}</p>
                <FingerprintView values={c.fingerprint} />
                <Go area="call" id={c.id}>
                  Inspect source
                </Go>
              </section>
            ))}
        </div>
      </Modal>
    </>
  );
}
export function ImportDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { service, notify } = useWorkspace();
  const [file, setFile] = useState<File | null>(null),
    [consent, setConsent] = useState(false),
    [state, setState] = useState("ready");
  return (
    <Modal
      title="Import conversations"
      description="Add audio or a transcript. Existing imports remain in the current Calls library."
      open={open}
      onClose={onClose}
    >
      <Field label="Audio or transcript">
        <input
          type="file"
          accept=".mp3,.wav,.m4a,.txt,.vtt"
          onChange={(e) => {
            setFile(e.target.files?.[0] ?? null);
            setState("ready");
          }}
        />
      </Field>
      {file && (
        <p>
          {file.name} · {Math.ceil(file.size / 1024)} KB
        </p>
      )}
      <label className="b2-checkbox">
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />I
        have the right to analyze this recording.
      </label>
      {state !== "ready" && <Notice>{state}</Notice>}
      <div className="b2-actions">
        <Action onClick={onClose}>Cancel</Action>
        <Action
          primary
          disabled={!file || !consent}
          onClick={() => {
            setState(
              service.mode === "demo"
                ? "Demonstration only. File validated locally; nothing was uploaded or analyzed."
                : "Use the existing secure importer to upload this file. This new import presentation is awaiting its adapter.",
            );
            notify("No file was uploaded.");
          }}
        >
          Validate file
        </Action>
      </div>
      {service.mode === "live" && (
        <a className="b2-link" href="/app/crm/calls?view=status">
          Open existing secure importer ›
        </a>
      )}
    </Modal>
  );
}
export function CallAnalysis() {
  const { data, location, go, service, role, personalId } = useWorkspace();
  const c = location.id
    ? data.conversations.find((c) => c.id === location.id)
    : data.conversations[0];
  const [tab, setTab] = useState(
      ["behaviors", "transcript", "objection-sequence", "dispute-finding"].includes(
        location.view ?? "",
      )
        ? "Behaviors"
        : "Overview",
    ),
    [selected, setSelected] = useState(546),
    [layers, setLayers] = useState(location.view === "expanded-timeline-layers"),
    [transcript, setTranscript] = useState(location.view === "transcript"),
    [playing, setPlaying] = useState(false);
  const [exchangeAction, setExchangeAction] = useState<"save" | "share" | "dispute" | null>(
    location.view === "save-to-knowledge"
      ? "save"
      : location.view === "share"
        ? "share"
        : location.view === "dispute-finding"
          ? "dispute"
          : null,
  );
  const audio = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    setPlaying(false);
    const match = /^moment-(\d+(?:\.\d+)?)$/.exec(location.view ?? "");
    setSelected(match ? Number(match[1]) : 546);
  }, [c?.id, location.view]);
  if (!c)
    return <Empty title="Conversation unavailable" action={<Go area="calls">Back to calls</Go>} />;
  if (role !== "manager" && c.representativeId !== personalId && !c.shared)
    return <Empty title="This evidence is restricted" action={<Go area="calls">My calls</Go>} />;
  if (service.mode === "live" || c.id !== "acme")
    return (
      <>
        <h1>{c.title}</h1>
        <p>{c.finding}</p>
        <Notice>
          The V2 timed evidence adapter is not connected for this conversation. No sample
          interpretation or source timestamp is substituted.
        </Notice>
        {service.mode === "live" && (
          <a className="b2-link" href={`/app/crm/calls?callId=${encodeURIComponent(c.id)}`}>
            Open existing call review ›
          </a>
        )}
        <Go area="calls">Back to calls</Go>
      </>
    );
  const seek = (value: number) => {
    setSelected(value);
    if (audio.current) audio.current.currentTime = value;
  };
  return (
    <>
      <div className="b2-toolbar">
        <Go area="calls">Calls</Go>
        <h1>{c.title}</h1>
        <span className="b2-meta">
          {c.representative} · {c.occurredAt} · {time(c.duration)} · {c.status}
        </span>
        <span className="b2-spacer" />
        <Action onClick={() => setExchangeAction("save")}>Save</Action>
        <Action onClick={() => setExchangeAction("share")}>Share</Action>
      </div>
      <Tabs items={["Overview", "Behaviors"]} value={tab} onChange={setTab} />
      <div className="b2-toolbar">
        <Action onClick={() => setLayers((v) => !v)}>Timeline layers</Action>
        <label className="b2-checkbox">
          <input
            type="checkbox"
            checked={transcript}
            onChange={(e) => setTranscript(e.target.checked)}
          />
          Transcript summaries
        </label>
      </div>
      <section
        className="b2-player"
        aria-label="Conversation player"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return;
          if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
            e.preventDefault();
            seek(
              Math.max(0, Math.min(c.duration ?? 0, selected + (e.key === "ArrowRight" ? 5 : -5))),
            );
          }
          if (e.key === " " && c.recordingUrl) {
            e.preventDefault();
            if (playing) audio.current?.pause();
            else void audio.current?.play().catch(() => setPlaying(false));
          }
        }}
      >
        {c.recordingUrl ? (
          <audio
            ref={audio}
            src={c.recordingUrl}
            controls
            onTimeUpdate={(e) => setSelected(e.currentTarget.currentTime)}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
          />
        ) : (
          <Notice>
            Source recording unavailable. Evidence markers open summarized moments; audio playback
            is disabled.
          </Notice>
        )}
        <div className="b2-toolbar">
          <Action
            disabled={!c.recordingUrl}
            onClick={() => {
              if (playing) audio.current?.pause();
              else void audio.current?.play();
            }}
          >
            {playing ? "Pause" : "Play"}
          </Action>
          <span className="b2-count">
            {time(selected)} / {time(c.duration)}
          </span>
          <input
            type="range"
            aria-label="Evidence position"
            min="0"
            max={c.duration ?? 1}
            value={selected}
            onChange={(e) => seek(Number(e.target.value))}
          />
        </div>
        <EvidenceTimeline evidence={c.evidence} onSelect={seek} selected={selected} />
        {layers && (
          <div className="b2-layer-list">
            {["Key moments", "Speaker events", "Methodology", "Dynamics · no data"].map((x) => (
              <label className="b2-checkbox" key={x}>
                <input
                  type="checkbox"
                  defaultChecked={!x.includes("no data")}
                  disabled={x.includes("no data")}
                />
                {x}
              </label>
            ))}
          </div>
        )}
      </section>
      <div className="b2-call-layout">
        <div>
          <Section title={tab === "Overview" ? "Key behavioral exchange" : "Observed behaviors"}>
            <h2 className="b2-editorial">{c.finding}</h2>
            <p>Review the event sequence before interpreting the buyer’s intent.</p>
            <EvidenceTimeline evidence={c.evidence} onSelect={seek} selected={selected} />
            {c.evidence.map((e) => (
              <button
                className="b2-transcript-row"
                aria-pressed={selected === e.start}
                onClick={() => seek(e.start)}
                key={e.id}
              >
                <span className="b2-count">{time(e.start)}</span>
                <span>{e.speaker === "buyer" ? "Buyer" : "Representative"}</span>
                <span>{e.summary}</span>
              </button>
            ))}
            {!c.evidence.length && <Empty title="Evidence not yet mapped" />}
            <Notice>
              Evidence rows are summaries, not verbatim transcript. Dotted connections indicate
              order, not cause.
            </Notice>
          </Section>
          {transcript && (
            <Section title="Transcript">
              <Notice>
                {c.transcriptStatus === "partial"
                  ? "The transcript is incomplete. Do not treat absent evidence as absent behavior."
                  : "The original transcript is not available in this presentation. No transcript text has been fabricated."}
              </Notice>
            </Section>
          )}
          <Section title="Conversation structure">
            <div className="b2-stage-strip">
              {["Opening", "Discovery", "Presentation and concern", "Summary", "Logistics"].map(
                (t, i) => (
                  <button key={t} onClick={() => seek([0, 160, 510, 1050, 1290][i])}>
                    {t}
                    <small>{time([0, 160, 510, 1050, 1290][i])}</small>
                  </button>
                ),
              )}
            </div>
            <p>Outcome: {c.outcome ?? "Missing outcome"}</p>
          </Section>
        </div>
        <aside className="b2-inspector">
          <Section title="Interpretation">
            <h3>{c.finding}</h3>
            <p>
              The representative addresses the surface request before establishing what the buyer is
              unsure about.
            </p>
          </Section>
          <Section title="Try this on the next call">
            <p>Ask what the buyer is still unsure about before offering a solution.</p>
            <p className="b2-meta">
              Measure clarification before response in the next 6 eligible situations.
            </p>
            <blockquote>“What information would help you feel ready to decide?”</blockquote>
            <p className="b2-meta">Suggested phrasing · not a transcript quote</p>
          </Section>
          <Section title="Limitation">
            <p>The reason for the hesitation is not stated in the call.</p>
          </Section>
          <div className="b2-actions">
            <Go area="development" view="create" id={c.id}>
              Add to development
            </Go>
            <Action onClick={() => setExchangeAction("dispute")}>Dispute</Action>
          </div>
        </aside>
      </div>
      <CallExchangeActions
        conversation={c}
        mode={exchangeAction}
        onClose={() => setExchangeAction(null)}
      />
    </>
  );
}
