import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { configureLoginWorkspace } from "@/lib/manager-access";
import { clearOAuthIntent, setWorkspaceView } from "@/lib/workspace-view-session";

export function ManagerOAuthReturn({ userId }: { userId: string }) {
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    void configureLoginWorkspace(userId, true)
      .then(() => {
        if (!active) return;
        setWorkspaceView(userId, "manager");
        // Reload the original destination with the verified workspace selected.
        window.location.reload();
      })
      .catch((reason) => {
        if (active)
          setError(reason instanceof Error ? reason.message : "Could not verify manager access.");
      });
    return () => {
      active = false;
    };
  }, [userId]);
  if (!error) return <p role="status">Checking manager access…</p>;
  return (
    <main className="mx-auto max-w-md space-y-4 p-6">
      <p role="alert">{error}</p>
      <Link className="underline" to="/auth/sign-in" onClick={clearOAuthIntent}>
        Back to sign in
      </Link>
    </main>
  );
}
