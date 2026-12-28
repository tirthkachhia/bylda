import type { SupabaseClient } from "npm:@supabase/supabase-js@2.45.0";

export async function consumeCronTicket(
  req: Request,
  admin: SupabaseClient,
  slug: "sequence-runner" | "forecast-rollup" | "cs-health",
): Promise<boolean> {
  const ticket = req.headers.get("X-Bylda-Cron");
  if (
    !ticket ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(ticket)
  )
    return false;
  const { data, error } = await admin.rpc("consume_bylda_cron_ticket", {
    p_slug: slug,
    p_ticket: ticket,
  });
  return !error && data === true;
}
