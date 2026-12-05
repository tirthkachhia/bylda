type ReadEnv = (key: string) => string | undefined;
export type Sender = {
  provider: "google" | "resend" | "sendgrid";
  key: string;
  from: string;
  email: string;
  name?: string;
  replyTo: string;
  user?: string;
};
const emailPattern = /^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/;
function mailbox(value: string) {
  if (/[\r\n]/.test(value)) return null;
  const named = /^(.*?)\s*<([^<>]+)>$/.exec(value.trim());
  const email = (named?.[2] ?? value).trim();
  return emailPattern.test(email) ? { email, name: named?.[1].trim() || undefined } : null;
}
/** Reports and CRM delivery share the transactional sender used by signup email. */
export function configuredEmailSender(get: ReadEnv): Sender | null {
  if (get("EMAIL_PROVIDER") === "google") {
    const user = get("GOOGLE_SMTP_USER")?.trim(),
      key = get("GOOGLE_SMTP_APP_PASSWORD")?.replace(/\s/g, "");
    const from = get("EMAIL_FROM")?.trim(),
      parsed = from && mailbox(from);
    const replyTo = get("EMAIL_REPLY_TO")?.trim() || (parsed ? parsed.email : "");
    if (
      !user ||
      !emailPattern.test(user) ||
      !key ||
      key.length !== 16 ||
      !from ||
      !parsed ||
      parsed.email.toLowerCase() !== user.toLowerCase() ||
      !emailPattern.test(replyTo)
    )
      return null;
    return { provider: "google", user, key, from, ...parsed, replyTo };
  }
  const provider = get("RESEND_API_KEY") && get("EMAIL_FROM") ? "resend" : "sendgrid";
  const key = get(provider === "resend" ? "RESEND_API_KEY" : "SENDGRID_API_KEY");
  const from = get(provider === "resend" ? "EMAIL_FROM" : "SENDGRID_FROM_EMAIL")?.trim();
  const parsed = from && mailbox(from);
  const replyTo = get("EMAIL_REPLY_TO")?.trim() || (parsed ? parsed.email : "");
  if (!key || !from || !parsed || !emailPattern.test(replyTo)) return null;
  return { provider, key, from, ...parsed, replyTo };
}
export function googleSmtpOptions(sender: Sender) {
  if (sender.provider !== "google" || !sender.user)
    throw new Error("Google mail credentials are required");
  return {
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    name: "app.usebylda.com",
    auth: { user: sender.user, pass: sender.key },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 20000,
    disableFileAccess: true,
    disableUrlAccess: true,
  };
}
export function emailProviderRequest(
  sender: Sender,
  input: {
    to: string;
    subject: string;
    text: string;
    html?: string;
    idempotencyKey?: string;
  },
): { url: string; init: RequestInit } {
  if (!emailPattern.test(input.to) || /[\r\n]/.test(input.subject))
    throw new Error("Invalid email destination or subject");
  if (sender.provider === "google") throw new Error("Google mail requires the SMTP transport");
  const headers: Record<string, string> = {
    Authorization: `Bearer ${sender.key}`,
    "Content-Type": "application/json",
  };
  if (sender.provider === "resend") {
    if (input.idempotencyKey) headers["Idempotency-Key"] = input.idempotencyKey;
    return {
      url: "https://api.resend.com/emails",
      init: {
        method: "POST",
        headers,
        body: JSON.stringify({
          from: sender.from,
          reply_to: sender.replyTo,
          to: [input.to],
          subject: input.subject,
          text: input.text,
          ...(input.html ? { html: input.html } : {}),
        }),
      },
    };
  }
  return {
    url: "https://api.sendgrid.com/v3/mail/send",
    init: {
      method: "POST",
      headers,
      body: JSON.stringify({
        personalizations: [{ to: [{ email: input.to }] }],
        from: { email: sender.email, ...(sender.name ? { name: sender.name } : {}) },
        reply_to: { email: sender.replyTo },
        subject: input.subject,
        content: [
          { type: "text/plain", value: input.text },
          ...(input.html ? [{ type: "text/html", value: input.html }] : []),
        ],
      }),
    },
  };
}
