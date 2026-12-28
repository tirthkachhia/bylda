import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useVisibleRefresh } from "./use-visible-refresh";

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let visible: DocumentVisibilityState;

function Refresh({ enabled, run }: { enabled: boolean; run: () => void }) {
  useVisibleRefresh(enabled, run);
  return null;
}

function visibility(next: DocumentVisibilityState) {
  visible = next;
  act(() => document.dispatchEvent(new Event("visibilitychange")));
}

function advance(ms: number) {
  act(() => vi.advanceTimersByTime(ms));
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  visible = "visible";
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visible);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("polls once per minute in the foreground and uses the latest callback without resetting the timer", () => {
  const first = vi.fn();
  const latest = vi.fn();
  act(() => root.render(<Refresh enabled run={first} />));
  advance(30_000);
  act(() => root.render(<Refresh enabled run={latest} />));
  advance(29_999);
  expect(latest).not.toHaveBeenCalled();
  advance(1);
  expect(first).not.toHaveBeenCalled();
  expect(latest).toHaveBeenCalledTimes(1);
  advance(60_000);
  expect(latest).toHaveBeenCalledTimes(2);
});

it("stops while hidden and catches up only once when the tab returns", () => {
  const run = vi.fn();
  act(() => root.render(<Refresh enabled run={run} />));
  advance(10_000);
  visibility("hidden");
  advance(300_000);
  expect(run).not.toHaveBeenCalled();
  visibility("visible");
  advance(1);
  expect(run).toHaveBeenCalledTimes(1);
  visibility("hidden");
  visibility("visible");
  advance(59_998);
  expect(run).toHaveBeenCalledTimes(1);
  advance(1);
  expect(run).toHaveBeenCalledTimes(2);
});

it("pauses automatic work during an interaction and clears its timer when disabled", () => {
  const run = vi.fn();
  act(() => root.render(<Refresh enabled run={run} />));
  advance(50_000);
  act(() => root.render(<Refresh enabled={false} run={run} />));
  advance(300_000);
  expect(run).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
  act(() => root.render(<Refresh enabled run={run} />));
  advance(60_000);
  expect(run).toHaveBeenCalledTimes(1);
});
