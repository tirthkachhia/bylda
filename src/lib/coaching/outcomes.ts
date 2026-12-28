import Papa from "papaparse";
export const OUTCOME_TYPES = [
  "application_completed",
  "approved",
  "placed",
  "declined",
  "cancelled",
  "unknown",
] as const;
export const OUTCOME_COLUMNS = ["call_id", "outcome", "occurred_at", "source_reference"];
export type ImportedOutcome = {
  call_id: string;
  outcome: (typeof OUTCOME_TYPES)[number];
  occurred_at: string;
  source_reference: string;
};
export type OutcomePreview = {
  rows: ImportedOutcome[];
  lineNumbers: number[];
  duplicates: number;
  unused: number;
  issues: string[];
};

function isoDate(value: string) {
  // Date-only values represent midnight UTC. A clock time must specify its zone.
  if (
    !/^\d{4}-\d{2}-\d{2}(?:T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:[01]\d|2[0-3]):?\d\d))?$/i.test(
      value,
    ) ||
    value.startsWith("0000-")
  )
    return;
  const day = value.slice(0, 10);
  const midnight = new Date(day + "T00:00:00Z");
  const date = new Date(value);
  if (
    Number.isFinite(midnight.getTime()) &&
    midnight.toISOString().startsWith(day) &&
    Number.isFinite(date.getTime()) &&
    date.getUTCFullYear() >= 1 &&
    date.getUTCFullYear() <= 9999
  )
    return date.toISOString();
}

export function reviewOutcomeCsv(text: string): OutcomePreview {
  if (text.includes("\0") || text.includes("\uFFFD"))
    throw new Error("Save the CSV with UTF-8 encoding and choose it again.");
  const result = Papa.parse<string[]>(text.replace(/^\uFEFF/, "").trimStart(), {
    delimitersToGuess: [",", ";", "\t"],
  });
  const malformed = result.errors.find((e) => e.code !== "UndetectableDelimiter");
  if (malformed)
    throw new Error(
      "Check the CSV quotes and separators" +
        (malformed.row === undefined ? "." : " near row " + (malformed.row + 1) + "."),
    );
  const [header = [], ...records] = result.data;
  const names = header.map((h) => h.trim().toLowerCase().replace(/\s+/g, "_"));
  if (!OUTCOME_COLUMNS.slice(0, 3).every((h) => names.includes(h)))
    throw new Error("CSV requires call_id, outcome and occurred_at columns.");
  if (new Set(names).size !== names.length || names.includes(""))
    throw new Error("Give each column a unique, non-empty heading.");
  const columns = OUTCOME_COLUMNS.map((h) => names.indexOf(h));
  const preview: OutcomePreview = {
    rows: [],
    lineNumbers: [],
    duplicates: 0,
    unused: 0,
    issues: [],
  };
  const seen = new Set<string>();
  let count = 0;
  for (const [i, record] of records.entries()) {
    if (record.every((cell) => !cell.trim())) continue;
    if (++count > 500)
      throw new Error("Import 1–500 rows per file. Split larger files before importing.");
    const line = i + 2;
    if (record.length !== names.length) {
      preview.issues.push(
        `Row ${line} has ${record.length} columns. Expected ${names.length}. Check for extra commas or missing cells.`,
      );
      continue;
    }
    const [id, status, raw, reference] = columns.map((index) => record[index]?.trim() ?? "");
    // Blank outcome fields in our prefilled call list mean "skip this call".
    const validId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
    if (validId && !status && !raw && !reference) {
      preview.unused++;
      continue;
    }
    const errors: string[] = [];
    const outcome = status.toLowerCase().replace(/[ -]+/g, "_") as ImportedOutcome["outcome"];
    if (!validId) errors.push("invalid call_id");
    if (!OUTCOME_TYPES.includes(outcome)) errors.push("unsupported outcome");
    const occurred_at = isoDate(raw);
    if (!occurred_at) errors.push("use an ISO date or a timestamp with a time zone");
    if (reference.length > 500) errors.push("limit the reference to 500 characters");
    if (errors.length || !occurred_at) {
      preview.issues.push(`Row ${line} — ${errors.join(", ")}.`);
      continue;
    }
    const row = { call_id: id.toLowerCase(), outcome, occurred_at, source_reference: reference };
    const key = JSON.stringify(row);
    if (seen.has(key)) {
      preview.duplicates++;
      continue;
    }
    seen.add(key);
    preview.rows.push(row);
    preview.lineNumbers.push(line);
  }
  if (!count || count === preview.unused)
    throw new Error("Fill in an outcome and date for at least one saved call.");
  return preview;
}

export function parseOutcomeCsv(text: string): ImportedOutcome[] {
  const preview = reviewOutcomeCsv(text);
  if (preview.issues.length) throw new Error(preview.issues[0]);
  return preview.rows;
}
