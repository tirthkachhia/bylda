import Papa from "papaparse";
import { originalTime } from "./original-time";

export type MissingTime = { id: string; filename: string | null; created_at: string };
export type TimeMatch = { id: string; suffix: string; time: string };

function timestamp(value: string) {
  // Accept ISO 8601 or a provider's RFC 2822 timestamp. Check the calendar date
  // before normalizing, since Date.parse silently rolls impossible dates over.
  const r =
    /^(?:(Sun|Mon|Tue|Wed|Thu|Fri|Sat), )?(\d{1,2}) ([A-Za-z]{3}) (\d{4}) (\d\d:\d\d:\d\d) (GMT|UTC|[+-]\d{4})$/.exec(
      value,
    );
  if (!r)
    return originalTime(
      value
        .replace(" ", "T")
        .replace(/ ?(?:UTC|GMT)$/, "Z")
        .replace(/ (?=[+-]\d{2}:?\d{2}$)/, ""),
      true,
    );
  const month = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ").indexOf(r[3]) + 1;
  const date = r[4] + "-" + String(month).padStart(2, "0") + "-" + r[2].padStart(2, "0");
  if (r[1] && new Date(date + "T00:00:00Z").toUTCString().slice(0, 3) !== r[1])
    throw new Error("Check the date.");
  return originalTime(date + "T" + r[5] + (/^(UTC|GMT)$/.test(r[6]) ? "Z" : r[6]), true);
}

export function matchCallLog(text: string, records: MissingTime[]) {
  const parsed = Papa.parse<string[]>(text, { delimiter: ",", skipEmptyLines: "greedy" });
  const [header, ...rows] = parsed.data;
  const names = header?.map((v) => v.trim().toLowerCase().replace(/[ _-]/g, "")) ?? [];
  const find = (...fields: string[]) => names.flatMap((v, i) => (fields.includes(v) ? [i] : []));
  const key = find("callsid", "sid"),
    time = find("starttime", "startedat");
  if (
    parsed.errors.length ||
    !rows.length ||
    rows.length > 10000 ||
    key.length !== 1 ||
    time.length !== 1 ||
    rows.some((r) => r.length !== names.length)
  )
    throw new Error("Use a CSV with Call SID and Start Time columns, up to 10,000 rows.");
  const ids = new Map<string, string | null>();
  for (const row of rows) {
    const sid = row[key[0]].trim().toLowerCase();
    if (!/^ca[0-9a-f]{32}$/.test(sid)) continue;
    ids.set(sid, ids.has(sid) ? null : row[time[0]].trim());
  }
  const calls = new Map<string, MissingTime | null>();
  for (const record of records) {
    const sid = /^(ca[0-9a-f]{32})\.(?:mp3|wav|m4a|mp4|ogg|flac|webm|txt)$/i
      .exec(record.filename ?? "")?.[1]
      .toLowerCase();
    if (sid) calls.set(sid, calls.has(sid) ? null : record);
  }
  const matches: TimeMatch[] = [];
  for (const [sid, record] of calls) {
    const raw = ids.get(sid);
    if (!record || !raw) continue;
    try {
      const time = timestamp(raw);
      const imported = Date.parse(record.created_at);
      if (Number.isFinite(imported) && Date.parse(time) <= imported)
        matches.push({ id: record.id, suffix: sid.slice(-8), time });
    } catch {
      /* A malformed or unzoned row cannot establish chronology. */
    }
  }
  return matches;
}
