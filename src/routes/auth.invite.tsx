import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState, useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { AuthShell } from "./auth.sign-in";
import { setWorkspaceView } from "@/lib/workspace-view-session";
import { acceptCoachingInvitation } from "@/lib/coaching/invitations";
import { invitedMember, resolveInvite, type InviteEntry } from "@/lib/coaching/invite-entry";

export const Route = createFileRoute("/auth/invite")({
  component: InvitePage,
});

function InvitePage() {
  const navigate = useNavigate();
  const [entry, setEntry] = useState<InviteEntry | null>();
  const [failed, setFailed] = useState(false);
  const check = useRef<Promise<InviteEntry | null> | null>(null);
  useEffect(() => {
    // Reuse one verification across StrictMode effect replays. OTPs are single-use.
    let current = true;
    check.current ??= resolveInvite(new URL(window.location.href));
    void check.current.then(
      (result) => {
        if (current) setEntry(result);
      },
      () => {
        if (current) {
          setFailed(true);
          setEntry(null);
        }
      },
    );
    return () => {
      current = false;
    };
  }, []);

  if (entry === undefined)
    return (
      <AuthShell title="Checking your invitation…" subtitle="">
        <p role="status">Looking up your workspace.</p>
      </AuthShell>
    );

  if (!entry)
    return (
      <AuthShell
        title={failed ? "Couldn’t check your invitation" : "Invitation unavailable"}
        subtitle=""
      >
        <p role="alert" className="text-sm">
          {failed
            ? "Check your connection and try again."
            : "Sign in with the invited email to review pending invitations. If the link expired, ask your manager for a new one."}
        </p>
        {failed && (
          <Button className="mt-4 w-full" onClick={() => window.location.reload()}>
            Retry invitation check
          </Button>
        )}
        <Button
          className="mt-4 w-full"
          variant="outline"
          onClick={() => navigate({ to: "/auth/sign-in" })}
        >
          Go to sign in
        </Button>
      </AuthShell>
    );

  return <JoinWorkspace entry={entry} />;
}

function JoinWorkspace({ entry }: { entry: InviteEntry }) {
  const navigate = useNavigate();
  const [fullName, setFullName] = useState(entry.name);
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [accepted, setAccepted] = useState(!entry.invitationId);
  const [saved, setSaved] = useState(!entry.setup);
  const [profileSaved, setProfileSaved] = useState(!entry.setup);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const busy = useRef(false);

  async function checkIdentity() {
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();
    if (error || user?.id !== entry.userId || user.email !== entry.email)
      throw new Error(
        "Your session changed. Sign in with the invited email and reopen this invitation.",
      );
  }

  const onSubmit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (busy.current) return;
    const e: Record<string, string> = {};
    if (!saved) {
      if (!fullName.trim()) e.fullName = "Enter your full name.";
      if (password.length < 8) e.password = "Choose a password with at least 8 characters.";
    }
    setErrors(e);
    if (Object.keys(e).length) return;
    busy.current = true;
    setLoading(true);
    try {
      await checkIdentity();
      if (!accepted && entry.invitationId) {
        const workspace = await acceptCoachingInvitation(entry.invitationId);
        if (workspace !== entry.workspace)
          throw new Error("The invited workspace changed. Reopen the invitation.");
        setAccepted(true);
      }
      const member = await invitedMember(entry.userId, entry.workspace);
      if (!member)
        throw new Error(
          "Your workspace access isn’t ready. Retry here or ask your manager to check membership.",
        );
      await checkIdentity();
      if (!saved) {
        const { data, error } = await supabase.auth.updateUser({
          password,
          data: { full_name: fullName.trim() },
        });
        if (error) throw error;
        if (data.user?.id !== entry.userId)
          throw new Error("Your account change could not be verified.");
        setSaved(true);
        setPassword("");
      }
      if (!profileSaved) {
        const { data, error } = await supabase
          .from("profiles")
          .update({ full_name: fullName.trim() })
          .eq("id", entry.userId)
          .select("id")
          .maybeSingle();
        if (error || data?.id !== entry.userId)
          throw new Error("Your password was saved. Retry to finish saving your profile.");
        setProfileSaved(true);
      }
      try {
        sessionStorage.setItem(`bylda-workspace:${entry.userId}`, entry.workspace);
        setWorkspaceView(
          entry.userId,
          ["owner", "admin", "manager"].includes(member.role) ? "manager" : "agent",
        );
      } catch {
        throw new Error(
          "Your access is confirmed. Allow site storage, then retry opening this workspace.",
        );
      }
      await navigate({
        to: "/app/v2",
        search: { area: "home", view: undefined, id: undefined },
        replace: true,
        reloadDocument: true,
      });
    } catch (err) {
      setErrors({
        form:
          err instanceof Error
            ? err.message
            : "Couldn’t finish joining your workspace. Please retry.",
      });
    } finally {
      busy.current = false;
      setLoading(false);
    }
  };

  return (
    <AuthShell
      title={
        entry.workspaceName
          ? (accepted ? "Open " : "Join ") + entry.workspaceName
          : "Open your workspace"
      }
      subtitle={entry.email}
    >
      <form className="space-y-4" onSubmit={onSubmit} noValidate>
        {!saved && (
          <>
            <div className="space-y-1.5">
              <Label htmlFor="invite-name">Full name</Label>
              <Input
                id="invite-name"
                autoFocus
                autoComplete="name"
                value={fullName}
                maxLength={120}
                disabled={loading}
                onChange={(e) => setFullName(e.target.value)}
                aria-invalid={!!errors.fullName}
                aria-describedby={errors.fullName ? "name-error" : undefined}
              />
              {errors.fullName && (
                <p id="name-error" className="text-xs text-destructive" role="alert">
                  {errors.fullName}
                </p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="invite-password">Create a password</Label>
              <Input
                id="invite-password"
                type="password"
                autoComplete="new-password"
                value={password}
                disabled={loading}
                onChange={(e) => setPassword(e.target.value)}
                aria-invalid={!!errors.password}
                aria-describedby="password-help"
              />
              <p
                id="password-help"
                className={
                  errors.password ? "text-xs text-destructive" : "text-xs text-muted-foreground"
                }
                role={errors.password ? "alert" : undefined}
              >
                {errors.password ?? "Use at least 8 characters."}
              </p>
            </div>
          </>
        )}
        {errors.form && (
          <p role="alert" className="text-sm text-destructive">
            {errors.form}
          </p>
        )}
        <Button type="submit" className="b2-button b2-primary w-full" disabled={loading}>
          {loading
            ? "Checking access…"
            : !accepted
              ? "Accept invite"
              : !profileSaved
                ? "Finish setup"
                : "Open workspace"}
        </Button>
      </form>
    </AuthShell>
  );
}
