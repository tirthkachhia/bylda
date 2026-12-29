import { act } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { NotificationSettings } from "./FeatureSettings";

const save = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ user: { id: "rep" } }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@tanstack/react-router", async (original) => ({
  ...(await original<typeof import("@tanstack/react-router")>()),
  Link: ({ children }: { children: string }) => <a>{children}</a>,
}));
vi.mock("@/lib/coaching/preferences", () => ({
  notificationPreferencesQuery: (id: string) => ({
    queryKey: ["notification-preferences", id],
    queryFn: async () => [],
    staleTime: Infinity,
  }),
  saveNotificationPreferences: save,
}));
Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { value: true, configurable: true });
const host = document.createElement("div");
document.body.append(host);
let root = createRoot(host);
const client = new QueryClient();
afterEach(() => {
  act(() => root.unmount());
  root = createRoot(host);
  client.clear();
  save.mockReset();
});
it("preserves individual choices across a global mute and saves only on request", async () => {
  const key = ["notification-preferences", "rep"];
  client.setQueryData(key, ["coaching_report", "other_type"]);
  act(() =>
    root.render(
      <QueryClientProvider client={client}>
        <NotificationSettings />
      </QueryClientProvider>,
    ),
  );
  const inputs = Array.from(host.querySelectorAll("input"));
  const button = host.querySelector("button")!;
  expect(inputs.map((i) => i.checked)).toEqual([true, false, true, true]);
  act(() => inputs[0].click());
  expect(inputs.slice(1).every((i) => !i.checked && i.disabled)).toBe(true);
  expect(save).not.toHaveBeenCalled();
  await act(async () => button.click());
  expect(save).toHaveBeenCalledWith("rep", ["coaching_report", "other_type", "*"]);
  act(() => inputs[0].click());
  expect(inputs.map((i) => i.checked)).toEqual([true, false, true, true]);
  await act(async () => button.click());
  expect(client.getQueryData(key)).toEqual(["coaching_report", "other_type"]);
});
