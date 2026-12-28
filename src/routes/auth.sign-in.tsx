import {
  type SearchSchemaInput,
  createFileRoute,
  Link,
  useRouterState,
} from "@tanstack/react-router";
import { ArrowRight, Eye, EyeOff } from "lucide-react";
import { Imprint, Signature } from "@/components/bylda-v2/Edition";
import { useState } from "react";
import { OAuthSignIn } from "@/components/app/OAuthSignIn";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { configureLoginWorkspace } from "@/lib/manager-access";
import { setWorkspaceView } from "@/lib/workspace-view-session";
import "@/styles/auth-access.css";

export const Route = createFileRoute("/auth/sign-in")({
  validateSearch: (s: Record<string, unknown> & SearchSchemaInput) => ({
    redirect:
      typeof s.redirect === "string" && /^\/app(?:\/|\?|$)/.test(s.redirect)
        ? s.redirect
        : undefined,
  }),
  component: () => <SignIn />,
});

export function SignIn() {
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
      const workspace = await configureLoginWorkspace(data.user.id);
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
      title="Sign in"
      action={
        <>
          <span>New to Bylda?</span>
          <Link to="/auth/sign-up">
            Create an account <ArrowRight size={16} aria-hidden />
          </Link>
        </>
      }
    >
      <OAuthSignIn provider="google" redirect={redirect ?? "/app/v2"} />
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
          {loading ? "Signing in…" : "Sign in"}
          {!loading && <ArrowRight aria-hidden />}
        </Button>
      </form>
    </AuthShell>
  );
}

export function AuthShell({
  title,
  subtitle,
  action,
  children,
}: {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="access" data-design-screen="authentication">
      <header className="access-header">
        <a className="access-brand" href="https://www.usebylda.com/">
          <Signature />
        </a>
        {action && <div className="access-action">{action}</div>}
      </header>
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
      <footer className="access-footer">
        <a href="https://www.usebylda.com/privacy/">Privacy policy</a>
        <a href="https://www.usebylda.com/terms/">Terms of service</a>
      </footer>
    </div>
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
