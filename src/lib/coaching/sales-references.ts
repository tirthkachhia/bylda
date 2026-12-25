import Papa from "papaparse";
import { salesLimits } from "../../../supabase/functions/_shared/coaching/sales-context";

// Only counts grouped by acquisition channel leave this parser. The raw export stays in the browser.
export function summarizeChannels(csv: string) {
  const result = Papa.parse<Record<string, string>>(csv, {
    header: true,
    skipEmptyLines: "greedy",
    transformHeader: (h) =>
      h
        .trim()
        .toLowerCase()
        .replace(/[_ -]+/g, " "),
  });
  const fields = result.meta.fields ?? [];
  const source = fields.find((h) => ["source", "lead source", "channel"].includes(h));
  const outcome = fields.find((h) => ["outcome", "stage", "status", "deal stage"].includes(h));
  if (!source || !outcome || result.errors.length)
    throw new Error(
      "Choose a CSV with lead source and outcome columns. Use won or lost for closed deals.",
    );
  const totals = new Map<string, { won: number; lost: number }>();
  for (const row of result.data) {
    const name = row[source]?.trim().toLowerCase();
    const status = row[outcome]
      ?.trim()
      .toLowerCase()
      .replace(/^closed[ _-]+/, "");
    if (!name || !["won", "lost"].includes(status)) continue;
    if (name.length > 64 || /@|https?:|[\r\n]|\d{5}/i.test(name))
      throw new Error("Use channel names only in the source column. Remove contact details first.");
    const entry = totals.get(name) ?? { won: 0, lost: 0 };
    entry[status as "won" | "lost"]++;
    totals.set(name, entry);
  }
  if (!totals.size) throw new Error("No won or lost deals found. Check your outcome column.");
  if (totals.size > 40) throw new Error("Group the export into 40 or fewer lead sources first.");
  return Array.from(
    totals,
    ([name, { won, lost }]) => `Lead source ${name} — ${won} won, ${lost} lost.`,
  ).join("\n");
}
export async function readReference(file: File, kind: "playbook" | "wins") {
  const csv = kind === "wins" && /\.csv$/i.test(file.name);
  if (!csv && !/\.(txt|md)$/i.test(file.name))
    throw new Error("Choose a plain text or Markdown file.");
  if (file.size > (csv ? 2 * 1024 * 1024 : 64000))
    throw new Error(csv ? "Choose a CSV up to 2 MB." : "Choose a shorter text excerpt.");
  const text = (await file.text()).trim();
  if (!text || text.includes("\0") || text.includes("\ufffd"))
    throw new Error("Choose a nonempty UTF-8 text file.");
  const value = csv ? summarizeChannels(text) : text;
  if (value.length > salesLimits[kind])
    throw new Error(`Use up to ${salesLimits[kind].toLocaleString()} characters.`);
  return value;
}
