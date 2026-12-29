import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { createRep, repsQuery } from "@/lib/queries";

const NEW_REP = "__new__";

const control =
  "h-10 rounded-by-control border border-by-border-strong bg-by-surface-raised px-3 text-[12px] font-semibold text-by-text-primary shadow-none focus:ring-2 focus:ring-by-focus-ring focus:ring-offset-0";

/**
 * Pick an existing rep or create a new one by name. Controlled: the parent owns
 * the selected rep id; this component only keeps the transient "new rep" form.
 */
export function RepPicker({
  organizationId,
  userId,
  value,
  onChange,
}: {
  organizationId: string;
  userId: string;
  value: string | null;
  onChange: (repId: string | null) => void;
}) {
  const qc = useQueryClient();
  const repsQ = useQuery({ ...repsQuery(organizationId), enabled: !!organizationId });
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  async function add() {
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      const rep = await createRep(organizationId, userId, name);
      await qc.invalidateQueries({ queryKey: ["reps", organizationId] });
      onChange(rep.id);
      setCreating(false);
      setName("");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not create rep");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-2">
      {repsQ.error && (
        <p role="alert" className="text-xs text-red-700">
          Reps could not load.{" "}
          <button type="button" onClick={() => void repsQ.refetch()} className="underline">
            Retry
          </button>
        </p>
      )}
      <select
        aria-label="Rep"
        className={control + " w-full min-w-0"}
        disabled={repsQ.isPending || !!repsQ.error}
        value={creating ? NEW_REP : (value ?? "")}
        onChange={(event) => {
          const next = event.currentTarget.value;
          if (next === NEW_REP) {
            setCreating(true);
            onChange(null);
          } else {
            setCreating(false);
            onChange(next || null);
          }
        }}
      >
        <option value="" disabled>
          {repsQ.isPending ? "Loading reps…" : "Choose a rep"}
        </option>
        {(repsQ.data ?? []).map((rep) => (
          <option key={rep.id} value={rep.id}>
            {rep.name}
          </option>
        ))}
        <option value={NEW_REP}>+ New rep…</option>
      </select>
      {creating && (
        <div className="flex gap-2">
          <input
            aria-label="New rep name"
            className={`${control} w-full font-normal outline-none`}
            placeholder="Rep name"
            value={name}
            maxLength={120}
            disabled={busy}
            autoFocus
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                void add();
              }
            }}
          />
          <button
            type="button"
            disabled={busy || !name.trim()}
            onClick={() => void add()}
            className="h-10 shrink-0 rounded-by-control bg-by-surface-control-dark px-4 text-[11px] font-semibold text-white disabled:opacity-50"
          >
            {busy ? "Adding…" : "Add"}
          </button>
        </div>
      )}
    </div>
  );
}
