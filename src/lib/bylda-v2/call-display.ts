import { callTitle, formatDuration, type CoachingCall } from "@/lib/coaching/calls";

export function callName(call: CoachingCall) {
  const title = callTitle(call);
  return title.startsWith("Call · ")
    ? "Call #" + call.id.replaceAll("-", "").slice(-6).toUpperCase()
    : title;
}
export function lengthLabel(call: CoachingCall) {
  if (call.duration && call.duration > 0) return formatDuration(call.duration);
  return "Unknown";
}
