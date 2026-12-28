import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;
export type CoachingInvitation = {
  id: string;
  organization_id: string;
  target_user_id: string;
  role: string;
  status: string;
  expires_at: string;
  created_at: string;
};
export async function loadCoachingInvitations(
  userId: string,
  signal?: AbortSignal,
): Promise<CoachingInvitation[]> {
  let q = db
    .from("coaching_invitations")
    .select("id,organization_id,target_user_id,role,status,expires_at,created_at")
    .eq("target_user_id", userId)
    .eq("status", "pending")
    .order("created_at", { ascending: false })
    .order("id")
    .limit(100);
  if (signal) q = q.abortSignal(signal);
  const { data, error } = await q;
  // Legacy invitations already granted membership; the invite route still verifies it.
  // Only an absent migration allows the legacy path, never a permission/network failure.
  if (["42P01", "PGRST205"].includes(error?.code)) return [];
  if (error) throw error;
  return data ?? [];
}
export async function loadNamedCoachingInvitations(userId: string, signal?: AbortSignal) {
  const invitations = await loadCoachingInvitations(userId, signal);
  if (!invitations.length) return [];
  let query = db.rpc("pending_coaching_invitation_names");
  if (signal) query = query.abortSignal(signal);
  const { data, error } = await query;
  if (error) throw error;
  const names = new Map<string, string>(
    data.map((row: { invitation_id: string; workspace_name: string }) => [
      row.invitation_id,
      row.workspace_name,
    ]),
  );
  return invitations.map((invite) => ({ ...invite, workspaceName: names.get(invite.id) }));
}
export const pendingInvitationsQuery = (userId: string) =>
  queryOptions({
    queryKey: ["coaching-invitations", userId],
    enabled: !!userId,
    queryFn: ({ signal }) => loadNamedCoachingInvitations(userId, signal),
  });
export async function acceptCoachingInvitation(id: string) {
  const { data, error } = await db.rpc("accept_coaching_invitation", { p_id: id });
  if (error) throw error;
  const result = data as { status: string; organization_id?: string };
  if (!["accepted", "already_accepted"].includes(result.status) || !result.organization_id) {
    const message =
      (
        {
          expired: "This invitation expired. Ask the inviter to reissue it.",
          revoked:
            "This invitation was revoked. Ask your workspace administrator for a new invitation.",
          unavailable: "This invitation is unavailable for the signed-in account.",
        } as Record<string, string>
      )[result.status] ?? "Invitation acceptance could not be confirmed.";
    throw new Error(message);
  }
  return result.organization_id;
}
