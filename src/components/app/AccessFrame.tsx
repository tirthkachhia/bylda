import type { ReactNode } from "react";
import { Signature } from "@/components/bylda-v2/Edition";
import "@/styles/auth-access.css";

export function AccessFrame({
  screen,
  action,
  children,
}: {
  screen: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="access" data-design-screen={screen}>
      <header className="access-header">
        <a className="access-brand" href="https://www.usebylda.com/">
          <Signature />
        </a>
        {action && <div className="access-action">{action}</div>}
      </header>
      {children}
      <footer className="access-footer">
        <a href="https://www.usebylda.com/privacy/">Privacy policy</a>
        <a href="https://www.usebylda.com/terms/">Terms of service</a>
      </footer>
    </div>
  );
}
