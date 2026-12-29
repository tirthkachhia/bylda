import { RepairCallTimes } from "./RepairCallTimes";
import { originalTime } from "@/lib/coaching/original-time";
import { useState } from "react";
import { repsQuery } from "@/lib/queries";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useWorkspace } from "../context";
import { behaviorLabels, type BehaviorKey } from "@/lib/bylda-v2/types";
import {
  gap,
  readyForOutcome,
  meetingLabels,
  providerLabels,
  saleLabels,
  summarizeSales,
  type SalesData,
  type SaleRow,
} from "@/lib/bylda-v2/sales";
import { saveLink, useSales, salesDb } from "@/lib/bylda-v2/sales-service";
import "@/styles/sales-evidence.css";

const date = (stamp: string) =>
  new Date(stamp).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
const pct = (v: number) => Math.round(100 * v) + "%";

export function DealLine({ row: r }: { row: SaleRow }) {
  return (
    <span className="sale-line">
      {r.provider && <>{providerLabels[r.provider]} · </>}
      <strong>{saleLabels[r.sale]}</strong>
      {r.meeting !== "unlinked" && <> · Meeting {meetingLabels[r.meeting].toLowerCase()}</>}
      {r.rescheduled && " · Rescheduled"}
    </span>
  );
}
function SourceForm({ r, org }: { r: SaleRow; org: string }) {
  const roster = useQuery({ ...repsQuery(org), enabled: !r.assigned });
  const client = useQueryClient();
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  return (
    <details open>
      <summary>Complete call details</summary>
      <form
        className="sale-form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          const values = new FormData(e.currentTarget),
            time = String(values.get("time") ?? "");
          setBusy(true);
          setMessage("");
          try {
            const { error } = await salesDb().rpc("complete_coaching_call_source", {
              p_org: org,
              p_call: r.id,
              p_rep: values.get("rep") || null,
              p_started_at: time ? originalTime(time) : null,
            });
            if (error) throw Error(error.message);
            await client.invalidateQueries();
          } catch (e) {
            setMessage(e instanceof Error ? e.message : "Refresh the call and try again.");
          } finally {
            setBusy(false);
          }
        }}
      >
        {!r.assigned && (
          <label>
            Sales rep
            <select name="rep" defaultValue="" required>
              <option value="">Select a rep</option>
              {roster.data?.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {!r.timed && (
          <label>
            Original call time (local)
            <input name="time" type="datetime-local" required />
          </label>
        )}
        <label>
          <input type="checkbox" required />I verified these details against the source. Saving can
          change reporting periods.
        </label>
        <button type="submit" disabled={busy}>
          Save verified details
        </button>
        {message && <p role="alert">{message}</p>}
      </form>
    </details>
  );
}
function LinkForm({ r, org }: { r: SaleRow; org: string }) {
  const [provider, setProvider] = useState(r.provider ?? "salesforce"),
    [external, setExternal] = useState(r.external ?? ""),
    [meeting, setMeeting] = useState(r.meetingId ?? ""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const client = useQueryClient();
  async function save(unlink: boolean) {
    setBusy(true);
    setError("");
    try {
      await saveLink(org, r.id, r.link, unlink ? null : provider, external, meeting);
      await client.invalidateQueries({ queryKey: ["sales-evidence", org] });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Refresh to check the saved link.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <details>
      <summary>{r.link ? "Review link" : "Link opportunity"}</summary>
      <form
        className="sale-form"
        onSubmit={(e) => {
          e.preventDefault();
          void save(false);
        }}
      >
        {!!r.choices?.opportunities.length && (
          <label>
            Same buyer
            <select
              value=""
              onChange={(e) => {
                if (!e.target.value) return;
                const item = r.choices?.opportunities[Number(e.target.value)];
                if (item) {
                  setProvider(item.provider);
                  setExternal(item.external);
                }
              }}
            >
              <option value="">Choose a synced opportunity</option>
              {r.choices.opportunities.map((o, i) => (
                <option key={i} value={i}>
                  {providerLabels[o.provider]} · {o.external}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          CRM
          <select
            value={provider}
            onChange={(e) => {
              setProvider(e.target.value as typeof provider);
              setExternal("");
            }}
          >
            <option value="salesforce">Salesforce</option>
            <option value="close_io">Close</option>
            <option value="gohighlevel">GoHighLevel</option>
          </select>
        </label>
        <label>
          Opportunity ID
          <input
            maxLength={200}
            required
            value={external}
            onChange={(e) => setExternal(e.target.value)}
          />
        </label>
        {!!r.choices?.meetings.length && (
          <label>
            Buyer’s calendar
            <select
              value={r.choices.meetings.some((m) => m.id === meeting) ? meeting : ""}
              onChange={(e) => setMeeting(e.target.value)}
            >
              <option value="">Choose an event or enter an ID</option>
              {r.choices.meetings.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.type} · {new Date(m.start).toLocaleString()} · {m.id.slice(-6)}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          Bylda calendar event ID (optional)
          <input
            pattern="[0-9a-fA-F-]{36}"
            value={meeting}
            onChange={(e) => setMeeting(e.target.value)}
          />
        </label>
        <label>
          <input type="checkbox" required key={provider + external + meeting} /> I checked the buyer
          and selected one call for this deal.
        </label>
        <button type="submit" disabled={busy || !external.trim()}>
          Save link
        </button>
        {r.link && (
          <button type="button" disabled={busy} onClick={() => void save(true)}>
            Remove link
          </button>
        )}
        {error && <p role="alert">{error}</p>}
      </form>
    </details>
  );
}
export function SalesPanel({
  data,
  behavior = "next-step",
  open,
  mode = "overview",
  startOpen = false,
  repairOrg,
  days,
}: {
  data: SalesData;
  behavior?: BehaviorKey;
  open: (id: string) => void;
  mode?: "overview" | "quality" | "focus" | "report";
  startOpen?: boolean;
  repairOrg?: string;
  days?: number;
}) {
  const [expanded, setExpanded] = useState(startOpen),
    [filter, setFilter] = useState("all"),
    [limit, setLimit] = useState(8);
  const s = summarizeSales(data, behavior),
    { a, b, comparable } = s.comparison;
  const quality = mode === "quality";
  const decisions = data.rows.flatMap((r) => r.decisions ?? []);
  const selection = data.rows.filter(
    (r) =>
      filter === "all" ||
      (filter === "ready"
        ? readyForOutcome(r)
        : filter === "missing-time"
          ? !r.timed
          : filter === "no-rep"
            ? !r.assigned
            : filter === "legacy"
              ? Object.values(r.signals).some((s) => !s.paired)
              : filter === "gaps"
                ? !!gap(r)
                : filter === "review"
                  ? r.flagged || r.sale === "check"
                  : filter === r.sale),
  );
  const missing =
    quality && data.admin && repairOrg
      ? data.rows.filter((row) => !row.timed && !row.excluded).map((row) => row.id)
      : [];
  const summary = quality
    ? "Data checks"
    : mode === "report"
      ? "Current sales results"
      : mode === "focus"
        ? "Linked deals"
        : "Sales outcomes";
  const stages = [
    ["Imported", s.calls],
    ["Rep assigned", s.assigned],
    ["Call time", s.timed],
    ["Transcript", s.transcribed],
    ["Reviewed", s.reviewed],
    ["CRM linked", s.linked],
    ["Reviewed & closed", s.ready],
  ] as const;
  return (
    <section className="sales-panel" aria-label={summary}>
      <button className="sale-head" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        <strong>{startOpen && !quality ? "Deal status" : summary}</strong>
        <span>
          {quality
            ? s.reviewed + " of " + s.calls + " reviewed"
            : s.linked
              ? s.won + " won · " + s.lost + " lost · " + s.open + " open"
              : `0 of ${s.calls} linked`}
        </span>
        {!!s.corrections.length && <b>{s.corrections.length} to check</b>}
        <span aria-hidden="true">{expanded ? "−" : "+"}</span>
      </button>
      {expanded && (
        <>
          <p className="sale-note">
            {days ? "Last " + days + " days · " : ""}
            {s.calls} {s.calls === 1 ? "call" : "calls"} · {s.excluded} excluded · {date(data.asOf)}{" "}
            UTC
          </p>
          {!!decisions.length && (
            <p className="sale-note">
              {decisions.length} check-ins · {decisions.reduce((n, d) => n + d.minutes, 0)} prep
              minutes · {decisions.filter((d) => d.decision === "adjust").length} adjustments
            </p>
          )}
          {quality ? (
            <div className="sale-stages">
              {stages.map(([label, n]) => (
                <div key={label}>
                  <span>{label}</span>
                  <strong>{n}</strong>
                  <meter value={n} min={0} max={Math.max(s.calls, 1)} aria-label={label} />
                </div>
              ))}
            </div>
          ) : (
            <>
              <div className="sale-stages">
                {[
                  ["Linked deals", s.linked],
                  ["Won", s.won],
                  ["Lost", s.lost],
                  ["Open", s.open],
                  ["Held in 14 days", s.confirmed ? s.held + " / " + s.confirmed : "—"],
                  ["Missing links", s.calls - s.linked],
                ].map(([label, n]) => (
                  <div key={label}>
                    <span>{label}</span>
                    <strong>{n}</strong>
                  </div>
                ))}
              </div>
              <p className="sale-note">
                {s.rescheduled > 0 && s.rescheduled + " rescheduled · "}
                {s.linked > s.confirmed && s.linked - s.confirmed + " without a 14-day result · "}
                {s.abandoned > 0 && s.abandoned + " abandoned · "}
                {s.unknown > 0 && s.unknown + " unknown · "}One call per deal. No causal
                attribution.
              </p>
              {mode !== "focus" && (
                <details>
                  <summary>{behaviorLabels[behavior]} · Deals won in 30 days</summary>
                  {s.sales.ready ? (
                    <div className="sale-pair">
                      {s.sales.groups.map((x, i) => (
                        <div key={i}>
                          <strong>{i ? "Missed" : "Observed"}</strong>
                          <p>
                            {x.won} won · {x.lost} lost · {x.unknown} unresolved
                          </p>
                          <p>
                            Matched range {pct(x.lower)}–{pct(x.upper)}
                          </p>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p>
                      {s.sales.pairs} matched groups · {s.sales.groups[0].known} observed and{" "}
                      {s.sales.groups[1].known} missed with dated decisions. Need 15 per side and
                      80% coverage.
                    </p>
                  )}
                  <p className="sale-note">
                    Matched by rep, CRM, stage and month. Each group uses the same weight on both
                    sides. Only subsequent dated closes count. Ranges include unresolved deals as
                    all losses or all wins.
                  </p>
                </details>
              )}
              {mode === "focus" ? (
                <div className="sale-pair">
                  {(["baseline", "followUp"] as const).map((period) => {
                    const t = summarizeSales(
                      { ...data, rows: data.rows.filter((r) => r.period === period) },
                      behavior,
                    );
                    return (
                      <p key={period}>
                        <b>{period === "baseline" ? "Before" : "Later"}</b> · {t.linked}/{t.calls}{" "}
                        linked · {t.won} won
                      </p>
                    );
                  })}
                </div>
              ) : (
                <details>
                  <summary>{behaviorLabels[behavior]} · Meetings held within 14 days</summary>
                  <p>
                    {comparable
                      ? "Descriptive ranges include every missing result."
                      : "Compare after each group has 15 confirmed results and at least 80% coverage."}
                  </p>
                  <div className="sale-pair">
                    {[a, b].map((side, i) => (
                      <div key={i}>
                        <strong>{i === 0 ? "Observed" : "Missed"}</strong>
                        <p>
                          {side.known} known of {side.mature} mature · {side.pending} pending
                        </p>
                        {comparable && (
                          <p>
                            {side.held} held · {pct(side.lower!)}–{pct(side.upper!)}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                  <p className="sale-note">
                    {s.comparison.excluded} deals outside both groups. Only complete, undisputed
                    reviews with consistent findings and paired evidence qualify. Bounds treat
                    unknown meetings as all missed or all held.
                  </p>
                </details>
              )}
            </>
          )}
          {!s.linked && !quality && (
            <p>
              Sync Salesforce, Close or GoHighLevel. A workspace admin can link an opportunity in
              the call review.
            </p>
          )}
          {quality && (
            <p className="sale-note">
              Reviewed &amp; closed counts calls with a rep, original time, transcript, undisputed
              paired evidence and a linked win or loss.
            </p>
          )}
          {repairOrg && missing.length > 0 && (
            <RepairCallTimes key={repairOrg + missing.join(",")} org={repairOrg} ids={missing} />
          )}
          <div className="sale-tools">
            <label>
              Calls{" "}
              <select
                aria-label="Filter sales records"
                value={filter}
                onChange={(e) => {
                  setFilter(e.target.value);
                  setLimit(8);
                }}
              >
                <option value="all">All</option>
                <option value="gaps">Needs attention</option>
                {quality && (
                  <>
                    <option value="no-rep">Missing rep</option>
                    <option value="missing-time">Missing call time</option>
                    <option value="legacy">Earlier review method</option>
                    <option value="ready">Reviewed &amp; closed</option>
                  </>
                )}
                <option value="review">Review changes</option>
                {Object.entries(saleLabels).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <span>{selection.length} records</span>
          </div>
          {selection.slice(0, limit).map((r) => (
            <button key={r.id} className="sale-row" onClick={() => open(r.id)}>
              <span>
                {!r.timed && "Imported "}
                {date(r.at)} · {r.minutes ? r.minutes + " min" : "—"}
              </span>
              <DealLine row={r} />
              <span>
                {r.excluded
                  ? "Excluded"
                  : r.flagged
                    ? "Check finding"
                    : quality
                      ? (gap(r) ?? "Reviewed")
                      : r.period === "baseline"
                        ? "Before"
                        : r.period === "followUp"
                          ? "Later"
                          : r.updated
                            ? "Updated " + date(r.updated)
                            : "Review"}{" "}
                ↗
              </span>
            </button>
          ))}
          {selection.length > limit && (
            <button onClick={() => setLimit(limit + 20)}>Show more</button>
          )}
        </>
      )}
    </section>
  );
}
function SalesStatus({ query: q }: { query: ReturnType<typeof useSales> }) {
  if (q.error)
    return (
      <p role="alert">
        Sales records unavailable.{" "}
        <button className="b2-link" onClick={() => void q.refetch()}>
          Retry
        </button>
      </p>
    );
  return q.isPending ? <p role="status">Checking sales records…</p> : null;
}

export function CallSales({
  call,
  query: q,
  section,
}: {
  call: string;
  query: ReturnType<typeof useSales>;
  section: "summary" | "details";
}) {
  const c = useWorkspace().service.context!;
  if (q.error || !q.data?.rows) return section === "summary" ? <SalesStatus query={q} /> : null;
  const r = q.data.rows[0];
  if (!r || r.id !== call) return null;
  const incomplete = !r.assigned || !r.timed;
  if (section === "details") {
    return q.data.admin && incomplete ? (
      <section className="sales-panel">
        <SourceForm key={r.id} r={r} org={c.organizationId} />
      </section>
    ) : null;
  }
  return (
    <section className="sales-panel">
      <DealLine row={r} />
      {r.updated && (
        <p className="sale-note">
          CRM updated {date(r.updated)}
          {r.synced ? " · Synced " + date(r.synced) : ""}
          {r.closeDay ? " · Close date " + r.closeDay : ""} · One linked event, 14-day window
        </p>
      )}
      {q.data.admin && !incomplete && (
        <LinkForm key={r.id + ":" + r.link} r={r} org={c.organizationId} />
      )}
    </section>
  );
}

export function SalesEvidence({
  rep,
  days,
  focus,
  report,
  behavior,
  quality = false,
}: {
  rep?: string | null;
  days?: number;
  focus?: string;
  report?: string;
  behavior?: BehaviorKey;
  quality?: boolean;
}) {
  const { service, go } = useWorkspace(),
    c = service.context!;
  const q = useSales(c, { rep, days, focus, report });
  if (q.error || !q.data?.rows) return <SalesStatus query={q} />;
  return (
    <SalesPanel
      data={q.data}
      repairOrg={quality && q.data.admin ? c.organizationId : undefined}
      days={days}
      behavior={behavior}
      mode={quality ? "quality" : focus ? "focus" : report ? "report" : "overview"}
      open={(id) => go("call", undefined, id)}
    />
  );
}
