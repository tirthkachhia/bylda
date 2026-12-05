// Native delivery through the configured provider, including Google SMTP.
// Missing configuration is an explicit delivery error, never a successful send.
//
// Auth: internal service calls or verified platform administrators. A regular
// workspace account must never gain a general-purpose support-mailbox relay.
import { createClient } from "npm:@supabase/supabase-js@2.45.0";
import { configuredEmailSender } from "../_shared/email-provider.ts";
import { deliverEmail } from "../_shared/email-delivery.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!serviceKey) return json({ error: "Server not configured" }, 503);
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, serviceKey);

  const authHeader = req.headers.get("Authorization") ?? "";
  const token = authHeader.replace("Bearer ", "");

  let body: {
    internal?: boolean;
    org_id?: string;
    contact_id?: string;
    to?: string;
    subject?: string;
    body?: string;
    html?: string;
  };
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid JSON" }, 400);
  }

  const internal = body.internal === true && token === serviceKey;
  if (!internal) {
    if (!authHeader) return json({ error: "Missing auth" }, 401);
    const userClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      {
        global: { headers: { Authorization: authHeader } },
      },
    );
    const { data, error } = await userClient.auth.getUser();
    if (error || !data?.user) return json({ error: "Unauthorized" }, 401);
    const [{ data: role }, { data: verified, error: assuranceError }] = await Promise.all([
      admin
        .from("user_roles")
        .select("user_id")
        .eq("user_id", data.user.id)
        .eq("role", "admin")
        .maybeSingle(),
      userClient.rpc("coaching_session_verified"),
    ]);
    if (!role || assuranceError || !verified)
      return json({ error: "Verified platform administrator access required" }, 403);
  }

  // Resolve recipient.
  let to = body.to ?? null;
  if (!to && body.contact_id) {
    const { data: c } = await admin
      .from("contacts")
      .select("email, do_not_contact")
      .eq("id", body.contact_id)
      .maybeSingle();
    if (c?.do_not_contact) return json({ sent: false, reason: "do_not_contact" });
    to = (c?.email as string) ?? null;
  }
  if (!to) return json({ sent: false, reason: "no_recipient" });

  const subject = body.subject || "(no subject)";
  const text = body.body || "";
  const html = body.html || undefined;

  const sender = configuredEmailSender((name) => Deno.env.get(name));
  if (!sender) {
    return json({ sent: false, reason: "no_provider" }, 503);
  }

  try {
    const out = await deliverEmail(sender, { to, subject, html, text });
    return json({ sent: true, id: out.id ?? null, to });
  } catch {
    return json(
      {
        sent: false,
        reason: "provider_error",
        detail: "Email delivery could not be confirmed. Check provider logs before retrying.",
      },
      502,
    );
  }
});
