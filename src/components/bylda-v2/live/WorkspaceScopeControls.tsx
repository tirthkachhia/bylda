import { useState } from "react";
import { Modal } from "../primitives";
import { AddRepresentative } from "@/components/app/coaching/AddRepresentative";
import { useQuery } from "@tanstack/react-query";
import { repsQuery } from "@/lib/queries";
import { useWorkspace } from "../context";

export function WorkspaceScopeControls() {
  const { service, sourceFilter } = useWorkspace(),
    c = service.context;
  if (!sourceFilter) return null;
  return (
    <div className="b2-scope-controls">
      <select
        aria-label="Workspace source period"
        value={sourceFilter.days}
        onChange={(event) => sourceFilter.setDays(Number(event.target.value))}
      >
        {[30, 60, 90].map((days) => (
          <option key={days} value={days}>
            Last {days} days
          </option>
        ))}
      </select>
      {c?.manager && <RepresentativeFilter label="Workspace representative" />}
    </div>
  );
}

export function RepresentativeFilter({ label }: { label: string }) {
  const { service, sourceFilter } = useWorkspace();
  const c = service.context!;
  const reps = useQuery({ ...repsQuery(c.organizationId), enabled: c.manager });
  const [adding, setAdding] = useState(false);
  if (!c.manager || !sourceFilter) return null;
  return (
    <>
      <select
        aria-label={label}
        disabled={reps.isPending || !!reps.error}
        value={sourceFilter.repId ?? ""}
        onChange={(event) => {
          const value = event.target.value;
          if (value === "add-rep") setAdding(true);
          else sourceFilter.setRepId(value || null);
        }}
      >
        <option value="">
          {reps.error ? "Representatives unavailable" : "All representatives"}
        </option>
        <option value="add-rep">+ Add recording profile…</option>
        {reps.data?.map((rep) => (
          <option key={rep.id} value={rep.id}>
            {rep.name}
          </option>
        ))}
      </select>
      {reps.error && (
        <button type="button" className="b2-link" onClick={() => void reps.refetch()}>
          Retry representatives
        </button>
      )}
      <Modal
        title="Add representative"
        description="Add as many recording profiles as you need. No invitation will be sent."
        open={adding}
        onClose={() => setAdding(false)}
      >
        <AddRepresentative
          organizationId={c.organizationId}
          userId={c.userId}
          onCancel={() => setAdding(false)}
          onCreated={(rep) => {
            setAdding(false);
            sourceFilter.setRepId(rep.id);
          }}
        />
      </Modal>
    </>
  );
}
