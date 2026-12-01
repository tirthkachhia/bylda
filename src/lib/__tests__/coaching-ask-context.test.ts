import { describe, expect, it, vi } from "vitest";
import {
  authorizeAskContext,
  isAskUuid,
  parseAskScope,
} from "../../../supabase/functions/_shared/coaching/ask-context";

const org = "10000000-0000-4000-8000-000000000001";
const user = "20000000-0000-4000-8000-000000000001";
const rep = "30000000-0000-4000-8000-000000000001";
const peer = "30000000-0000-4000-8000-000000000002";
const call = "40000000-0000-4000-8000-000000000001";

function client({
  verified = true,
  assuranceError = false,
  linked = true,
  allowed = true,
  repError = false,
} = {}) {
  const filters: Record<string, string> = {};
  const query = {
    select: vi.fn(() => query),
    eq: vi.fn((key: string, value: string) => {
      filters[key] = value;
      return query;
    }),
    maybeSingle: vi.fn(async () => ({
      data:
        linked && filters.organization_id === org && filters.user_id === user ? { id: rep } : null,
      error: repError ? new Error("offline") : null,
    })),
  };
  return {
    rpc: vi.fn(async (name: string) => ({
      data: name === "coaching_session_verified" ? verified : allowed,
      error: assuranceError ? new Error("offline") : null,
    })),
    from: vi.fn(() => query),
    query,
  };
}

describe("Ask server scope authorization", () => {
  it("derives a missing personal rep from the authenticated org/user, never from visible peers", async () => {
    const db = client();
    await expect(authorizeAskContext(db, org, user, { kind: "personal" })).resolves.toEqual({
      repId: rep,
      scopeKey: `personal::${rep}`,
    });
    expect(db.from).toHaveBeenCalledWith("reps");
    expect(db.query.eq.mock.calls).toEqual([
      ["organization_id", org],
      ["user_id", user],
    ]);
  });

  it("uses the same history key for explicit and server-derived personal scopes", async () => {
    const explicit = await authorizeAskContext(client(), org, user, { kind: "personal" }, rep);
    const inferred = await authorizeAskContext(client(), org, user, { kind: "personal" });
    expect(explicit).toEqual(inferred);
  });

  it("rejects personal scope without a linked identity, even when workspace evidence is visible", async () => {
    await expect(
      authorizeAskContext(client({ linked: false }), org, user, { kind: "personal" }),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("does not let a manager relabel another visible rep as personal", async () => {
    await expect(
      authorizeAskContext(client(), org, user, { kind: "personal" }, peer),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("checks enrolled MFA before reading any personal identity or evidence", async () => {
    const db = client({ verified: false });
    await expect(authorizeAskContext(db, org, user, { kind: "personal" })).rejects.toMatchObject({
      status: 403,
    });
    expect(db.from).not.toHaveBeenCalled();
  });

  it.each([{ assuranceError: true }, { repError: true }])(
    "fails visibly on access service errors: %j",
    async (options) => {
      await expect(
        authorizeAskContext(client(options), org, user, { kind: "personal" }),
      ).rejects.toMatchObject({ status: 503 });
    },
  );

  it("checks requested representative scope through the existing RLS authority", async () => {
    const db = client();
    await expect(authorizeAskContext(db, org, user, { kind: "reports" }, peer)).resolves.toEqual({
      repId: peer,
      scopeKey: `reports::${peer}`,
    });
    expect(db.rpc).toHaveBeenCalledWith("coaching_can_view_rep", { org, rep: peer });
    await expect(
      authorizeAskContext(client({ allowed: false }), org, user, { kind: "calls" }, peer),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("distinguishes an inaccessible call from an authorized call with no usable evidence", async () => {
    const db = client({ allowed: false });
    await expect(
      authorizeAskContext(db, org, user, { kind: "call", id: call }),
    ).rejects.toMatchObject({ status: 404 });
    expect(db.rpc).toHaveBeenCalledWith("coaching_can_view_call", { org, target: call });
  });

  it("keeps organization-wide scopes under the caller's existing RLS", async () => {
    const db = client();
    await expect(authorizeAskContext(db, org, user, { kind: "workspace" })).resolves.toEqual({
      repId: undefined,
      scopeKey: "workspace::",
    });
    expect(db.from).not.toHaveBeenCalled();
    expect(db.rpc).toHaveBeenCalledTimes(1);
  });
});

describe("Ask request validation", () => {
  it.each([
    [{ kind: "call", id: "-".repeat(36) }, undefined],
    [{ kind: "report" }, undefined],
    [{ kind: "workspace", id: call }, undefined],
    [{ kind: "personal" }, "invalid-rep"],
    [{ kind: "calls" }, ""],
    [null, undefined],
    [{ kind: "admin" }, undefined],
    [{ kind: ["calls"] }, undefined],
  ])("rejects malformed scopes/filters before a query: %j", (scope, repId) => {
    expect(() => parseAskScope(scope, repId)).toThrow("Invalid question scope");
  });

  it("accepts contextual IDs and nullable optional rep filters", () => {
    expect(parseAskScope({ kind: "call", id: call }, null)).toEqual({ kind: "call", id: call });
    expect(isAskUuid(org)).toBe(true);
    expect(isAskUuid("a".repeat(36))).toBe(false);
  });
});
