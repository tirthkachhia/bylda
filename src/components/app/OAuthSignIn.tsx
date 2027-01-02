import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { clearOAuthIntent, startAgentOAuth, startManagerOAuth } from "@/lib/workspace-view-session";
export function OAuthSignIn({
  provider,
  redirect = "/app",
  manager = false,
}: {
  provider: "google" | "azure";
  redirect?: string;
  manager?: boolean;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  return (
    <>
      <button
        className="access-oauth"
        type="button"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          setError("");
          try {
            if (manager) startManagerOAuth();
            else startAgentOAuth();
          } catch {
            setError("Browser storage is required to select your workspace.");
            setBusy(false);
            return;
          }
          const path =
            /^\/app(?:\/|\?|$)/.test(redirect) || redirect === "/onboarding" ? redirect : "/app";
          void supabase.auth
            .signInWithOAuth({
              provider,
              options: {
                redirectTo: new URL(path, window.location.origin).toString(),
                ...(provider === "azure" ? { scopes: "email" } : {}),
              },
            })
            .then(({ error }) => {
              if (error) throw error;
            })
            .catch((e) => {
              clearOAuthIntent();
              setError(e.message);
              setBusy(false);
            });
        }}
      >
        {provider === "google" && <img src="/google-icon.svg" alt="" width={18} height={18} />}
        {busy ? "Connecting…" : `Continue with ${provider === "azure" ? "Microsoft" : "Google"}`}
      </button>
      {error && (
        <p role="alert" className="text-xs text-red-700">
          {error}
        </p>
      )}
    </>
  );
}
