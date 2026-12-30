export type Pressure = {
  reason: "quota" | "access" | "rate_limit" | "upstream" | "transport" | "window";
  http?: number;
  seconds: number;
  limit?: string;
  requestsPerDay?: number;
};
// Never retain provider messages, request bodies, headers or transcript fragments.
export async function audioPressure(response: Response): Promise<Pressure | undefined> {
  const http = response.status;
  if (http === 401 || http === 403) return { reason: "access", http, seconds: 3600 };
  if (http !== 429 && http < 500 && http !== 408) return;
  const header = response.headers.get("retry-after") ?? "";
  const delay = /^\d+(?:\.\d+)?$/.test(header)
    ? Number(header)
    : (Date.parse(header) - Date.now()) / 1000;
  const seconds = Number.isFinite(delay) ? Math.max(0, Math.min(86400, Math.ceil(delay))) : 0;
  if (http !== 429) return { reason: "upstream", http, seconds };
  const err = (
    await response
      .clone()
      .json()
      .catch(() => null)
  )?.error;
  const quota = [
    "insufficient_quota",
    "billing_hard_limit_reached",
    "billing_not_active",
    "credit_balance_exhausted",
    "organization_usage_limit_exceeded",
    "organization_spend_limit_exceeded",
    "project_spend_limit_exceeded",
    "api_key_spend_limit_exceeded",
  ].some((v) => err?.type === v || err?.code === v);
  const limit = String(err?.message ?? "")
    .match(
      /\b(TPD|RPD|RPM|TPM|requests per day|tokens per day|requests per min(?:ute)?|tokens per min(?:ute)?)\b/i,
    )?.[0]
    .toLowerCase();
  const rpd = limit === "rpd" || limit === "requests per day";
  const value = rpd
    ? Number(
        String(err?.message ?? "")
          .match(/\blimit\s*[:=]?\s*([\d,]+)/i)?.[1]
          ?.replaceAll(",", ""),
      )
    : NaN;
  const requestsPerDay =
    Number.isSafeInteger(value) && value > 0 && value <= 100000000 ? value : undefined;
  return { reason: quota ? "quota" : "rate_limit", http, seconds, limit, requestsPerDay };
}
