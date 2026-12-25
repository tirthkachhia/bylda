// Adapter inputs are provider responses read by the existing service-side sync.
// A provider modification time orders snapshots. It is not a close date.
type Salesforce = {
  Id: string;
  IsWon?: boolean;
  IsClosed?: boolean;
  LastModifiedDate?: string;
  CloseDate?: string | null;
};
type HighLevel = { id: string; status?: string; updatedAt?: string; lastStatusChangeAt?: string };
export function salesFacts(records: (Salesforce | HighLevel)[]) {
  return records.flatMap((r) => {
    const sf = "Id" in r;
    const external = sf ? r.Id : r.id;
    const at = sf ? r.LastModifiedDate : r.updatedAt;
    if (!external || !at || !/(?:Z|[+-]\d\d:?\d\d)$/i.test(at) || !Number.isFinite(Date.parse(at)))
      return [];
    const status = sf
      ? r.IsClosed === true && r.IsWon === true
        ? "won"
        : r.IsClosed === true && r.IsWon === false
          ? "lost"
          : r.IsClosed === false && r.IsWon === false
            ? "open"
            : "unknown"
      : ["won", "lost", "open", "abandoned"].includes(r.status ?? "")
        ? r.status
        : "unknown";
    // A closed HighLevel opportunity has a status transition instant.
    // A general edit, or a transition after the snapshot, cannot date a sale.
    const transition = !sf && (status === "won" || status === "lost") ? r.lastStatusChangeAt : null;
    const highLevelDay =
      typeof transition === "string" &&
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})$/.test(transition) &&
      Date.parse(transition) <= Date.parse(at) &&
      new Date(transition.slice(0, 10)).toISOString().slice(0, 10) === transition.slice(0, 10)
        ? new Date(transition).toISOString().slice(0, 10)
        : null;
    const closed =
      sf && r.IsClosed && r.CloseDate && /^\d{4}-\d\d-\d\d$/.test(r.CloseDate)
        ? r.CloseDate
        : highLevelDay;
    return [{ external, at: new Date(at).toISOString(), status, closed }];
  });
}
export function unambiguousLeads(rows: { id: string; external_data: unknown }[]) {
  const unique = new Map<string, string | null>();
  for (const row of rows) {
    const payload = row.external_data as { contact_id?: unknown; contactId?: unknown } | null;
    const contact = payload?.contact_id ?? payload?.contactId;
    if (typeof contact !== "string" || !contact) continue;
    unique.set(contact, unique.has(contact) && unique.get(contact) !== row.id ? null : row.id);
  }
  return unique;
}

// Shared CRM ingestion keeps raw provider properties. Do not classify from
// user-facing stage labels (a custom "Won back" label may be an open deal).
export function snapshotFacts(
  provider: string,
  deals: { externalId: string; payload: Record<string, unknown> }[],
) {
  if (!["salesforce", "gohighlevel", "close_io"].includes(provider)) return [];
  return deals.flatMap(({ externalId, payload: p }) => {
    const rawId = provider === "salesforce" ? p.Id : p.id;
    if (rawId !== externalId) return [];
    if (provider === "salesforce") return salesFacts([{ ...p, Id: externalId }]);
    const modified = provider === "close_io" ? p.date_updated : p.updatedAt;
    const state = provider === "close_io" ? p.status_type : p.status;
    return salesFacts([
      {
        id: externalId,
        status:
          typeof state === "string"
            ? provider === "close_io" && state === "active"
              ? "open"
              : state
            : undefined,
        lastStatusChangeAt:
          provider === "gohighlevel" && typeof p.lastStatusChangeAt === "string"
            ? p.lastStatusChangeAt
            : undefined,
        updatedAt: typeof modified === "string" ? modified : undefined,
      },
    ]);
  });
}
