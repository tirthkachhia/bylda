import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { createRep } from "@/lib/queries";

type CreatedRep = Awaited<ReturnType<typeof createRep>>;

/** Profiles are for recordings. Login invitations are a separate, explicit action. */
export function AddRepresentative({
  organizationId,
  userId,
  onCreated,
  onCancel,
  onSaved,
}: {
  organizationId: string;
  userId: string;
  onCreated?: (rep: CreatedRep) => void;
  /** In a dialog, open directly on the name field and close the parent on cancel. */
  onCancel?: () => void;
  onSaved?: (rep: CreatedRep) => void;
}) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(!!onCancel);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const submitting = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (open && !busy) input.current?.focus();
  }, [open, busy]);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current || !name.trim()) return;
    const another =
      (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "another";
    submitting.current = true;
    setBusy(true);
    setError("");
    setSaved("");
    try {
      const rep = await createRep(organizationId, userId, name.trim());
      await qc.invalidateQueries({ queryKey: ["reps", organizationId] });
      setName("");
      setSaved(`${rep.name} added. You can assign recordings now.`);
      onSaved?.(rep);
      if (!another) {
        setOpen(false);
        onCreated?.(rep);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Check your connection and try again.");
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }
  return (
    <section aria-label="Add representative" className="b2-add-rep">
      {!open ? (
        <button
          type="button"
          className="b2-button"
          onClick={() => {
            setOpen(true);
            setSaved("");
          }}
        >
          Add representative
        </button>
      ) : (
        <form onSubmit={(event) => void save(event)}>
          <label className="b2-field">
            Representative name
            <input
              ref={input}
              required
              maxLength={120}
              placeholder="Full name"
              autoComplete="off"
              value={name}
              disabled={busy}
              onChange={(event) => {
                setName(event.target.value);
                setError("");
              }}
            />
          </label>
          {!onCancel && (
            <p>Add as many recording profiles as you need. No invitation will be sent.</p>
          )}
          {error && (
            <p role="alert" className="text-red-700">
              {error}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="submit" className="b2-button b2-primary" disabled={busy || !name.trim()}>
              {busy ? "Adding…" : "Save representative"}
            </button>
            <button
              type="submit"
              value="another"
              className="b2-button"
              disabled={busy || !name.trim()}
            >
              Save and add another
            </button>
            <button
              type="button"
              className="b2-button"
              disabled={busy}
              onClick={() => {
                setOpen(false);
                setName("");
                setError("");
                onCancel?.();
              }}
            >
              {saved && !name ? "Done" : "Cancel"}
            </button>
          </div>
        </form>
      )}
      {saved && <p role="status">{saved}</p>}
    </section>
  );
}
