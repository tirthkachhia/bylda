import { useEffect, useRef, useState } from "react";
import { useQueryClient, useQuery } from "@tanstack/react-query";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/integrations/supabase/client";
import { coachingManagerPermissionQuery } from "@/lib/queries";
import {
  OUTCOME_COLUMNS,
  OUTCOME_TYPES,
  reviewOutcomeCsv,
  type OutcomePreview,
} from "@/lib/coaching/outcomes";
import { downloadFile, csvText } from "@/lib/download";

// The generated database schema predates the outcome import migration.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;
type RecentCall = {
  id: string;
  started_at: string | null;
  created_at: string;
  duration: number | null;
};
export function OutcomeImport({ callIds }: { callIds?: string[] }) {
  const { currentOrgId, user } = useAuth();
  const permission = useQuery(coachingManagerPermissionQuery(currentOrgId ?? "", user?.id ?? ""));
  if (!user || !currentOrgId) return null;
  if (permission.isError)
    return (
      <p role="alert">
        Could not check manager access.{" "}
        <button type="button" className="underline" onClick={() => void permission.refetch()}>
          Retry
        </button>
      </p>
    );
  if (permission.isPending && permission.fetchStatus !== "idle")
    return <p role="status">Checking manager access…</p>;
  if (!permission.data) return <p role="status">Ask a workspace manager to import outcomes.</p>;
  // Changing user, workspace or permission must discard any pending file.
  return <OutcomeForm key={currentOrgId + ":" + user.id} org={currentOrgId} callIds={callIds} />;
}

