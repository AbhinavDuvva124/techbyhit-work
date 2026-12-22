/**
 * Authorized server-side corporate mail & campaign provider abstraction.
 * STRICT RULE: Never reports successful delivery unless an authorized provider confirms delivery.
 * In staging or when credentials are unset, operations fail closed with status "Blocked".
 */
import { isEmail } from "./validation";

export const DEFAULT_ALLOWED_SENDERS = [
  "hr@techbyhit.com",
  "careers@techbyhit.com",
  "info@techbyhit.com",
  "support@techbyhit.com",
  "admin@techbyhit.com",
];

export type MailSendRequest = {
  from: string;
  to: string[];
  cc?: string[];
  bcc?: string[];
  subject: string;
  text: string;
};

export type MailSendResult =
  | { ok: true; status: "Sent"; providerMessageId: string }
  | { ok: false; status: "Blocked" | "Failed"; reason: string };

export function allowedSenders(env: NodeJS.ProcessEnv = process.env): string[] {
  const raw = env.EMS_MAIL_ALLOWED_SENDERS?.trim();
  if (!raw) return DEFAULT_ALLOWED_SENDERS;
  return raw
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter((s) => isEmail(s) && s.endsWith("@techbyhit.com"));
}

export function isMailProviderConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  const provider = (env.EMS_MAIL_PROVIDER || "none").toLowerCase();
  if (provider === "none") return false;
  return provider === "resend" && Boolean(env.EMS_MAIL_API_KEY?.trim());
}

export function isMarketingDeliveryAllowed(env: NodeJS.ProcessEnv = process.env): boolean {
  return (
    env.EMS_ENVIRONMENT === "production" &&
    env.EMS_MARKETING_ENABLED === "true" &&
    env.EMS_MAIL_TEST_MODE !== "true" &&
    isMailProviderConfigured(env)
  );
}

export async function sendCorporateMail(
  req: MailSendRequest,
  env: NodeJS.ProcessEnv = process.env,
  transport: typeof fetch = fetch
): Promise<MailSendResult> {
  const from = req.from.trim().toLowerCase();
  if (!allowedSenders(env).includes(from)) {
    return { ok: false, status: "Blocked", reason: "Sender address is not authorized." };
  }
  if (!req.to.length || req.to.length > 50 || !req.to.every(isEmail)) {
    return { ok: false, status: "Blocked", reason: "Invalid recipient address list." };
  }
  if (req.cc && !req.cc.every(isEmail)) {
    return { ok: false, status: "Blocked", reason: "Invalid CC address." };
  }
  if (req.bcc && !req.bcc.every(isEmail)) {
    return { ok: false, status: "Blocked", reason: "Invalid BCC address." };
  }
  if (!isMailProviderConfigured(env)) {
    return {
      ok: false,
      status: "Blocked",
      reason: "Email provider is not configured. Save as draft until authorized SMTP/API credentials are configured.",
    };
  }
  if (env.EMS_MAIL_TEST_MODE !== "false" || env.EMS_ENVIRONMENT !== "production") {
    return {
      ok: false,
      status: "Blocked",
      reason: "Real external email delivery is blocked in staging / test mode.",
    };
  }

  try {
    const res = await transport("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.EMS_MAIL_API_KEY!.trim()}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: req.to,
        ...(req.cc?.length ? { cc: req.cc } : {}),
        ...(req.bcc?.length ? { bcc: req.bcc } : {}),
        subject: req.subject,
        text: req.text,
      }),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) {
      return { ok: false, status: "Failed", reason: `Email provider rejected request (${res.status}).` };
    }
    const payload = (await res.json()) as { id?: string };
    if (!payload.id) {
      return { ok: false, status: "Failed", reason: "Email provider did not confirm message ID." };
    }
    return { ok: true, status: "Sent", providerMessageId: payload.id };
  } catch {
    return { ok: false, status: "Failed", reason: "Email provider network error." };
  }
}
