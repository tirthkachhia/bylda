import { createContext, useContext } from "react";
import type { FrontendService, Role, WorkspaceData } from "@/lib/bylda-v2/types";
export type Destination =
  | "home"
  | "calls"
  | "call"
  | "intelligence"
  | "people"
  | "prospects"
  | "knowledge"
  | "reports"
  | "report"
  | "development"
  | "admin"
  | "access"
  | "onboarding"
  | "states"
  | "index";
export type LocationState = {
  area: Destination;
  view?: string;
  id?: string;
  node?: string;
  q?: string;
  repId?: string;
  days?: number;
  behavior?: string;
};
export type CallViewMemory = {
  q: string;
  rep: string;
  outcome: string;
  queue: string;
  sort: string;
  density: string;
  selected: string;
  checked: string[];
  filters: boolean;
  lens: string;
  fingerprints?: boolean;
  cardPage?: number;
  days?: number;
};
export type WorkspaceContextValue = {
  sourceFilter?: {
    days: number;
    repId: string | null;
    setDays: (days: number) => void;
    setRepId: (id: string | null) => void;
  };
  data: WorkspaceData;
  role: Role;
  service: FrontendService;
  location: LocationState;
  go: (
    area: Destination,
    view?: string,
    id?: string,
    scope?: Pick<LocationState, "repId" | "behavior" | "days">,
  ) => void;
  notify: (message: string) => void;
  reload: () => void;
  setData: (data: WorkspaceData) => void;
  personalId: string;
  callView: { current: CallViewMemory | null };
};
export const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);
export function useWorkspace() {
  const value = useContext(WorkspaceContext);
  if (!value) throw new Error("Bylda workspace provider is required.");
  return value;
}
