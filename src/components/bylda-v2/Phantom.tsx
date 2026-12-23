import { memo } from "react";
import { House, AudioLines, ChartNoAxesCombined, Target, Files } from "lucide-react";
import type { Destination } from "./context";

export function AreaIcon({ area }: { area: Destination }) {
  const Icon =
    area === "home"
      ? House
      : area === "calls"
        ? AudioLines
        : area === "intelligence"
          ? ChartNoAxesCombined
          : area === "development"
            ? Target
            : Files;
  return <Icon size={19} strokeWidth={1.8} aria-hidden />;
}

export function Wordmark() {
  return (
    <span className="ph-brand">
      <img src="/phantom.svg" alt="" width="36" height="36" />
      Bylda
    </span>
  );
}

// A folded family of curves. Only the parent layer moves, keeping the paths static.
export const Signal = memo(function Signal() {
  return (
    <svg aria-hidden="true" className="ph-signal" viewBox="0 0 460 360" preserveAspectRatio="none">
      <defs>
        <linearGradient id="ph-spectrum" x1="0" y1=".7" x2="1" y2=".2">
          <stop stopColor="#3648fa" stopOpacity="0" />
          <stop offset=".4" stopColor="#3558ff" />
          <stop offset=".7" stopColor="#65aaff" />
          <stop offset="1" stopColor="#75f5ff" />
        </linearGradient>
      </defs>
      {Array.from({ length: 68 }, (_, i) => {
        const t = i / 67;
        return (
          <path
            key={i}
            fill="none"
            stroke="url(#ph-spectrum)"
            strokeWidth={0.8}
            opacity={0.2 + 0.47 * t}
            d={`M-5 ${302 + t * 132} C160 ${188 + t * 340} 226 ${520 - t * 495} 330 ${200 + t * 64} S414 ${-94 + t * 362} 514 ${98 - t * 108}`}
          />
        );
      })}
    </svg>
  );
});
