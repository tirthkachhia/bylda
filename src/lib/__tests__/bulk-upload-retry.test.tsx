import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";

const deps = vi.hoisted(() => ({ upload: vi.fn(), invoke: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { functions: { invoke: deps.invoke } },
}));
vi.mock("@/lib/coaching/upload-audio", () => ({ uploadCallAudio: deps.upload }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
}));
import { BulkCallUpload } from "@/components/app/coaching/BulkCallUpload";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});
it.each(["storage", "receipt"])(
  "retries only the failed row after losing the %s response",
  async (failure) => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const ok = { error: null, data: { coaching_stage: "queued" } };
    deps.upload.mockResolvedValue({ error: null });
    deps.invoke.mockResolvedValue(ok);
    if (failure === "storage") deps.upload.mockResolvedValueOnce({ error: { message: "network" } });
    else deps.invoke.mockResolvedValueOnce({ data: null, error: new Error("timeout") });
    try {
      await act(async () =>
        root.render(
          <BulkCallUpload
            organizationId="org"
            userId="user"
            repId="rep"
            repName="Pilot"
            onImported={vi.fn()}
          />,
        ),
      );
      const pick = host.querySelector<HTMLInputElement>('input[type="file"]')!;
      const files = [
        new File(["first"], "first.mp3"),
        new File(["second"], "ok.wav"),
        new File(["bad"], "bad.bmp"),
      ];
      Object.defineProperty(pick, "files", { value: files });
      await act(async () => {
        pick.dispatchEvent(new Event("change", { bubbles: true }));
      });
      const consent = host.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
      act(() => consent.click());
      const upload = Array.from(host.querySelectorAll("button")).find((el) =>
        el.textContent?.includes("Upload 2"),
      )!;
      await act(async () => upload.click());
      expect(host.querySelectorAll("button[aria-label^=Retry]")).toHaveLength(1);
      const retry = host.querySelector<HTMLButtonElement>('button[aria-label="Retry first.mp3"]')!;
      act(() => consent.click());
      expect(retry.disabled).toBe(true);
      act(() => consent.click());
      await act(async () => retry.click());
      expect(host.querySelector("button[aria-label^=Retry]")).toBeNull();
      expect(deps.upload).toHaveBeenCalledTimes(failure === "storage" ? 3 : 2);
      expect(deps.invoke).toHaveBeenCalledTimes(failure === "storage" ? 2 : 3);
      if (failure === "storage") {
        expect(deps.upload.mock.calls[2][0]).toEqual(deps.upload.mock.calls[0][0]);
        expect(deps.upload.mock.calls[2][1]).toBe(files[0]);
      } else expect(deps.invoke.mock.calls[2]).toEqual(deps.invoke.mock.calls[0]);
      expect(
        deps.invoke.mock.calls.filter(([, opts]) => opts.body.recording_name === "ok.wav"),
      ).toHaveLength(1);
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  },
);
