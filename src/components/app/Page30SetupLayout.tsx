import { Link } from "@tanstack/react-router";
import { ArrowUpRight } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { AccessFrame } from "./AccessFrame";
import "@/styles/workspace-setup.css";

const steps = [
  ["workspace", "Workspace"],
  ["methodology", "Coaching"],
  ["invite", "Team"],
  ["connect", "Calls"],
  ["analysis", "Analysis"],
] as const;

export function Page30SetupLayout({
  active,
  unlocked,
  children,
}: {
  active: string;
  unlocked: boolean;
  children: ReactNode;
}) {
  const body = useRef<HTMLElement>(null);
  useEffect(() => {
    const heading = body.current?.querySelector("h1");
    if (!heading) return;
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  }, [active, unlocked]);
  return (
    <AccessFrame
      screen={`setup-${active}`}
      action={
        unlocked && (
          <Link to="/app">
            Open workspace <ArrowUpRight size={16} aria-hidden />
          </Link>
        )
      }
    >
      <main className="setup-flow" ref={body}>
        {unlocked && (
          <nav aria-label="Workspace setup">
            {steps.map(([step, label]) => (
              <Link
                key={step}
                to={step === "workspace" ? "/onboarding" : "/setup/$step"}
                params={step === "workspace" ? undefined : { step }}
                viewTransition={false}
                aria-current={active === step ? "step" : undefined}
              >
                {label}
              </Link>
            ))}
          </nav>
        )}
        {children}
      </main>
    </AccessFrame>
  );
}
