import type { GuidelineTrend, RepReport, RepReportRow, ReportCitation } from "./types";

export type ReportPeriod = "daily" | "weekly";
export type SavedReport = Pick<
  RepReportRow,
  | "id"
  | "rep_id"
  | "period_start"
  | "period_end"
  | "call_count"
  | "status"
  | "report"
  | "created_at"
> &
  Pick<RepReportRow, "adherence">;

function daysBetween(start: string, end: string) {
  return (Date.parse(end + "T00:00:00Z") - Date.parse(start + "T00:00:00Z")) / 86_400_000;
}

export function reportPeriod(row: SavedReport): ReportPeriod | undefined {
  const days = daysBetween(row.period_start, row.period_end);
  if (days === 1) return "daily";
  if (days === 7) return "weekly";
}

export function savedPeriod(row: SavedReport) {
  return row.period_start + " – " + row.period_end;
}

function validCitation(c: ReportCitation) {
  return (
    !!c &&
    typeof c.call_id === "string" &&
    c.call_id.length > 0 &&
    Number.isInteger(c.exchange_index) &&
    [c.at, c.situation, c.reason, c.buyer_reply, c.why_it_matters, c.what_to_say_instead].every(
      (value) => value == null || typeof value === "string",
    ) &&
    typeof c.rep_text === "string" &&
    (c.customer_text == null || typeof c.customer_text === "string") &&
    (!c.canonical_source ||
      (typeof c.canonical_source.run_id === "string" &&
        typeof c.canonical_source.event_id === "string" &&
        Number.isInteger(c.canonical_source.turn_id) &&
        c.canonical_source.turn_id >= 0)) &&
    (!c.behavior_source ||
      (typeof c.behavior_source.run_id === "string" &&
        typeof c.behavior_source.event_id === "string" &&
        Number.isInteger(c.behavior_source.turn_id) &&
        c.behavior_source.turn_id >= 0))
  );
}
export function readablePublication(report: RepReport | null): report is RepReport {
  if (
    !report ||
    typeof report.headline !== "string" ||
    (report.recheck != null && typeof report.recheck !== "string") ||
    (report.coverage_note != null && typeof report.coverage_note !== "string") ||
    (report.call_reviews != null &&
      (!Array.isArray(report.call_reviews) ||
        !report.call_reviews.every(
          (r) =>
            r &&
            typeof r.call_id === "string" &&
            (r.occurred_at == null || typeof r.occurred_at === "string") &&
            Array.isArray(r.skills) &&
            r.skills.every(
              (s) =>
                s &&
                typeof s.label === "string" &&
                typeof s.practice === "string" &&
                Number.isInteger(s.observed) &&
                Number.isInteger(s.eligible) &&
                s.observed >= 0 &&
                s.observed <= s.eligible &&
                s.eligible > 0 &&
                typeof s.example_observed === "boolean" &&
                validCitation(s.example) &&
                !!s.example.canonical_source &&
                s.example.call_id === r.call_id,
            ),
        ))) ||
    !Array.isArray(report.patterns) ||
    !report.drill ||
    typeof report.drill.focus !== "string" ||
    typeof report.drill.line_to_practice !== "string"
  )
    return false;
  const validFinding = (item: NonNullable<RepReport["strength"]>) =>
    !!item &&
    typeof item.title === "string" &&
    typeof item.what_happened === "string" &&
    Array.isArray(item.cited) &&
    item.cited.every(validCitation);
  return (
    (report.strength == null || validFinding(report.strength)) &&
    report.patterns.every(
      (p) =>
        validFinding(p) &&
        (p.guideline == null || typeof p.guideline === "string") &&
        (p.say_instead == null || typeof p.say_instead === "string"),
    )
  );
}

export function completedReport(row: SavedReport) {
  return row.status === "completed" && readablePublication(row.report);
}

export function latestCompletedReport(rows: SavedReport[]) {
  return rows.filter(completedReport).reduce<SavedReport | undefined>((best, row) => {
    if (
      !best ||
      row.period_end > best.period_end ||
      (row.period_end === best.period_end && row.created_at > best.created_at)
    )
      return row;
    return best;
  }, undefined);
}

export function weeklyTeamReports(rows: SavedReport[], period: string) {
  const byRep = new Map<string, SavedReport>();
  for (const row of rows) {
    if (reportPeriod(row) !== "weekly" || savedPeriod(row) !== period || !completedReport(row))
      continue;
    const previous = byRep.get(row.rep_id);
    if (!previous || row.created_at > previous.created_at) byRep.set(row.rep_id, row);
  }
  return [...byRep.values()];
}

export function comparableTrends(row: SavedReport): GuidelineTrend[] {
  const since = row.report?.since_last;
  const previous = since?.previous_period;
  if (
    since?.limitation ||
    !previous ||
    (since.moved != null && !Array.isArray(since.moved)) ||
    previous.end > row.period_start ||
    daysBetween(previous.start, previous.end) !== daysBetween(row.period_start, row.period_end)
  )
    return [];
  return [...(since.moved ?? []), ...(since.drill ? [since.drill] : [])].filter(
    (trend) =>
      typeof trend?.title === "string" &&
      trend.change !== null &&
      Number.isFinite(trend.change) &&
      trend.current?.judged >= 2 &&
      trend.previous?.judged >= 2,
  );
}
