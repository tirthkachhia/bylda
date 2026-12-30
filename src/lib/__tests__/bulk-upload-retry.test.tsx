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
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});
it.each(["storage", "receipt"])(
  "retries only the failed row after losing the %s response",
  async (failure) => {
    vi.stubEnv("VITE_AUDIO_TRANSCRIPTION_VERIFIED", failure === "storage" ? "false" : "true");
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
      expect(host.textContent?.includes("Audio transcription is having issues")).toBe(
        failure === "storage",
      );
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
it("preflights a mixed batch, allows removing individual rows and correcting time before any transfer", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const busy = vi.fn();
  deps.invoke
    .mockResolvedValueOnce({ data: { transcript_available: true }, error: null })
    .mockResolvedValueOnce({ data: null, error: null });
  try {
    await act(async () =>
      root.render(
        <BulkCallUpload
          organizationId="org"
          userId="user"
          repId="rep"
          repName="Pilot"
          onImported={vi.fn()}
          onBusyChange={busy}
        />,
      ),
    );
    const pick = host.querySelector<HTMLInputElement>("input[type=file]")!;
    const choose = async (...files: File[]) => {
      Object.defineProperty(pick, "files", { value: files, configurable: true });
      await act(async () => {
        pick.dispatchEvent(new Event("change", { bubbles: true }));
        await vi.waitFor(() => expect(busy).toHaveBeenLastCalledWith(false));
      });
    };
    const content = "Rep: How is it going?\nBuyer: Good.";
    const transcript = new File([content], "meeting.txt");
    Object.defineProperty(transcript, "text", { value: async () => content });
    await choose(transcript);
    const consent = host.querySelector<HTMLInputElement>("input[type=checkbox]")!;
    act(() => consent.click());
    await choose(transcript, new File(["bad"], "file.bmp"));
    expect(host.textContent).toContain("Same name and size");
    expect(host.textContent).toContain("Invalid files are skipped");
    expect(consent.checked).toBe(false);
    for (const label of ["Remove meeting.txt", "Remove file.bmp"]) {
      act(() =>
        host.querySelector<HTMLButtonElement>('button[aria-label="' + label + '"]')!.click(),
      );
    }
    expect(host.querySelectorAll("li")).toHaveLength(1);
    act(() => consent.click());
    const upload = [...host.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Upload 1 file"),
    )!;
    const time = host.querySelector<HTMLInputElement>("input[type=datetime-local]")!;
    const change = (value: string) =>
      act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
          time,
          value,
        );
        time.dispatchEvent(new Event("input", { bubbles: true }));
      });
    change("2099-01-01T15:00");
    expect(upload.disabled).toBe(true);
    expect(time.getAttribute("aria-invalid")).toBe("true");
    expect(host.textContent).toContain("in the past");
    expect(deps.invoke).not.toHaveBeenCalled();
    change("2020-06-01T15:00");
    expect(upload.disabled).toBe(false);
    await act(async () => upload.click());
    expect(deps.upload).not.toHaveBeenCalled();
    expect(deps.invoke.mock.calls[0][1].body).toMatchObject({
      rep_id: "rep",
      transcript: content,
      consent: true,
      started_at: new Date("2020-06-01T15:00").toISOString(),
    });
    expect(host.textContent).toContain("1 call saved");
    expect(host.textContent).toContain("couldn’t confirm analysis");
    expect(host.textContent).toContain("Open call review");
    expect(host.textContent).not.toContain("analysis queued");
    expect(busy.mock.calls.flat()).toEqual([true, false, true, false, true, false]);
  } finally {
    act(() => root.unmount());
    host.remove();
  }
});
it("protects in-flight uploads and releases the page once processing is queued", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const busy = vi.fn();
  let finish!: () => void;
  deps.upload.mockImplementation((_path, _file, _type, report) => {
    report(1, 4);
    return new Promise((resolve) => {
      finish = () => resolve({ error: null });
    });
  });
  deps.invoke.mockResolvedValue({ data: { coaching_stage: "queued" }, error: null });
  try {
    await act(async () =>
      root.render(
        <BulkCallUpload
          organizationId="org"
          userId="user"
          repId="rep"
          repName="Pilot"
          onImported={vi.fn()}
          onBusyChange={busy}
        />,
      ),
    );
    const pick = host.querySelector<HTMLInputElement>("input[type=file]")!;
    Object.defineProperty(pick, "files", { value: [new File(["demo"], "call.m4a")] });
    await act(async () => {
      pick.dispatchEvent(new Event("change", { bubbles: true }));
    });
    act(() => host.querySelector<HTMLInputElement>("input[type=checkbox]")!.click());
    const button = [...host.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Upload 1 file"),
    )!;
    await act(async () => button.click());
    expect(pick.disabled).toBe(true);
    expect(busy).toHaveBeenLastCalledWith(true);
    expect(host.querySelector("[role=progressbar]")?.getAttribute("aria-valuenow")).toBe("25");
    expect(host.textContent).toContain("Uploading · 25%");
    expect(host.querySelector("button[aria-label^=Remove]")).toBeNull();
    expect(window.dispatchEvent(new Event("beforeunload", { cancelable: true }))).toBe(false);
    await act(async () => finish());
    expect(busy).toHaveBeenLastCalledWith(false);
    expect(pick.disabled).toBe(false);
    expect(host.textContent).toContain("transcription queued");
    expect(host.querySelector("[role=progressbar]")).toBeNull();
    expect(window.dispatchEvent(new Event("beforeunload", { cancelable: true }))).toBe(true);
  } finally {
    act(() => root.unmount());
    host.remove();
  }
});

