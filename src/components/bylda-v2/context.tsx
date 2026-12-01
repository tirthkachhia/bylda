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
export type LocationState = { area: Destination; view?: string; id?: string; node?: string };
export type WorkspaceContextValue = {
  data: WorkspaceData;
  role: Role;
  service: FrontendService;
  location: LocationState;
  go: (area: Destination, view?: string, id?: string) => void;
  notify: (message: string) => void;
  reload: () => void;
  setData: (data: WorkspaceData) => void;
  personalId: string;
};
export const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);
export function useWorkspace() {
  const value = useContext(WorkspaceContext);
  if (!value) throw new Error("Bylda workspace provider is required.");
  return value;
}
