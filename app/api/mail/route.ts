import { requireAuthedContext, restQuery, jsonResponse, readBoundedJson } from "../../../lib/supabase-rpc";
import { allowedSenders, isMailProviderConfigured, sendCorporateMail } from "../../../lib/email-service";
import { isEmail, isCleanString, validateStringArray, normalizeEmail } from "../../../lib/validation";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = await requireAuthedContext(req, { allowedRoles: ["Admin", "HR"] });
  if (!auth.ok) return auth.response;
  const [messages, templates] = await Promise.all([
    restQuery(auth.ctx, "ems_mail_messages?order=created_at.desc&limit=150"),
    restQuery(auth.ctx, "ems_mail_templates?order=name.asc&limit=100"),
  ]);
  return jsonResponse({
    allowedSenders: allowedSenders(),
    providerConfigured: isMailProviderConfigured(),
    testMode: process.env.EMS_MAIL_TEST_MODE !== "false" || process.env.EMS_ENVIRONMENT !== "production",
    messages: messages.ok ? messages.data : [],
    templates: templates.ok ? templates.data : [],
  });
}

export async function POST(req: Request) {
  const auth = await requireAuthedContext(req, { requireWriteOrigin: true, allowedRoles: ["Admin", "HR"] });
  if (!auth.ok) return auth.response;
  const parsed = await readBoundedJson(req, 64_000);
  if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status);
  const b = parsed.data;
  const action = String(b.action || "");

  if (action === "save-draft" || action === "send") {
    const sender = typeof b.senderAddress === "string" ? normalizeEmail(b.senderAddress) : "";
    if (!allowedSenders().includes(sender)) return jsonResponse({ error: "Sender identity is not authorized." }, 400);
    if (!validateStringArray(b.to, 50, 254) || !b.to.every(isEmail)) return jsonResponse({ error: "Provide valid recipient emails." }, 400);
    if (!isCleanString(b.subject, 1, 240) || !isCleanString(b.bodyText, 1, 50_000)) return jsonResponse({ error: "Subject and body are required." }, 400);
    const to = b.to.map(normalizeEmail);
    const cc = Array.isArray(b.cc) ? b.cc.filter(isEmail).map(normalizeEmail) : [];
    const bcc = Array.isArray(b.bcc) ? b.bcc.filter(isEmail).map(normalizeEmail) : [];

    let status: "Draft" | "Sent" | "Blocked" | "Failed" = "Draft";
    let providerMessageId: string | null = null;
    let errorReason: string | null = null;

    if (action === "send") {
      const result = await sendCorporateMail({ from: sender, to, cc, bcc, subject: String(b.subject).trim(), text: String(b.bodyText) });
      status = result.status;
      if (result.ok) providerMessageId = result.providerMessageId;
      else errorReason = result.reason;
    }

    const r = await restQuery(auth.ctx, "ems_mail_messages", {
      method: "POST",
      prefer: "return=representation",
      body: {
        sender_address: sender,
        to_addresses: to,
        cc_addresses: cc,
        bcc_addresses: bcc,
        subject: String(b.subject).trim(),
        body_text: String(b.bodyText),
        status,
        provider_message_id: providerMessageId,
        error_reason: errorReason,
        sent_at: status === "Sent" ? new Date().toISOString() : null,
        created_by: auth.ctx.email,
      },
    });
    return r.ok ? jsonResponse({ message: r.data, status, errorReason }, status === "Blocked" ? 409 : 201) : jsonResponse({ error: r.error }, r.status);
  }

  return jsonResponse({ error: "Unknown mail action." }, 400);
}
