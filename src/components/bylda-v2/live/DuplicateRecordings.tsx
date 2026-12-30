import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { salesDb } from "@/lib/bylda-v2/sales-service";
import { useWorkspace } from "../context";
import { Action, Go, Modal } from "../primitives";
import { QueryState } from "./QueryState";

type Duplicate = {
  id: string;
  counted_id: string;
  uploaded_at: string;
  rep_name: string | null;
  counted_rep: string | null;
  summary: string | null;
};
const shortId = (id: string) => "#" + id.slice(-6).toUpperCase();

export function DuplicateRecordings() {
  const { service } = useWorkspace();
  const { organizationId, userId } = service.context!;
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const q = useQuery({
    queryKey: ["duplicate-recordings", organizationId, userId],
    gcTime: 0,
    staleTime: 0,
    queryFn: async ({ signal }) => {
      const { data, error } = await salesDb()
        .rpc("coaching_duplicate_reviews", { p_org: organizationId })
        .abortSignal(signal);
      if (error || !Array.isArray(data)) throw new Error("Duplicate uploads could not be checked.");
      return data as Duplicate[];
    },
  });
  if (!open && !q.data?.length && !q.isError) return null;
  return (
    <>
      <Action ref={trigger} onClick={() => setOpen(true)}>
        Duplicate uploads{q.data?.length ? " (" + q.data.length + ")" : ""}
      </Action>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        returnFocus={trigger}
        title="Duplicate uploads"
        description="These copies are kept for review across all dates. Only the linked recording counts toward metrics and reports."
      >
        <QueryState pending={q.isPending} error={q.error} retry={q.refetch}>
          {!q.data?.length && <p>No duplicate uploads.</p>}
          {q.data?.map((row) => (
            <details key={row.id} className="border-b py-2">
              <summary className="cursor-pointer">
                {row.rep_name || "Unassigned"} · {shortId(row.id)} ·{" "}
                {new Date(row.uploaded_at).toLocaleDateString()}
              </summary>
              <p className="my-2">{row.summary?.trim() || "No summary was saved for this copy."}</p>
              <Go area="call" id={row.counted_id}>
                Open counted call {shortId(row.counted_id)} · {row.counted_rep || "Unassigned"}
              </Go>
            </details>
          ))}
        </QueryState>
      </Modal>
    </>
  );
}