it("keeps a mixed batch moving behind a stalled file and retries only failed calls under the original reps", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const onImported = vi.fn();
  const reps = [
    { id: "a", name: "A" },
    { id: "b", name: "B" },
  ];
  const render = (repId: string) =>
    act(() =>
      root.render(
        <BulkCallUpload
          embedded
          representatives={reps}
          organizationId="org"
          userId="u"
          repId={repId}
          repName={repId.toUpperCase()}
          onImported={onImported}
        />,
      ),
    );
  const button = (text: string) =>
    [...host.querySelectorAll("button")].find((b) => b.textContent?.includes(text))!;
  const consent = () => host.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
  let finish!: () => void;
  deps.upload.mockResolvedValue({ error: null }).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = () => resolve({ error: null });
      }),
  );
  const failure = { data: null, error: new Error("lost receipt") };
  deps.invoke
    .mockResolvedValue({ data: { coaching_stage: "queued" }, error: null })
    .mockResolvedValueOnce(failure)
    .mockResolvedValueOnce(failure);
  try {
    render("a");
    const pick = host.querySelector<HTMLInputElement>('input[type="file"]')!;
    expect(pick.multiple).toBe(true);
    const files = ["a", "bb", "ccc", "dddd", "eeeee"].map(
      (name) => new File([name], name + ".mp3"),
    );
    Object.defineProperty(pick, "files", { value: [...files, files[0]] });
    await act(async () => {
      pick.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(host.querySelectorAll("li")).toHaveLength(5);
    expect(host.textContent).toContain("skipped 1 copy");
    act(() => consent().click());
    render("b");
    expect(consent().checked).toBe(false);
    const override = host.querySelector<HTMLSelectElement>(
      'select[aria-label="Representative for bb.mp3"]',
    )!;
    act(() => {
      override.value = "a";
      override.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const time = host.querySelector<HTMLInputElement>(
      'input[aria-label="Call time for eeeee.mp3"]',
    )!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
        time,
        "2099-01-01T15:00",
      );
      time.dispatchEvent(new Event("input", { bubbles: true }));
    });
    act(() => consent().click());
    await act(async () => button("Upload 4 files").click());
    expect(deps.invoke).toHaveBeenCalledTimes(3);
    expect(onImported).not.toHaveBeenCalled();
    expect(deps.invoke.mock.calls.map(([, o]) => o.body.rep_id)).toEqual(["a", "b", "b"]);
    await act(async () => finish());
    expect(onImported).toHaveBeenCalledTimes(1);
    expect(deps.upload).toHaveBeenCalledTimes(4);
    render("a");
    expect(button("Retry failed (2)").disabled).toBe(true);
    act(() => consent().click());
    await act(async () => button("Retry failed (2)").click());
    expect(deps.upload).toHaveBeenCalledTimes(4);
    expect(deps.invoke.mock.calls.slice(4)).toEqual(deps.invoke.mock.calls.slice(0, 2));
    expect(onImported).toHaveBeenCalledTimes(2);
    expect(host.textContent).toContain("4 calls saved");
    expect(host.textContent).toContain("in the past");
  } finally {
    act(() => root.unmount());
    host.remove();
  }
});
