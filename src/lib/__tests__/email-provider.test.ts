import { expect, it } from "vitest";
import {
  configuredEmailSender,
  emailProviderRequest,
  googleSmtpOptions,
} from "../../../supabase/functions/_shared/email-provider";
const env = (values: Record<string, string>) => (name: string) => values[name];
it("uses Google's TLS SMTP endpoint and the configured support mailbox", () => {
  const sender = configuredEmailSender(
    env({
      EMAIL_PROVIDER: "google",
      GOOGLE_SMTP_USER: "support@usebylda.com",
      GOOGLE_SMTP_APP_PASSWORD: "abcd efgh ijkl mnop",
      EMAIL_FROM: "Bylda Support <support@usebylda.com>",
    }),
  )!;
  expect(sender.provider).toBe("google");
  expect(googleSmtpOptions(sender)).toMatchObject({
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    auth: { user: "support@usebylda.com", pass: "abcdefghijklmnop" },
    disableFileAccess: true,
    disableUrlAccess: true,
  });
  expect(() =>
    emailProviderRequest(sender, { to: "rep@example.com", subject: "Report", text: "Report" }),
  ).toThrow("SMTP transport");
});
it("does not fall back to another provider when Google's credential is missing or the sender differs", () => {
  const values = {
    EMAIL_PROVIDER: "google",
    GOOGLE_SMTP_USER: "support@usebylda.com",
    EMAIL_FROM: "Bylda Support <support@usebylda.com>",
    RESEND_API_KEY: "fixture",
  };
  expect(configuredEmailSender(env(values))).toBeNull();
  expect(
    configuredEmailSender(
      env({
        ...values,
        GOOGLE_SMTP_APP_PASSWORD: "abcdefghijklmnop",
        EMAIL_FROM: "different@example.com",
      }),
    ),
  ).toBeNull();
});
it("requires an actual provider and valid sender; a Gmail login alone is insufficient", () => {
  expect(
    configuredEmailSender(env({ EMAIL_FROM: "Bylda Support <support@usebylda.com>" })),
  ).toBeNull();
  expect(
    configuredEmailSender(
      env({ RESEND_API_KEY: "fixture", EMAIL_FROM: "bad\r\nBcc: injected@example.com" }),
    ),
  ).toBeNull();
});
it("uses the branded support sender and reply address with Resend for reports", () => {
  const sender = configuredEmailSender(
    env({ RESEND_API_KEY: "fixture", EMAIL_FROM: "Bylda Support <support@usebylda.com>" }),
  )!;
  const request = emailProviderRequest(sender, {
    to: "rep@example.com",
    subject: "Report ready",
    text: "Authenticated report link",
    idempotencyKey: "report-1",
  });
  expect(request.url).toBe("https://api.resend.com/emails");
  expect(request.init.headers).toHaveProperty("Idempotency-Key", "report-1");
  expect(JSON.parse(String(request.init.body))).toEqual({
    from: "Bylda Support <support@usebylda.com>",
    reply_to: "support@usebylda.com",
    to: ["rep@example.com"],
    subject: "Report ready",
    text: "Authenticated report link",
  });
});
it("preserves configured SendGrid installations and an explicit reply address", () => {
  const sender = configuredEmailSender(
    env({
      SENDGRID_API_KEY: "fixture",
      SENDGRID_FROM_EMAIL: "Bylda <reports@example.com>",
      EMAIL_REPLY_TO: "support@usebylda.com",
    }),
  )!;
  const request = emailProviderRequest(sender, {
    to: "rep@example.com",
    subject: "Report ready",
    text: "Report",
    html: "<p>Report</p>",
  });
  expect(request.url).toBe("https://api.sendgrid.com/v3/mail/send");
  expect(JSON.parse(String(request.init.body))).toMatchObject({
    from: { email: "reports@example.com", name: "Bylda" },
    reply_to: { email: "support@usebylda.com" },
    content: [
      { type: "text/plain", value: "Report" },
      { type: "text/html", value: "<p>Report</p>" },
    ],
  });
});
it("rejects malformed recipients and header injection before any request is sent", () => {
  const sender = configuredEmailSender(
    env({ RESEND_API_KEY: "fixture", EMAIL_FROM: "support@usebylda.com" }),
  )!;
  expect(() =>
    emailProviderRequest(sender, {
      to: "rep@example.com\nother@example.com",
      subject: "Report",
      text: "Report",
    }),
  ).toThrow();
  expect(() =>
    emailProviderRequest(sender, {
      to: "rep@example.com",
      subject: "Report\r\nBcc: other@example.com",
      text: "Report",
    }),
  ).toThrow();
});
