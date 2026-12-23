import type { ReactNode } from "react";
import { Action, Empty } from "../primitives";
export function QueryState({
  pending,
  error,
  retry,
  children,
}: {
  pending: boolean;
  error: unknown;
  retry: () => unknown;
  children: ReactNode;
}) {
  if (pending)
    return (
      <div role="status" className="ph-loading">
        Loading…
        <i />
        <i />
      </div>
    );
  if (error)
    return (
      <Empty
        title="This data could not load"
        action={<Action onClick={() => void retry()}>Retry</Action>}
      >
        <p role="alert">{error instanceof Error ? error.message : "The service is unavailable."}</p>
      </Empty>
    );
  return <>{children}</>;
}
