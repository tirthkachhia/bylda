import { useEffect, useRef } from "react";

const refreshInterval = 60_000;

/** Check live data only while its view is visible. Returning to a stale tab catches up once. */
export function useVisibleRefresh(enabled: boolean, refresh: () => void) {
  const currentRefresh = useRef(refresh);
  useEffect(() => {
    currentRefresh.current = refresh;
  }, [refresh]);

  useEffect(() => {
    if (!enabled) return;
    let lastRefresh = Date.now();
    let timer: number | undefined;
    function schedule() {
      window.clearTimeout(timer);
      if (document.visibilityState !== "visible") return;
      timer = window.setTimeout(tick, Math.max(0, refreshInterval - (Date.now() - lastRefresh)));
    }
    function tick() {
      if (document.visibilityState !== "visible") return;
      lastRefresh = Date.now();
      currentRefresh.current();
      schedule();
    }
    document.addEventListener("visibilitychange", schedule);
    schedule();
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", schedule);
    };
  }, [enabled]);
}
