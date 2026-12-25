import "./interpretation.css";

export function Interpretation({ text }: { text?: string | null }) {
  if (!text?.trim()) return null;
  return (
    <div className="bylda-interpretation">
      <span>AI interpretation</span>
      <p>{text.trim()}</p>
    </div>
  );
}
