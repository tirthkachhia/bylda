import {
  type SearchSchemaInput,
  createFileRoute,
  Link,
  useRouterState,
} from "@tanstack/react-router";
import { ArrowRight, Eye, EyeOff } from "lucide-react";
import { Imprint } from "@/components/bylda-v2/Edition";
import { useState } from "react";
import { OAuthSignIn } from "@/components/app/OAuthSignIn";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { configureLoginWorkspace } from "@/lib/manager-access";
import { setWorkspaceView } from "@/lib/workspace-view-session";
import { AccessFrame } from "@/components/app/AccessFrame";

export const Route = createFileRoute("/auth/sign-in")({
  validateSearch: (s: Record<string, unknown> & SearchSchemaInput) => ({
    redirect:
      typeof s.redirect === "string" && /^\/app(?:\/|\?|$)/.test(s.redirect)
        ? s.redirect
        : undefined,
  }),
  component: () => <SignIn />,
});

export function SignIn({ manager = false }: { manager?: boolean }) {
  const rawRedirect = useRouterState({
    select: (state) => (state.location.search as { redirect?: string }).redirect,
  });
  const redirect =
    typeof rawRedirect === "string" && /^\/app(?:\/|\?|$)/.test(rawRedirect)
      ? rawRedirect
      : undefined;
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [visible, setVisible] = useState(false);
  const [loading, setLoading] = useState(false);
  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setLoading(true);
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (error) throw error;
      if (!data.user) throw new Error("Sign-in could not be verified.");
      const workspace = manager
        ? await configureLoginWorkspace(data.user.id, true)
        : await configureLoginWorkspace(data.user.id);
      setWorkspaceView(
        data.user.id,
        workspace && ["owner", "admin", "manager"].includes(workspace.role) ? "manager" : "agent",
      );
      window.location.replace(redirect ?? "/app/v2");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not sign in");
    } finally {
      setLoading(false);
    }
  };
  return (
    <AuthShell
      screen="sign-in"
      title={manager ? "Manager sign in" : "Sign in"}
      subtitle={manager ? "Use the account you manage your team with." : undefined}
      action={
        <>
          <span>New to Bylda?</span>
          <Link to="/auth/sign-up">
            Create an account <ArrowRight size={16} aria-hidden />
          </Link>
        </>
      }
    >
      <OAuthSignIn manager={manager} provider="google" redirect={redirect ?? "/app/v2"} />
      <p className="access-divider">or sign in with email</p>
      <form onSubmit={onSubmit}>
        <Field label="Work email">
          <Input
            name="email"
            type="email"
            autoComplete="email"
            placeholder="you@company.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </Field>
        <div className="access-password">
          <div className="access-label">
            <label htmlFor="login-password">Password</label>
            <Link to="/auth/forgot-password">Forgot password?</Link>
          </div>
          <div className="access-control">
            <Input
              id="login-password"
              name="password"
              type={visible ? "text" : "password"}
              autoComplete="current-password"
              placeholder="Enter your password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
            <button
              type="button"
              aria-label={visible ? "Hide password" : "Show password"}
              onClick={() => setVisible(!visible)}
            >
              {visible ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>
        </div>
        <Button type="submit" disabled={loading}>
          {loading ? "Signing in…" : manager ? "Sign in as manager" : "Sign in"}
          {!loading && <ArrowRight aria-hidden />}
        </Button>
      </form>
      <Link
        className="access-login-switch"
        to={manager ? "/auth/sign-in" : "/auth/manager-sign-in"}
        search={{ redirect }}
      >
        {manager ? "Back to regular sign in" : "Manager sign in"}
        <ArrowRight size={16} aria-hidden />
      </Link>
    </AuthShell>
  );
}

export function AuthShell({
  screen = "authentication",
  title,
  subtitle,
  action,
  children,
}: {
  screen?: string;
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <AccessFrame screen={screen} action={action}>
      <main className="access-layout">
        <section className="access-form" aria-labelledby="access-title">
          <h1 id="access-title">{title}</h1>
          {subtitle && <p className="access-subtitle">{subtitle}</p>}
          {children}
        </section>
        <div className="access-art" aria-hidden="true">
          <p>
            Coach your reps
            <br />
            <span>to close more deals.</span>
          </p>
          <Imprint missed={48} total={72} />
        </div>
      </main>
    </AccessFrame>
  );
}
export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="figma-field">
      <span>{label}</span>
      {children}
    </label>
  );
}
