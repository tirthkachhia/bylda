import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { UserPlus } from "lucide-react";
import { ManagerAgents } from "@/components/app/coaching/ManagerAgents";
import { teamsQuery } from "@/lib/coaching/workspace";
import { Action, Modal } from "../primitives";
import { QueryState } from "./QueryState";

export function InviteRep({
  organizationId,
  managerId,
}: {
  organizationId: string;
  managerId: string;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <>
      <Action ref={trigger} primary onClick={() => setOpen(true)}>
        <UserPlus size={16} aria-hidden /> Invite rep
      </Action>
      <Modal
        title="Invite rep"
        description="Give a rep access to their own calls, coaching and reports. Existing users can accept in Bylda."
        returnFocus={trigger}
        open={open}
        onClose={() => setOpen(false)}
      >
        {open && (
          <InviteForm
            key={organizationId + managerId}
            organizationId={organizationId}
            managerId={managerId}
          />
        )}
      </Modal>
    </>
  );
}

function InviteForm({ organizationId, managerId }: { organizationId: string; managerId: string }) {
  const q = useQuery(teamsQuery(organizationId));
  return (
    <QueryState pending={q.isPending} error={q.error} retry={q.refetch}>
      <ManagerAgents
        dialog
        organizationId={organizationId}
        managerId={managerId}
        teams={q.data ?? []}
      />
    </QueryState>
  );
}
