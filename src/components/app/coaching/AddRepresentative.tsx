import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { createRep } from "@/lib/queries";
import type { Rep } from "@/lib/coaching/types";

/** A recording identity can exist before its owner is invited to sign in. */
export function AddRepresentative({
  organizationId,
  userId,
  onCreated,
}: {
  organizationId: string;
  userId: string;
  onCreated?: (rep: Rep) => void;
}) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false),
    [name, setName] = useState("");
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const submitting = useRef(false);
  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (submitting.current || !name.trim()) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      const rep = await createRep(organizationId, userId, name.trim());
      await qc.invalidateQueries({ queryKey: ["reps", organizationId] });
      setName("");
      setOpen(false);
      onCreated?.(rep);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Representative could not be added.");
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }
  return (
    <section aria-label="Add representative" className="space-y-3">
      {!open ? (
        <button className="figma-button" onClick={() => setOpen(true)}>
          Add representative
        </button>
      ) : (
        <form onSubmit={(event) => void save(event)} className="space-y-3 rounded-xl border p-4">
          <label className="figma-field">
            Representative name
            <input
              autoFocus
              required
              maxLength={120}
              value={name}
              disabled={busy}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <p className="text-xs">
            Create a profile to assign recordings, analysis and reports. Invite them to sign in
            separately in Teams.
          </p>
          {error && (
            <p role="alert" className="text-xs text-red-700">
              {error}
            </p>
          )}
          <div className="flex gap-2">
            <button className="figma-button" disabled={busy || !name.trim()}>
              {busy ? "Adding…" : "Save representative"}
            </button>
            <button
              type="button"
              className="figma-button"
              disabled={busy}
              onClick={() => {
                setOpen(false);
                setError("");
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
