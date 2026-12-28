import type { SupabaseClient } from "npm:@supabase/supabase-js@2.45.0";

// Resolve only the version used by this rep's workspace. Multiple active
// playbooks with no assignment are ambiguous. Never pick the first one.
export async function assignedPlaybook(
  db: SupabaseClient,
  org: string,
  rep: string | null,
  content: boolean,
) {
  let assignment: string | null = null;
  if (rep) {
    const row = await db
      .from("reps")
      .select("playbook_id")
      .eq("organization_id", org)
      .eq("id", rep)
      .maybeSingle();
    if (row.error || !row.data) return null;
    assignment = row.data.playbook_id;
  }
  let query = db
    .from("coaching_playbooks")
    .select("id,current_version_id")
    .eq("organization_id", org)
    .eq("status", "active");
  if (assignment) query = query.eq("id", assignment);
  const heads = await query.limit(2);
  if (heads.error || heads.data?.length !== 1) return null;
  const head = heads.data[0];
  if (!head.current_version_id || (assignment && head.id !== assignment)) return null;
  if (!content) return { id: head.current_version_id as string, text: "" };
  const version = await db
    .from("coaching_playbook_versions")
    .select("content")
    .eq("organization_id", org)
    .eq("playbook_id", head.id)
    .eq("id", head.current_version_id)
    .maybeSingle();
  if (
    version.error ||
    typeof version.data?.content !== "string" ||
    version.data.content.length > 12000
  )
    return null;
  return { id: head.current_version_id as string, text: version.data.content as string };
}
