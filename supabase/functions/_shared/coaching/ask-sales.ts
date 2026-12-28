export const saleLabels = {
  won: "Won",
  lost: "Lost",
  open: "Open",
  abandoned: "Abandoned",
  unknown: "Unknown",
  unlinked: "Unlinked",
  check: "Check link",
};
export const meetingLabels = {
  held: "Held",
  no_show: "No-show",
  cancelled: "Cancelled",
  outside: "Outside 14 days",
  pending: "Pending",
  unknown: "Unconfirmed",
  unlinked: "Unlinked",
};
export const providerLabels = {
  gohighlevel: "GoHighLevel",
  salesforce: "Salesforce",
  close_io: "Close",
};

export type SalesAnswerRow = {
  id: string;
  at: string;
  provider: keyof typeof providerLabels | null;
  updated: string | null;
  sale: keyof typeof saleLabels;
  meeting: keyof typeof meetingLabels;
  excluded: boolean;
  assigned: boolean;
  timed: boolean;
};
export function asksForRevenue(q: string) {
  return (
    /\b(?:revenue|sales amount|deal value|bookings? value|closed revenue)\b/i.test(q) &&
    !/\b(?:buyer|prospect|customer|client|discuss\w*|mention\w*|say|said|ask(?:ed)?|quote\w*|objection\w*|target|goal|potential|projected)\b/i.test(
      q,
    )
  );
}
export function salesQuestion(q: string) {
  return (
    !/\b(?:assign|send|schedule|publish|create|edit|delete|update|export)\b/i.test(q) &&
    (asksForRevenue(q) ||
      /\b(?:crm (?:result|outcome|status|deal)s?|sales (?:result|outcome)s?|deals? (?:did [\p{L}'-]+(?: [\p{L}'-]+)? )?(?:won|lost|closed|win|lose)|(?:win|won|lose|lost|closed|open) (?:the |this |these |that |any |a )?(?:deals?|sales?|opportunit(?:y|ies))|win rate|meetings? (?:were |actually )?(?:held|happen|take place)|held meetings?|close rate|closed[- ]won|conversion rate|did (?:this|we|it|they) (?:close|convert|win))\b/iu.test(
        q,
      ))
  );
}
export function salesAnswer(data: { rows: SalesAnswerRow[] }, scope: "call" | "report" | "period") {
  const { deals, totals: s } = salesTotals(data.rows);
  const prefix =
    scope === "report" ? "Report calls" : scope === "call" ? "This call" : "Last 60 days";
  if (!s.linked)
    return (
      prefix + " · No confirmed CRM link. A transcript or rep disposition cannot verify a sale."
    );
  if (scope === "call") {
    const row = deals[0];
    return (
      providerLabels[row.provider!] +
      " · " +
      saleLabels[row.sale] +
      ". Meeting within 14 days: " +
      meetingLabels[row.meeting].toLowerCase() +
      ". CRM updated " +
      row.updated!.slice(0, 10) +
      "."
    );
  }
  return (
    prefix +
    " · " +
    s.linked +
    " linked deals across " +
    s.calls +
    " calls. " +
    s.won +
    " won, " +
    s.lost +
    " lost, " +
    s.open +
    " open, " +
    s.abandoned +
    " abandoned and " +
    s.unknown +
    " unknown. " +
    s.held +
    " meetings confirmed held within 14 days. " +
    (s.closed >= 15
      ? "Win rate among won and lost deals only is " + Math.round((s.won / s.closed) * 100) + "%."
      : "Too few closed deals for a rate.")
  );
}

export function salesTotals<T extends SalesAnswerRow>(rows: T[]) {
  const calls = rows.filter((r) => !r.excluded);
  const deals = calls.filter(
    (r) =>
      r.assigned && r.timed && r.provider && r.updated && !["check", "unlinked"].includes(r.sale),
  );
  const count = (status: SalesAnswerRow["sale"]) => deals.filter((r) => r.sale === status).length;
  const won = count("won"),
    lost = count("lost");
  const s = {
    calls: calls.length,
    linked: deals.length,
    won,
    lost,
    closed: won + lost,
    open: count("open"),
    abandoned: count("abandoned"),
    unknown: count("unknown"),
    held: deals.filter((r) => r.meeting === "held").length,
  };
  return { calls, deals, totals: s };
}
