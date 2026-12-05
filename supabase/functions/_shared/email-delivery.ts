import nodemailer from "npm:nodemailer@10.6.2";
import { emailProviderRequest, googleSmtpOptions, type Sender } from "./email-provider.ts";
type Message = {
  to: string;
  subject: string;
  text: string;
  html?: string;
  idempotencyKey?: string;
};
/** A provider acceptance is not a claim of inbox delivery. Never auto-retry ambiguous SMTP sends. */
export async function deliverEmail(
  sender: Sender,
  message: Message,
): Promise<{ id: string | null }> {
  if (!/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(message.to) || /[\r\n]/.test(message.subject))
    throw new Error("Invalid email destination or subject");
  if (sender.provider === "google") {
    const transport = nodemailer.createTransport(googleSmtpOptions(sender));
    try {
      const result = await transport.sendMail({
        from: sender.from,
        replyTo: sender.replyTo,
        to: message.to,
        subject: message.subject,
        text: message.text,
        html: message.html,
        // This stable ID supports investigation; Gmail SMTP does not promise idempotent delivery.
        ...(message.idempotencyKey
          ? {
              messageId: `<${message.idempotencyKey.replace(/[^a-zA-Z0-9._-]/g, "-")}@usebylda.com>`,
            }
          : {}),
      });
      if (
        !result.accepted?.some(
          (address: string) => address.toLowerCase() === message.to.toLowerCase(),
        )
      )
        throw new Error("Google did not accept the recipient");
      return { id: result.messageId ?? null };
    } finally {
      transport.close();
    }
  }
  const request = emailProviderRequest(sender, message);
  const response = await fetch(request.url, {
    ...request.init,
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`Email provider did not accept delivery (${response.status})`);
  const result = await response.json().catch(() => ({}));
  return { id: result.id ?? response.headers.get("x-message-id") ?? null };
}
/** SMTP authentication check only: this sends no message. */
export async function verifyGoogleEmailSender(sender: Sender) {
  const transport = nodemailer.createTransport(googleSmtpOptions(sender));
  try {
    await transport.verify();
    return true;
  } finally {
    transport.close();
  }
}
