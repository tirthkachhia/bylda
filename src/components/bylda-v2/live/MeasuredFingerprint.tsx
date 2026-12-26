import { CircleAlert, LoaderCircle, Radar } from "lucide-react";
import { landscapeFingerprint } from "@/lib/bylda-v2/landscape";
import { core } from "@/lib/bylda-v2/coaching";
import { rate } from "@/lib/bylda-v2/objectives";
import { FingerprintGlyph } from "../visualizations";
import "./live-charts.css";

export function MeasuredFingerprint({
  rows,
  pending,
  unavailable,
}: {
  rows: Parameters<typeof landscapeFingerprint>[0];
  pending?: boolean;
  unavailable?: boolean;
}) {
  const values = landscapeFingerprint(rows);
  if (!core.some((key) => rate(values[key]) !== null)) {
    const Icon = pending ? LoaderCircle : unavailable ? CircleAlert : Radar;
    const label = pending ? "Loading" : unavailable ? "Unavailable" : "No data";
    return (
      <span className="b2-fingerprint-placeholder" data-loading={pending || undefined}>
        <Icon size={22} aria-hidden />
        <small>{label}</small>
      </span>
    );
  }
  return <FingerprintGlyph values={values} axes={core} />;
}
