import { Publication } from "./Publication";
import { useState } from "react";
import type { ReportSnapshot } from "@/lib/bylda-v2/types";
import { useWorkspace } from "./context";
import { Action, Empty, Field, Go, Modal, Notice, Section } from "./primitives";
export function Reports() {
  const { data, role, personalId, go, notify, location } = useWorkspace(),
    [type, setType] = useState("all"),
    [generate, setGenerate] = useState(location.view === "generate"),
    [schedule, setSchedule] = useState(
      ["schedule", "settings", "delivery"].includes(location.view ?? ""),
    );
  const reports = data.reports.filter(
    (r) =>
      (role === "manager" || (r.scope === "personal" && r.ownerId === personalId)) &&
      (type === "all" || r.scope === type),
  );
  return (
    <>
      <div className="b2-toolbar">
        <Field label="Report type">
          <select value={type} onChange={(e) => setType(e.target.value)}>
            <option value="all">All publications</option>
            <option value="personal">Personal</option>
            {role === "manager" && (
              <>
                <option value="team">Team</option>
                <option value="manager">Manager</option>
              </>
            )}
          </select>
        </Field>
        <span className="b2-spacer" />
        <Action onClick={() => setSchedule(true)}>Schedules</Action>
        <Action primary onClick={() => setGenerate(true)}>
          Generate report
        </Action>
      </div>
      <p className="b2-meta">NOVEMBER 2026 / REPORT PUBLICATIONS</p>
      {!reports.length ? (
        <Empty title="No report snapshots available" />
      ) : (
        <div className="b2-report-archive">
          {reports.map((r) => (
            <article key={r.id} className="b2-archive-row">
              <div className="b2-document-thumbnail" aria-hidden="true">
                <strong>Bylda</strong>
                <span>{r.scope === "personal" ? "WEEK" : "REPORT"}</span>
                <i />
                <i />
                <i />
                <i />
              </div>
              <div>
                <p className="b2-meta">
                  {r.period.start} – {r.period.end}
                </p>
                <h2>{r.title}</h2>
                <p className="b2-meta">
                  {r.audience ?? "Authorized publication"}
                  {r.calls !== null ? ` · ${r.calls} calls` : ""}
                </p>
              </div>
              <div className="b2-archive-finding">
                <p className="b2-meta">HEADLINE FINDING</p>
                <h3 className="b2-editorial">{r.headline}</h3>
              </div>
              <div>
                <small>{r.available ? "Read" : "Snapshot unavailable"}</small>
                {r.available ? (
                  <Go area="report" id={r.id}>
                    Read report
                  </Go>
                ) : (
                  <button
                    className="b2-link"
                    onClick={() =>
                      notify(
                        "This publication has no stored snapshot in the supplied design. Preview unavailable.",
                      )
                    }
                  >
                    Preview unavailable
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
      <Modal
        title="Generate a report"
        description="Generation must produce a dated, immutable snapshot with authorized evidence."
        open={generate}
        onClose={() => setGenerate(false)}
      >
        <Field label="Period">
          <select>
            <option>Last complete week</option>
            <option>Last complete month</option>
            <option>Custom period</option>
          </select>
        </Field>
        <Field label="Scope">
          <select>
            <option>My authorized evidence</option>
            {role === "manager" && <option>Team intelligence</option>}
          </select>
        </Field>
        <Notice>
          Report generation is awaiting integration. Existing snapshots remain readable; no report
          was generated.
        </Notice>
        <Action onClick={() => setGenerate(false)}>Return to archive</Action>
      </Modal>
      <DeliveryDialog open={schedule} onClose={() => setSchedule(false)} />
    </>
  );
}
export function ReportReader() {
  const { data, location, role, personalId, go } = useWorkspace(),
    [format, setFormat] = useState<"reader" | "email" | "print">(
      location.view === "email" ? "email" : location.view === "print" ? "print" : "reader",
    ),
    [action, setAction] = useState<"share" | "export" | "schedule" | null>(
      location.view === "share" ? "share" : location.view === "export" ? "export" : null,
    ),
    [shareReviewed, setShareReviewed] = useState(false);
  const report = data.reports.find((r) => r.id === location.id);
  if (!report || !report.available)
    return (
      <Empty title="Report snapshot unavailable" action={<Go area="reports">Back to archive</Go>} />
    );
  if (role !== "manager" && (report.scope !== "personal" || report.ownerId !== personalId))
    return <Empty title="This report is restricted" action={<Go area="reports">My reports</Go>} />;
  return (
    <>
      <div className="b2-toolbar b2-no-print">
        <Go area="reports">Reports</Go>
        <h1>{report.title}</h1>
        <span className="b2-spacer" />
        <select
          aria-label="Report presentation"
          value={format}
          onChange={(e) => setFormat(e.target.value as typeof format)}
        >
          <option value="reader">Report reader</option>
          <option value="email">Email briefing</option>
          <option value="print">Print layout</option>
        </select>
        <Action onClick={() => setAction("share")}>Share</Action>
        <Action onClick={() => setAction("export")}>Export</Action>
        <Action onClick={() => setAction("schedule")}>Schedule</Action>
      </div>
      <div className={`b2-report-layout b2-format-${format}`}>
        {format === "reader" && (
          <nav className="b2-report-contents b2-no-print" aria-label="Report contents">
            <p className="b2-meta">IN THIS REPORT</p>
            <a href="#report-executive">Executive intelligence</a>
            {report.chapters.map((c, i) => (
              <a href={`#chapter-${c.id}`} key={c.id}>
                <span className="b2-count">0{i + 1}</span> {c.title}
              </a>
            ))}
            <a href="#report-limitations">Coverage and limits</a>
            <Notice>Adaptive depth: include only findings the reporting period supports.</Notice>
          </nav>
        )}
        <Publication report={report} format={format} summary={location.view === "summary"} />
        {format === "reader" && (
          <aside className="b2-inspector b2-no-print">
            <p className="b2-meta">ILLUSTRATIVE SNAPSHOT</p>
            <p className="b2-count">
              {report.id} · v{report.version}
            </p>
            <Section title="Report snapshot">
              <p>
                Dated content for archive, email and print. New analysis belongs in a later version.
              </p>
            </Section>
            <Go area="development">Open development objective</Go>
          </aside>
        )}
      </div>
      {action === "schedule" ? (
        <DeliveryDialog open onClose={() => setAction(null)} report={report} />
      ) : (
        <Modal
          title={action === "share" ? "Share report" : "Export report"}
          description="The same stored snapshot is used in every presentation."
          open={action !== null}
          onClose={() => setAction(null)}
        >
          {action === "share" ? (
            <>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setShareReviewed(true);
                }}
              >
                <Field label="Recipient email">
                  <input
                    type="email"
                    required
                    placeholder="person@example.com"
                    onChange={() => setShareReviewed(false)}
                  />
                </Field>
                <p className="b2-meta">
                  Snapshot {report.id} · v{report.version} · {report.period.label}
                </p>
                <Field label="Evidence access">
                  <select>
                    <option>Summary only · source permissions remain separate</option>
                  </select>
                </Field>
                <Action type="submit">Review share draft</Action>
              </form>
              <Notice>
                {shareReviewed ? "Share draft reviewed locally. " : ""}
                Server authorization and share-link generation are not connected. No link was
                created or email sent.
              </Notice>
            </>
          ) : (
            <>
              <p>Print this exact snapshot using your browser’s print dialog.</p>
              <Action
                primary
                onClick={() => {
                  setFormat("print");
                  setAction(null);
                  window.setTimeout(() => window.print(), 100);
                }}
              >
                Open print dialog
              </Action>
              <Notice>
                Server PDF generation remains a backend dependency. Browser print uses the local
                snapshot.
              </Notice>
            </>
          )}
          <Action onClick={() => setAction(null)}>Close</Action>
        </Modal>
      )}
    </>
  );
}
export function DeliveryDialog({
  open,
  onClose,
  report,
}: {
  open: boolean;
  onClose: () => void;
  report?: ReportSnapshot;
}) {
  const { service } = useWorkspace(),
    [day, setDay] = useState("Monday"),
    [at, setAt] = useState("08:00"),
    [zone, setZone] = useState("America/New_York"),
    [saved, setSaved] = useState(false);
  return (
    <Modal
      title="Report delivery"
      description="Default: Monday at 8:00 AM in the workspace time zone."
      open={open}
      onClose={onClose}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setSaved(true);
        }}
      >
        <Field label="Day">
          <select value={day} onChange={(e) => setDay(e.target.value)}>
            {["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"].map(
              (d) => (
                <option key={d}>{d}</option>
              ),
            )}
          </select>
        </Field>
        <Field label="Time">
          <input type="time" required value={at} onChange={(e) => setAt(e.target.value)} />
        </Field>
        <Field label="Workspace time zone">
          <select value={zone} onChange={(e) => setZone(e.target.value)}>
            {[
              "America/New_York",
              "America/Chicago",
              "America/Los_Angeles",
              "Europe/London",
              "Etc/UTC",
            ].map((z) => (
              <option key={z}>{z}</option>
            ))}
          </select>
        </Field>
        <Field label="Recipients">
          <input type="email" placeholder="recipient@example.com" required />
        </Field>
        {report && <p className="b2-meta">Source snapshot: {report.id}</p>}
        <Notice>
          {saved
            ? `Draft only: ${day} ${at} ${zone}. No schedule was saved or email sent.`
            : "Delivery and recurring snapshot generation require backend integration."}
        </Notice>
        <Action type="submit" primary>
          Review delivery draft
        </Action>
      </form>
    </Modal>
  );
}
