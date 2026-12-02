function utcDate(value: unknown) {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value)
  )
    throw new Error("Use complete UTC timestamps for an aligned source window.");
  const date = new Date(value),
    canonical = value.includes(".") ? value : value.replace("Z", ".000Z");
  if (!Number.isFinite(date.getTime()) || date.toISOString() !== canonical)
    throw new Error("Invalid reporting calendar date.");
  return date;
}
export function reportingWindow(
  daysValue: unknown,
  startValue?: unknown,
  endValue?: unknown,
  now = new Date(),
) {
  let days = daysValue === undefined ? 30 : Number(daysValue);
  if (!Number.isInteger(days) || days < 1 || days > 365)
    throw new Error("Choose a reporting window between 1 and 365 days.");
  let periodEnd = new Date(now),
    periodStart = new Date(periodEnd.getTime() - days * 86400000);
  if (startValue !== undefined || endValue !== undefined) {
    periodStart = utcDate(startValue);
    periodEnd = utcDate(endValue);
    const duration = periodEnd.getTime() - periodStart.getTime();
    if (duration <= 0 || duration > 365 * 86400000 || periodEnd > now)
      throw new Error("Choose a completed source window of up to 365 days.");
    days = Math.ceil(duration / 86400000);
  }
  return { days, periodStart, periodEnd };
}
