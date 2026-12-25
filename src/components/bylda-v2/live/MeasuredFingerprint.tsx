import { landscapeFingerprint } from "@/lib/bylda-v2/landscape";
import { core } from "@/lib/bylda-v2/coaching";
import { rate } from "@/lib/bylda-v2/objectives";
import { FingerprintGlyph } from "../visualizations";
import "./live-charts.css";

export function MeasuredFingerprint({
  rows,
  pending,
}: {
  rows: Parameters<typeof landscapeFingerprint>[0];
  pending?: boolean;
}) {
  const values = landscapeFingerprint(rows);
  if (!core.some((key) => rate(values[key]) !== null)) {
    return <small className="b2-meta">{pending ? "Checking…" : "No measured behaviors"}</small>;
  }
  return <FingerprintGlyph values={values} axes={core} />;
}