function OutcomeForm({ org, callIds }: { org: string; callIds?: string[] }) {
  const idsInView = callIds ? [...new Set(callIds)].slice(0, 500) : undefined;
  const qc = useQueryClient();
  const [preview, setPreview] = useState<OutcomePreview>();
  const [fileName, setFileName] = useState("");
  const [progress, setProgress] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [retry, setRetry] = useState<"check" | "save">();
  const request = useRef<AbortController | null>(null);
  const busy = !!progress;

  useEffect(
    () => () => {
      request.current?.abort();
    },
    [],
  );
  async function run(label: string, work: (signal: AbortSignal) => Promise<void>) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setProgress(label);
    setMessage("");
    setError("");
    try {
      await work(controller.signal);
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setProgress("");
    }
  }
  async function downloadCalls(signal: AbortSignal) {
    try {
      const { data, error } = await db
        .from("calls")
        .select("id,started_at,created_at,duration")
        .eq("organization_id", org)
        .order("created_at", { ascending: false })
        .order("id")
        .limit(500)
        .abortSignal(signal);
      if (signal.aborted) return;
      if (error || !data) throw new Error();
      if (!data.length) {
        setMessage(
          "No saved calls are available. Import a call first, then download this template.",
        );
        return;
      }
      downloadFile(
        "bylda-call-outcomes.csv",
        csvText([
          [...OUTCOME_COLUMNS, "call_time", "duration_seconds"],
          ...data.map((call: RecentCall) => [
            call.id,
            "",
            "",
            "",
            call.started_at ?? call.created_at,
            call.duration,
          ]),
        ]),
      );
      setMessage(
        "Fill in the outcome and date for each call you want to import. Leave the rest blank.",
      );
    } catch {
      if (!signal.aborted)
        setError("Could not download recent calls. Try again or use the blank template.");
    }
  }
  async function checkCalls(batch: OutcomePreview, signal: AbortSignal) {
    const ids = [...new Set(batch.rows.map((row) => row.call_id))];
    const visible = new Set<string>();
    try {
      // Bound the URL length even at the 500-row limit. Only check accessible IDs.
      for (let i = 0; i < ids.length; i += 50) {
        const { data, error } = await db
          .from("calls")
          .select("id")
          .eq("organization_id", org)
          .in("id", ids.slice(i, i + 50))
          .abortSignal(signal);
        if (signal.aborted) return;
        if (error || !data) throw new Error();
        for (const call of data) visible.add(call.id);
      }
      const issues = batch.rows.flatMap((row, i) =>
        visible.has(row.call_id)
          ? []
          : [`Row ${batch.lineNumbers[i]} — check the call ID and your access to this call.`],
      );
      setPreview({ ...batch, issues });
      setRetry(undefined);
    } catch {
      if (signal.aborted) return;
      setPreview(batch);
      setRetry("check");
      setError("Could not check your saved calls. No records were imported.");
    }
  }
  async function read(file: File, signal: AbortSignal) {
    setFileName(file.name);
    setPreview(undefined);
    setRetry(undefined);
    try {
      if (file.size > 1024 * 1024) throw new Error("Choose a CSV up to 1 MB.");
      const text = await file.text();
      if (signal.aborted) return;
      const batch = reviewOutcomeCsv(text);
      if (batch.issues.length) setPreview(batch);
      else await checkCalls(batch, signal);
    } catch (e) {
      if (!signal.aborted)
        setError(e instanceof Error ? e.message : "Could not read this CSV. Choose it again.");
    }
  }
  async function save(signal: AbortSignal) {
    if (!preview?.rows.length || preview.issues.length || retry === "check") return;
    try {
      const { data, error } = await db.rpc("import_coaching_outcomes", {
        p_org: org,
        p_rows: preview.rows,
      });
      if (error || !Number.isInteger(data) || data < 0 || data > preview.rows.length)
        throw new Error();
      void qc.invalidateQueries({ queryKey: ["recorded-outcomes", org] });
      if (signal.aborted) return;
      const skipped = preview.rows.length - data + preview.duplicates;
      setMessage(
        `${data} imported. ${skipped} exact duplicate${skipped === 1 ? "" : "s"} skipped.`,
      );
      setPreview(undefined);
      setFileName("");
      setRetry(undefined);
    } catch {
      if (signal.aborted) return;
      setRetry("save");
      setError(
        "Import could not be confirmed. Check your manager access or retry this file. Exact duplicates will be skipped.",
      );
    }
  }
  return (
    <section className="rounded-xl border p-4 space-y-3 min-w-0">
      {!idsInView && <h2>Import recorded outcomes</h2>}
      <p className="text-sm">
        Match outcomes to saved calls. These records are manager-reported and stay separate from
        verified CRM results.
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="figma-button"
          disabled={busy || idsInView?.length === 0}
          onClick={() =>
            idsInView
              ? downloadFile(
                  "bylda-call-outcomes.csv",
                  csvText([OUTCOME_COLUMNS, ...idsInView.map((id) => [id, "", "", ""])]),
                )
              : void run("Loading recent calls…", downloadCalls)
          }
        >
          {idsInView ? "Template with visible call IDs" : "Template with recent call IDs"}
        </button>
        <button
          type="button"
          className="figma-button"
          disabled={busy}
          onClick={() => downloadFile("outcome-template.csv", csvText([OUTCOME_COLUMNS]))}
        >
          Blank CSV template
        </button>
      </div>
      <p className="text-xs">
        {idsInView
          ? idsInView.length
            ? `The template includes ${idsInView.length} visible call ID${idsInView.length === 1 ? "" : "s"}.`
            : "Import a call or clear your filters to get call IDs."
          : "The recent template includes up to 500 calls with their times and durations."}{" "}
        Fill in the outcome and date. Leave unused rows blank.
      </p>
      <details className="text-xs space-y-2">
        <summary className="cursor-pointer">Column guide and example</summary>
        <p>Keep the Bylda call_id. Set outcome to one of {OUTCOME_TYPES.join(", ")}.</p>
        <p>
          Use a date like 2026-11-02 for occurred_at or include the time zone, for example
          2026-11-02T15:30:00Z. Dates use UTC.
        </p>
        <p>
          Optional source_reference can contain a record number up to 500 characters. Skip personal
          details.
        </p>
      </details>
      <label className="block text-sm">
        Choose an outcome CSV · 1 MB and 500 rows maximum
        <input
          type="file"
          className="block mt-2 max-w-full"
          accept=".csv,text/csv"
          aria-label="Choose outcome CSV"
          disabled={busy}
          onChange={(e) => {
            const file = e.currentTarget.files?.[0];
            e.currentTarget.value = "";
            if (file) void run("Checking file and call IDs…", (signal) => read(file, signal));
          }}
        />
      </label>
      {fileName && <p className="break-all text-xs">{fileName}</p>}
      {preview &&
        !busy &&
        (preview.issues.length ? (
          <div role="alert" className="text-sm">
            <p>Fix these rows and choose the CSV again. Nothing was imported.</p>
            <ul className="max-h-40 overflow-auto">
              {preview.issues.map((issue) => (
                <li key={issue}>{issue}</li>
              ))}
            </ul>
          </div>
        ) : (
          retry !== "check" && (
            <>
              <p className="text-sm" role="status">
                {preview.rows.length} ready to save
                {preview.duplicates > 0 &&
                  ` · ${preview.duplicates} duplicate${preview.duplicates === 1 ? "" : "s"} in file`}
                {preview.unused > 0 &&
                  ` · ${preview.unused} unused row${preview.unused === 1 ? "" : "s"}`}
              </p>
              <div className="max-h-56 overflow-auto">
                <table className="w-full text-left text-xs">
                  <caption className="text-left pb-2">
                    Review before saving. Imports add records and keep earlier outcomes.
                  </caption>
                  <thead>
                    <tr>
                      {["Call ID", "Outcome", "Date and time (UTC)", "Reference"].map((h) => (
                        <th className="p-2" key={h}>
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {preview.rows.map((r, i) => (
                      <tr key={preview.lineNumbers[i]} className="border-t">
                        <td className="p-2 min-w-32 break-all">{r.call_id}</td>
                        <td className="p-2">{r.outcome.replaceAll("_", " ")}</td>
                        <td className="p-2">
                          {r.occurred_at.replace("T", " ").replace(/(\.000)?Z$/, "")}
                        </td>
                        <td className="p-2 max-w-44 break-words">{r.source_reference || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <button
                type="button"
                className="figma-button figma-button-primary mr-2"
                onClick={() => void run("Saving outcomes…", save)}
              >
                {retry === "save"
                  ? "Retry import"
                  : `Save ${preview.rows.length} outcome${preview.rows.length === 1 ? "" : "s"}`}
              </button>
            </>
          )
        ))}
      {preview && retry === "check" && !busy && (
        <button
          type="button"
          className="figma-button mr-2"
          onClick={() => void run("Checking call IDs…", (signal) => checkCalls(preview, signal))}
        >
          Retry call check
        </button>
      )}
      {fileName && !busy && (
        <button
          type="button"
          className="figma-button"
          onClick={() => {
            setPreview(undefined);
            setFileName("");
            setError("");
            setMessage("");
            setRetry(undefined);
          }}
        >
          Clear file
        </button>
      )}
      {(progress || message) && (
        <p role="status" className="text-sm">
          {progress || message}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm">
          {error}
        </p>
      )}
    </section>
  );
}
