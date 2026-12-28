import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({
  session: null as null | { user: { id: string; email: string } },
  listener: null as null | ((event: string, session: unknown) => void),
  delay: null as null | Promise<void>,
  repLinks: null as null | string[],
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: state.session } }),
      onAuthStateChange: (listener: typeof state.listener) => {
        state.listener = listener;
        return { data: { subscription: { unsubscribe: vi.fn() } } };
      },
      signOut: async () => ({ error: null }),
    },
    from: (table: string) => {
      let columns: string[] = [];
      const q = {
        select: (fields: string) => {
          columns = fields.split(",").map((field) => field.trim());
          return q;
        },
        eq: (field: string) =>
          table === "reps" && field === "status"
            ? { data: state.repLinks?.map((organization_id) => ({ organization_id })) ?? [] }
            : q,
        order: async () => {
          if (state.delay) await state.delay;
          if (state.repLinks)
            return {
              data: [
                { organization_id: "personal", role: "owner" },
                { organization_id: "invited", role: "member" },
              ],
            };
          return {
            data: [
              { organization_id: "personal", role: "member" },
              {
                organization_id: "real-org",
                role: "manager",
                organizations: { id: "real-org", name: "Real workspace" },
              },
            ],
            error: null,
          };
        },
        limit: () => q,
        maybeSingle: async () => {
          if (state.delay) await state.delay;
          return {
            data:
              table === "profiles"
                ? {
                    id: "real-user",
                    full_name: "Real member",
                    email: "real@example.invalid",
                    avatar_url: columns.includes("avatar_url")
                      ? "data:image/jpeg;base64,/9j/"
                      : null,
                  }
                : {
                    organization_id: "real-org",
                    organizations: { id: "real-org", name: "Real workspace" },
                  },
            error: null,
          };
        },
      };
      return q;
    },
  },
}));
import { AuthProvider, useAuth } from "../auth";
import { ProfilePhoto } from "@/components/app/ProfilePhoto";
import { guestStore } from "../guest";
Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { value: true, configurable: true });
const host = document.createElement("div");
document.body.append(host);
let root = createRoot(host);
function Identity() {
  const auth = useAuth();
  return (
    <div>
      {auth.user?.id ?? "signed-out"} / {auth.currentOrgId ?? "no-org"}
    </div>
  );
}
beforeEach(() => {
  state.session = null;
  state.repLinks = null;
  state.delay = null;
  guestStore.enable();
});
afterEach(() => {
  act(() => root.unmount());
  root = createRoot(host);
  guestStore.disable();
});
it("does not turn retired guest state into an authenticated MVP user", async () => {
  await act(async () =>
    root.render(
      <AuthProvider>
        <Identity />
      </AuthProvider>,
    ),
  );
  expect(host.textContent).toBe("signed-out / no-org");
  expect(guestStore.get().isGuest).toBe(false);
});
it("uses only the real session and membership when retired guest state exists", async () => {
  state.session = { user: { id: "real-user", email: "real@example.invalid" } };
  await act(async () =>
    root.render(
      <AuthProvider>
        <Identity />
      </AuthProvider>,
    ),
  );
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 5));
  });
  expect(host.textContent).toBe("real-user / real-org");
  expect(guestStore.get().isGuest).toBe(false);
});

it("loads the saved photo into Profile on a fresh session and clears it on sign-out", async () => {
  state.session = { user: { id: "real-user", email: "real@example.invalid" } };
  await act(async () =>
    root.render(
      <AuthProvider>
        <ProfilePhoto />
      </AuthProvider>,
    ),
  );
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 5));
  });
  expect(host.querySelector('img[alt="Your profile"]')?.getAttribute("src")).toBe(
    "data:image/jpeg;base64,/9j/",
  );
  act(() => state.listener!("SIGNED_OUT", null));
  expect(host.querySelector("img")).toBeNull();
});

it("does not restore a signed-out user's workspace from an in-flight profile read", async () => {
  let release!: () => void;
  state.delay = new Promise<void>((resolve) => {
    release = resolve;
  });
  state.session = { user: { id: "real-user", email: "real@example.invalid" } };
  await act(async () =>
    root.render(
      <AuthProvider>
        <Identity />
      </AuthProvider>,
    ),
  );
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 5));
  });
  act(() => state.listener!("SIGNED_OUT", null));
  await act(async () => {
    release();
  });
  expect(host.textContent).toBe("signed-out / no-org");
});
it("loads membership after signing in without reloading the page", async () => {
  await act(async () =>
    root.render(
      <AuthProvider>
        <Identity />
      </AuthProvider>,
    ),
  );
  act(() =>
    state.listener!("SIGNED_IN", { user: { id: "real-user", email: "real@example.invalid" } }),
  );
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 5));
  });
  expect(host.textContent).toBe("real-user / real-org");
});

it.each([
  [["invited"], null, "invited"],
  [["invited"], "personal", "personal"],
  [["invited"], "revoked", "invited"],
  [["other"], null, "personal"],
  [[], null, "personal"],
] as [string[], string | null, string][])(
  "restores only a verified rep workspace on a fresh tab (%j, %s)",
  async (links, preferred, expected) => {
    state.repLinks = links;
    const key = "bylda-workspace:test-rep";
    if (preferred) sessionStorage.setItem(key, preferred);
    state.session = { user: { id: "test-rep", email: "rep@example.invalid" } };
    try {
      await act(async () =>
        root.render(
          <AuthProvider>
            <Identity />
          </AuthProvider>,
        ),
      );
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 5));
      });
      expect(host.textContent).toBe("test-rep / " + expected);
    } finally {
      sessionStorage.removeItem(key);
    }
  },
);
