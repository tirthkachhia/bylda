// Only analyze_once can resume a separate behavior stage. Accept a complete
// leading insights object; never close broken JSON or retain partial events.
export function completeInsightsPrefix(raw: string, parameters: Record<string, unknown>) {
  if (raw.length > 250_000) return;
  const prefix = /^\s*\{\s*"insights"\s*:\s*(?=\{)/.exec(raw);
  if (!prefix) return;
  const props = parameters.properties as { insights?: { required?: unknown } } | undefined;
  const required = props?.insights?.required;
  if (!Array.isArray(required) || !required.includes("summary")) return;
  const start = prefix[0].length;
  let quoted = false,
    depth = 0;
  for (let i = start; i < raw.length; i++) {
    const ch = raw[i];
    if (quoted) {
      if (ch === "\\") i++;
      else if (ch === '"') quoted = false;
    } else if (ch === '"') quoted = true;
    else if (ch === "{") depth++;
    else if (ch === "}" && --depth === 0) {
      const tail = raw.slice(i + 1);
      if (!/^\s*,\s*"(?:context|dimensions|decision_turn_ids|final_state|events)"\s*:/.test(tail))
        return;
      try {
        const insights = JSON.parse(raw.slice(start, i + 1));
        if (
          typeof insights.summary === "string" &&
          insights.summary.trim() &&
          required.every(
            (key) =>
              typeof key === "string" && Object.hasOwn(insights, key) && insights[key] != null,
          )
        )
          return { insights };
      } catch {
        return;
      }
      return;
    }
  }
}
