import { supabase } from "@/integrations/supabase/client";
import { loadNamedCoachingInvitations } from "./invitations";

export type InviteEntry = {
  userId: string;
  email: string;
  name: string;
  workspace: string;
  workspaceName?: string;
  invitationId?: string;
  setup: boolean;
};

export async function invitedMember(userId: string, workspace: string) {
  const { data, error } = await supabase
    .from("organization_members")
    .select("organization_id,role")
    .eq("organization_id", workspace)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new Error("Could not check workspace access. Please retry.");
  return data?.organization_id === workspace ? data : null;
}

// The auth callback establishes identity. Only a current, reviewable invitation
// or a verified legacy membership can establish which workspace to open.
export async function resolveInvite(url: URL): Promise<InviteEntry | null> {
  const query = url.searchParams;
  const hash = new URLSearchParams(url.hash.slice(1));
  if (hash.has("error") || query.has("error") || hash.has("error_code") || query.has("error_code"))
    return null;
  const token = query.get("token_hash") ?? query.get("token");
  const access = hash.get("access_token");
  let verifiedId: string | undefined;
  if (token !== null || query.has("type")) {
    if (!token || query.get("type") !== "invite" || access !== null) return null;
    const { data, error } = await supabase.auth.verifyOtp({ token_hash: token, type: "invite" });
    if (error || !data.user) return null;
    verifiedId = data.user.id;
    // The token is single-use. Never put it in a retry or the next URL.
    for (const key of ["token", "token_hash", "type"]) query.delete(key);
    window.history.replaceState(window.history.state, "", url.pathname + url.search);
  } else if (access !== null || hash.has("type")) {
    if (!access || hash.get("type") !== "invite") return null;
    const { data, error } = await supabase.auth.getSession();
    if (error || !data.session || data.session.access_token !== access) return null;
    verifiedId = data.session.user.id;
  }
  // Supabase can consume the entire hash before this route renders.
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error && error.name !== "AuthSessionMissingError") throw error;
  if (!user || !user.email || (verifiedId && user.id !== verifiedId)) return null;

  const hint = query.get("invitation");
  const metadata = user.user_metadata;
  const workspace = query.get("workspace") ?? (hint ? undefined : metadata.invited_workspace_id);
  const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  if (
    (workspace !== undefined && (typeof workspace !== "string" || !uuid.test(workspace))) ||
    (hint !== null && !uuid.test(hint))
  )
    return null;
  const invitations = await loadNamedCoachingInvitations(user.id);
  const matches = invitations.filter(
    (i) =>
      i.target_user_id === user.id &&
      i.status === "pending" &&
      (!workspace || i.organization_id === workspace) &&
      (!hint || i.id === hint),
  );
  if (matches.length > 1) return null;
  const pending = matches[0];
  if (pending) {
    if (!(Date.parse(pending.expires_at) > Date.now()) || !pending.workspaceName) return null;
  } else if (hint || !workspace || !(await invitedMember(user.id, workspace))) return null;
  return {
    userId: user.id,
    email: user.email,
    name: typeof metadata.full_name === "string" ? metadata.full_name : "",
    workspace: pending?.organization_id ?? workspace,
    workspaceName: pending?.workspaceName,
    invitationId: pending?.id,
    setup:
      !!verifiedId ||
      !!(pending && user.invited_at && pending.organization_id === metadata.invited_workspace_id),
  };
}
