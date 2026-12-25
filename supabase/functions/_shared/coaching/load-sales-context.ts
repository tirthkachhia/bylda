import type { SupabaseClient } from "npm:@supabase/supabase-js@2.45.0";
import { readSalesVersion, screenedField } from "./sales-context.ts";

export async function loadSalesContext(admin: SupabaseClient, organizationId: string) {
  const { data, error } = await admin
    .from("sales_context_versions")
    .select("version,context")
    .eq("organization_id", organizationId)
    .order("version", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error("Workspace sales context could not be loaded.");
  return readSalesVersion(data);
}

// The grading path may select a predefined industry rubric. Do not fetch
// the workspace offer, goals or examples in this path.
export async function loadSalesIndustry(admin: SupabaseClient, organizationId: string) {
  const { data, error } = await admin
    .from("sales_context_versions")
    .select("version,industry:context->>industry")
    .eq("organization_id", organizationId)
    .order("version", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error("Workspace industry could not be loaded.");
  if (!data) return null;
  return { version: data.version, industry: screenedField(data.industry) };
}
