import { act, StrictMode, type ComponentType, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  navigate: vi.fn(),
  getUser: vi.fn(),
  getSession: vi.fn(),
  verifyOtp: vi.fn(),
  updateUser: vi.fn(),
  updateProfile: vi.fn(),
  profile: vi.fn(),
  membership: vi.fn(),
  invitations: vi.fn(),
  names: vi.fn(),
  accept: vi.fn(),
}));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
  useNavigate: () => m.navigate,
}));
vi.mock("@/routes/auth.sign-in", () => ({
  AuthShell: ({
    children,
    title,
    subtitle,
  }: {
    children: ReactNode;
    title: string;
    subtitle: string;
  }) => (
    <main>
      <h1>{title}</h1>
      {subtitle}
      {children}
    </main>
  ),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getUser: m.getUser,
      getSession: m.getSession,
      verifyOtp: m.verifyOtp,
      updateUser: m.updateUser,
    },
    rpc: (name: string, args: unknown) => {
      if (name === "accept_coaching_invitation") return m.accept(args);
      if (name === "pending_coaching_invitation_names") return m.names();
      throw new Error(name);
    },
    from: (table: string) => {
      const query = {
        select: () => query,
        order: () => query,
        eq: () => query,
        update: (data: unknown) => {
          m.updateProfile(data);
          return query;
        },
        limit: () => m.invitations(),
        maybeSingle: () => (table === "organization_members" ? m.membership() : m.profile()),
      };
      return query;
    },
  },
}));
import { Route } from "@/routes/auth.invite";
const Page = Route.options.component as ComponentType;
const org = "10000000-0000-4000-8000-000000000011";
const invitation = "10000000-0000-4000-8000-000000000012";
const alt = "10000000-0000-4000-8000-000000000013";
const user = {
  id: "rep",
  email: "rep@example.test",
  invited_at: "2026-01-01",
  user_metadata: { full_name: "New rep", invited_workspace_id: org },
};
const valid = {
  id: invitation,
  organization_id: org,
  target_user_id: user.id,
  expires_at: "2100-01-01",
  status: "pending",
  role: "member",
};
const host = document.createElement("div");
document.body.append(host);
let root = createRoot(host);
Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { value: true, configurable: true });
beforeEach(() => {
  vi.resetAllMocks();
  sessionStorage.clear();
  m.getUser.mockResolvedValue({ data: { user } });
  m.getSession.mockResolvedValue({ data: { session: { user, access_token: "fixture" } } });
  m.verifyOtp.mockResolvedValue({ data: { user } });
  m.invitations.mockResolvedValue({ data: [valid] });
  m.names.mockResolvedValue({
    data: [{ invitation_id: invitation, workspace_name: "Field team" }],
  });
  m.membership.mockResolvedValue({ data: { organization_id: org, role: "member" } });
  m.accept.mockResolvedValue({ data: { status: "accepted", organization_id: org } });
  m.updateUser.mockResolvedValue({ data: { user } });
  m.profile.mockResolvedValue({ data: { id: user.id } });
});
afterEach(() => {
  act(() => root.unmount());
  root = createRoot(host);
  window.history.replaceState(null, "", "/");
});
async function render(search = "") {
  window.history.replaceState(null, "", "/auth/invite" + search);
  await act(async () =>
    root.render(
      <StrictMode>
        <Page />
      </StrictMode>,
    ),
  );
}
const heading = () => host.querySelector("h1")?.textContent;
const password = () => host.querySelector<HTMLInputElement>("#invite-password");
function fill(value = "long-enough") {
  const input = password()!;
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
it.each([
  "?type=invite&token=otp",
  "?type=invite&token_hash=otp",
  "#type=invite&access_token=fixture",
  "",
])("joins the intended team exactly once from %s", async (path) => {
  await render(path);
  expect(heading()).toBe("Join Field team");
  expect(m.verifyOtp).toHaveBeenCalledTimes(path.startsWith("?") ? 1 : 0);
  expect(window.location.search).not.toContain("otp");
  fill("bad");
  await submit();
  expect(m.accept).not.toHaveBeenCalled();
  fill();
  await submit();
  expect(m.accept).toHaveBeenCalledWith({ p_id: invitation });
  expect(m.accept).toHaveBeenCalledTimes(1);
  expect(m.updateUser).toHaveBeenCalledTimes(1);
  expect(m.updateProfile).toHaveBeenCalledWith({ full_name: "New rep" });
  expect(sessionStorage.getItem("bylda-workspace:rep")).toBe(org);
  expect(sessionStorage.getItem("bylda:workspace-view:rep")).toBe("agent");
  expect(m.navigate).toHaveBeenCalledWith({
    to: "/app/v2",
    search: { area: "home", view: undefined, id: undefined },
    replace: true,
    reloadDocument: true,
  });
});
it.each([
  "#error=expired",
  "?error_code=otp_expired",
  "?type=recovery&token=otp",
  "#access_token=wrong&type=invite",
  "?workspace=broken",
  "?invitation=" + alt,
])("rejects invalid callbacks and mismatched hints %s", async (path) => {
  await render(path);
  expect(heading()).toBe("Invitation unavailable");
  expect(host.querySelector("form")).toBeNull();
  expect(m.updateUser).not.toHaveBeenCalled();
});
it.each([
  { expires_at: "invalid" },
  { expires_at: "2000-01-01" },
  { target_user_id: "other" },
  { status: "revoked" },
])("rejects unavailable invitation %j", async (change) => {
  m.invitations.mockResolvedValue({ data: [{ ...valid, ...change }] });
  m.membership.mockResolvedValue({ data: null });
  await render("#access_token=fixture&type=invite");
  expect(host.querySelector("form")).toBeNull();
  expect(m.updateUser).not.toHaveBeenCalled();
});
it("requires a reviewable workspace name, including after a successful OTP", async () => {
  m.names.mockResolvedValue({ data: [] });
  await render("?type=invite&token=otp");
  expect(host.querySelector("form")).toBeNull();
  expect(m.membership).not.toHaveBeenCalled();
});
it("preserves credentials for an existing user with an explicit invitation", async () => {
  m.getUser.mockResolvedValue({
    data: {
      user: { ...user, invited_at: undefined, user_metadata: { invited_workspace_id: alt } },
    },
  });
  m.membership.mockResolvedValue({ data: { organization_id: org, role: "manager" } });
  await render("?invitation=" + invitation);
  expect(password()).toBeNull();
  await submit();
  expect(m.updateUser).not.toHaveBeenCalled();
  expect(m.updateProfile).not.toHaveBeenCalled();
  expect(sessionStorage.getItem("bylda:workspace-view:rep")).toBe("manager");
});
it("never chooses an arbitrary invitation without a workspace hint", async () => {
  m.getUser.mockResolvedValue({ data: { user: { ...user, user_metadata: {} } } });
  m.invitations.mockResolvedValue({ data: [valid, { ...valid, id: alt, organization_id: alt }] });
  await render();
  expect(host.querySelector("form")).toBeNull();
});
it("returns a verified legacy member to their workspace without changing a password", async () => {
  m.invitations.mockResolvedValue({ data: [] });
  await render();
  expect(password()).toBeNull();
  await submit();
  expect(m.accept).not.toHaveBeenCalled();
  expect(m.updateUser).not.toHaveBeenCalled();
  expect(m.navigate).toHaveBeenCalledOnce();
});
it("blocks acceptance if the account changes in another tab", async () => {
  await render();
  m.getUser.mockResolvedValue({ data: { user: { ...user, id: "other" } } });
  fill();
  await submit();
  expect(m.accept).not.toHaveBeenCalled();
  expect(m.updateUser).not.toHaveBeenCalled();
  expect(host.textContent).toContain("session changed");
});
it("does not change credentials if the inviter revoked access", async () => {
  await render();
  fill();
  m.accept.mockResolvedValue({ data: { status: "revoked" } });
  await submit();
  expect(m.updateUser).not.toHaveBeenCalled();
  expect(host.textContent).toContain("revoked");
  expect(m.navigate).not.toHaveBeenCalled();
});
it("retries only unfinished operations after membership or profile failure", async () => {
  await render();
  fill();
  m.membership.mockResolvedValueOnce({ data: null });
  m.profile.mockResolvedValueOnce({ error: { message: "offline" } });
  await submit();
  expect(m.updateUser).not.toHaveBeenCalled();
  expect(m.navigate).not.toHaveBeenCalled();
  await submit();
  expect(host.textContent).toContain("password was saved");
  expect(password()).toBeNull();
  expect(m.navigate).not.toHaveBeenCalled();
  await submit();
  expect(m.accept).toHaveBeenCalledTimes(1);
  expect(m.updateUser).toHaveBeenCalledTimes(1);
  expect(m.profile).toHaveBeenCalledTimes(2);
  expect(m.navigate).toHaveBeenCalledTimes(1);
});
it("distinguishes an interrupted check from an expired invitation", async () => {
  m.names.mockResolvedValue({ error: { message: "connection failed" } });
  await render();
  expect(host.textContent).toContain("Retry invitation check");
  expect(host.textContent).not.toContain("expired");
  expect(m.membership).not.toHaveBeenCalled();
});
