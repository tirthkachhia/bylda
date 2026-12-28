const invalid = "Choose a valid original call time in the past.";
const localPattern = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)(?::(\d\d)(?:\.(\d{1,3}))?)?$/;

function parts(value: string) {
  const match = localPattern.exec(value);
  if (!match) throw new Error(invalid);
  const [, y, m, d, h, min, sec = "00", ms = "0"] = match;
  const iso =
    y + "-" + m + "-" + d + "T" + h + ":" + min + ":" + sec + "." + ms.padEnd(3, "0") + "Z";
  const stamp = Date.parse(iso);
  if (+y < 1900 || !Number.isFinite(stamp) || new Date(stamp).toISOString() !== iso)
    throw new Error(invalid);
  return stamp;
}

// Browser datetime-local values can be skipped or repeated across clock changes.
// Require an explicit offset for ambiguous times, never guess which hour was intended.
export function originalTime(value: string, requireZone = false, now = Date.now()) {
  const match = /(Z|([+-])(\d\d):?(\d\d))$/.exec(value);
  const wallTime = parts(match ? value.slice(0, match.index) : value);
  let stamp: number;
  if (match) {
    const h = Number(match[3] ?? 0),
      m = Number(match[4] ?? 0);
    if (h > 14 || m > 59 || (h === 14 && m > 0) || (match[2] === "-" && !h && !m))
      throw new Error(invalid);
    stamp = wallTime - (match[2] === "-" ? -1 : 1) * (h * 60 + m) * 60000;
  } else {
    if (requireZone) throw new Error("Include a time zone on every start time.");
    stamp = Date.parse(value);
    const wall = (t: number) => t - new Date(t).getTimezoneOffset() * 60000;
    if (wall(stamp) !== wallTime) throw new Error(invalid);
    const offset = new Date(stamp).getTimezoneOffset();
    const change = new Date(stamp + 86400000).getTimezoneOffset() - offset;
    if (change > 0 && wall(stamp + change * 60000) === wallTime)
      throw new Error(
        "This hour occurs twice. Leave it blank and confirm from a time-zoned call log.",
      );
  }
  if (stamp > now) throw new Error(invalid);
  return new Date(stamp).toISOString();
}
