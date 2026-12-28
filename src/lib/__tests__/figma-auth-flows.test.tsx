import { act, type ComponentType } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({
  navigate: vi.fn(),
  verify: vi.fn(),
  resend: vi.fn(),
  signup: vi.fn(),
  completeSetup: vi.fn(),
  switchWorkspace: vi.fn(),
  email: "owner@example.invalid",
  complete: false,
  owner: "owner",
}));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({
    options,
    useSearch: () => ({ email: state.email }),
  }),
  useNavigate: () => state.navigate,
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth: { verifyOtp: state.verify, resend: state.resend, signUp: state.signup } },
}));
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    user: { id: "owner" },
    currentOrgId: "auto-org",
    currentOrg: { owner_id: state.owner },
    profile: { onboarding_complete: state.complete },
    refreshProfile: vi.fn(),
    switchWorkspace: state.switchWorkspace,
    loading: false,
  }),
}));
vi.mock("@/lib/invokeEdge", () => ({ invokeEdge: state.completeSetup }));
vi.mock("@/components/app/WorkspacePicker", () => ({ WorkspacePicker: () => null }));
vi.mock("@/components/bylda-v2/live/LiveInvitations", () => ({
  LiveInvitations: () => <button>Join invited team</button>,
}));
import { Route as VerifyRoute } from "../../routes/auth.verify-email";
import { Route as SignupRoute } from "../../routes/auth.sign-up";
import { Route as SetupRoute } from "../../routes/onboarding";
const Verify = VerifyRoute.options.component as ComponentType;
const Signup = SignupRoute.options.component as ComponentType;
const Setup = SetupRoute.options.component as ComponentType;
Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { value: true, configurable: true });
const host = document.createElement("div");
document.body.append(host);
let root = createRoot(host);
beforeEach(() => {
  vi.clearAllMocks();
  state.email = "owner@example.invalid";
  state.complete = false;
  state.owner = "owner";
  state.resend.mockResolvedValue({ error: null });
  state.verify.mockResolvedValue({ data: { session: {} }, error: null });
  state.signup.mockResolvedValue({ data: { session: null }, error: null });
});
afterEach(() => {
  act(() => root.unmount());
  root = createRoot(host);
});
function fill(input: HTMLInputElement, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function submit() {
  await act(async () => {
    host
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
}
it("keeps owner setup available when signup already provisioned an organization", () => {
  act(() => root.render(<Setup />));
  expect(host.querySelector("form")).not.toBeNull();
  expect(host.textContent).not.toContain("Your workspace is ready.");
  expect(host.textContent).toContain("Join invited team");
  expect(host.textContent).not.toContain("Invite team");
});
it("confirms the selected owner workspace before entering the live importer", async () => {
  state.completeSetup.mockResolvedValueOnce({ ok: true, organization_id: "auto-org" });
  act(() => root.render(<Setup />));
  fill(host.querySelector("input")!, "  Example Sales ");
  await submit();
  expect(state.completeSetup).toHaveBeenCalledWith(
    "complete-onboarding",
    expect.objectContaining({
      organization_id: "auto-org",
      answers: expect.objectContaining({ business_name: "Example Sales" }),
    }),
    { retries: 0 },
  );
  expect(state.switchWorkspace).toHaveBeenCalledWith("auto-org");
  expect(state.navigate).toHaveBeenCalledWith(
    expect.objectContaining({
      to: "/app/v2",
      search: expect.objectContaining({ area: "calls", view: "import" }),
    }),
  );
});
it("shares the Bylda brand and keeps optional questions out of the initial form", () => {
  act(() => root.render(<Setup />));
  expect(host.querySelector('.access-brand svg[aria-label="Bylda"]')).not.toBeNull();
  expect(host.querySelector(".bylda-atrium")).toBeNull();
  expect(host.querySelector("details")?.open).toBe(false);
  expect(host.querySelectorAll("form [required]")).toHaveLength(1);
  expect(host.querySelector("form")?.contains(host.querySelector(".setup-switch"))).toBe(false);
});
it("saves optional sales context once and opens coaching when requested", async () => {
  state.completeSetup.mockResolvedValueOnce({ ok: true, organization_id: "auto-org" });
  act(() => root.render(<Setup />));
  const inputs = host.querySelectorAll("form input");
  fill(inputs[0] as HTMLInputElement, "Example");
  fill(inputs[1] as HTMLInputElement, "12");
  fill(inputs[2] as HTMLInputElement, "Software");
  const choices = host.querySelectorAll("form select");
  act(() => {
    ["Outbound", "Founder"].forEach((value, index) => {
      const select = choices[index] as HTMLSelectElement;
      select.value = value;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
  });
  await act(async () => host.querySelector<HTMLButtonElement>('button[value="setup"]')!.click());
  expect(state.completeSetup).toHaveBeenCalledTimes(1);
  expect(state.completeSetup).toHaveBeenCalledWith(
    "complete-onboarding",
    expect.objectContaining({
      answers: {
        business_name: "Example",
        team_size: "12",
        industry: "Software",
        sales_motion: "Outbound",
        sales_role: "Founder",
      },
    }),
    { retries: 0 },
  );
  expect(state.navigate).toHaveBeenCalledWith({
    to: "/setup/$step",
    params: { step: "methodology" },
  });
});
it("keeps setup open if the service returns another workspace", async () => {
  state.completeSetup.mockResolvedValueOnce({ ok: true, organization_id: "wrong" });
  act(() => root.render(<Setup />));
  fill(host.querySelector("input")!, "Example");
  await submit();
  expect(state.switchWorkspace).not.toHaveBeenCalled();
  expect(state.navigate).not.toHaveBeenCalled();
  expect(host.querySelector('[role="alert"]')).not.toBeNull();
});
it("does not offer workspace provisioning to an invited non-owner", () => {
  state.owner = "someone-else";
  act(() => root.render(<Setup />));
  expect(host.querySelector("form")).toBeNull();
  expect(host.textContent).toContain("Your workspace is ready.");
});
it("sends unconfirmed signups to the Figma verification screen", async () => {
  act(() => root.render(<Signup />));
  const inputs = [...host.querySelectorAll("input")];
  fill(inputs[0], "New owner");
  fill(inputs[1], "owner@example.invalid");
  fill(inputs[2], "a-long-password");
  await submit();
  expect(state.signup).toHaveBeenCalledWith(
    expect.objectContaining({ email: "owner@example.invalid" }),
  );
  expect(state.navigate).toHaveBeenCalledWith({
    to: "/auth/verify-email",
    search: { email: "owner@example.invalid" },
  });
  expect(inputs[2].placeholder).toContain("12");
});
it("verifies the entered code through existing auth and continues to setup", async () => {
  act(() => root.render(<Verify />));
  fill(host.querySelector("input")!, "123456");
  await submit();
  expect(state.verify).toHaveBeenCalledWith({ email: state.email, token: "123456", type: "email" });
  expect(state.navigate).toHaveBeenCalledWith({ to: "/onboarding" });
});
it("shows verification errors without advancing", async () => {
  state.verify.mockResolvedValue({ data: { session: null }, error: new Error("Expired code") });
  act(() => root.render(<Verify />));
  fill(host.querySelector("input")!, "123456");
  await submit();
  expect(host.querySelector('[role="alert"]')?.textContent).toBe("Expired code");
  expect(state.navigate).not.toHaveBeenCalled();
});
it("resends using signup confirmation and prevents repeated clicks during cooldown", async () => {
  act(() => root.render(<Verify />));
  const button = [...host.querySelectorAll("button")].find(
    (b) => b.textContent === "Resend email",
  )!;
  await act(async () => button.click());
  expect(state.resend).toHaveBeenCalledWith(
    expect.objectContaining({ type: "signup", email: state.email }),
  );
  expect(button.disabled).toBe(true);
  expect(button.textContent).toBe("Resend in 1:00");
});
it("requires an email before verifying or resending", () => {
  state.email = "";
  act(() => root.render(<Verify />));
  expect(host.querySelector("input")!.disabled).toBe(true);
  expect([...host.querySelectorAll("button")].every((b) => b.disabled)).toBe(true);
});
