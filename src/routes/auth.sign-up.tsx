import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { OAuthSignIn } from "@/components/app/OAuthSignIn";
import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { AuthShell, Field } from "./auth.sign-in";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

export const Route = createFileRoute("/auth/sign-up")({ component: SignUp });

function SignUp() {
  const navigate = useNavigate();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const emailUpdates = false;

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: `${window.location.origin}/onboarding`,
        data: { full_name: fullName, email_updates: emailUpdates },
      },
    });
    setLoading(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success(
      data.session ? "Account created" : "Check your email to confirm your account, then sign in.",
    );
    if (data.session) void navigate({ to: "/onboarding" });
    else void navigate({ to: "/auth/verify-email", search: { email: email.trim() } });
  };

  return (
    <AuthShell
      title="Create your workspace"
      action={
        <>
          <span>Already have an account?</span>
          <Link to="/auth/sign-in">Sign in</Link>
        </>
      }
    >
      <OAuthSignIn provider="google" redirect="/onboarding" />
      <p className="access-divider">or sign up with email</p>
      <form onSubmit={onSubmit}>
        <Field label="Full name">
          <Input
            autoComplete="name"
            value={fullName}
            placeholder="Alex Chen"
            onChange={(e) => setFullName(e.target.value)}
            required
          />
        </Field>
        <Field label="Work email">
          <Input
            type="email"
            autoComplete="email"
            placeholder="you@company.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </Field>
        <Field label="Password">
          <Input
            type="password"
            autoComplete="new-password"
            placeholder="At least 12 characters"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            minLength={12}
            required
          />
        </Field>
        <Button className="w-full h-11 mt-2" type="submit" disabled={loading}>
          {loading ? "Creating…" : "Create workspace"}
        </Button>
      </form>
      <p className="access-terms">
        By signing up you agree to our{" "}
        <a href="https://www.usebylda.com/terms/">terms of service</a> and{" "}
        <a href="https://www.usebylda.com/privacy/">privacy policy</a>.
      </p>
    </AuthShell>
  );
}
