import { requireAuthedContext, restQuery, jsonResponse, readBoundedJson } from "../../../lib/supabase-rpc";
import { allowedSenders, isMarketingDeliveryAllowed } from "../../../lib/email-service";
import { isEmail, isCleanString, isUuid, isEnumValue, normalizeEmail } from "../../../lib/validation";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = await requireAuthedContext(req, { allowedRoles: ["Admin"] });
  if (!auth.ok) return auth.response;
  const [lists, contacts, suppressions, campaigns] = await Promise.all([
    restQuery(auth.ctx, "ems_marketing_lists?order=created_at.desc&limit=100"),
    restQuery(auth.ctx, "ems_marketing_contacts?order=created_at.desc&limit=500"),
    restQuery(auth.ctx, "ems_marketing_suppressions?order=created_at.desc&limit=500"),
    restQuery(auth.ctx, "ems_marketing_campaigns?order=created_at.desc&limit=100"),
  ]);
  return jsonResponse({
    deliveryAllowed: isMarketingDeliveryAllowed(),
    allowedSenders: allowedSenders(),
    lists: lists.ok ? lists.data : [],
    contacts: contacts.ok ? contacts.data : [],
    suppressions: suppressions.ok ? suppressions.data : [],
    campaigns: campaigns.ok ? campaigns.data : [],
  });
}

export async function POST(req: Request) {
  const auth = await requireAuthedContext(req, { requireWriteOrigin: true, allowedRoles: ["Admin"] });
  if (!auth.ok) return auth.response;
  const parsed = await readBoundedJson(req, 64_000);
  if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status);
  const b = parsed.data;
  const action = String(b.action || "");

  if (action === "create-list") {
    if (!isCleanString(b.name, 2, 120)) return jsonResponse({ error: "List name required." }, 400);
    const r = await restQuery(auth.ctx, "ems_marketing_lists", {
      method: "POST",
      prefer: "return=representation",
      body: { name: String(b.name).trim(), description: typeof b.description === "string" ? b.description.trim().slice(0, 500) : "", created_by: auth.ctx.email },
    });
    return r.ok ? jsonResponse({ list: r.data }, 201) : jsonResponse({ error: r.error }, r.status);
  }

  if (action === "add-contact") {
    if (!isEmail(b.email)) return jsonResponse({ error: "Valid email required." }, 400);
    if (b.consented !== true || !isCleanString(b.consentSource, 2, 120)) {
      return jsonResponse({ error: "Documented opt-in consent and consent source are mandatory." }, 400);
    }
    const r = await restQuery(auth.ctx, "ems_marketing_contacts", {
      method: "POST",
      prefer: "resolution=merge-duplicates,return=representation",
      body: {
        list_id: isUuid(b.listId) ? b.listId : null,
        email: normalizeEmail(b.email),
        full_name: typeof b.fullName === "string" ? b.fullName.trim().slice(0, 120) : "",
        segment: typeof b.segment === "string" ? b.segment.trim().slice(0, 80) : "General",
        consented: true,
        consent_source: String(b.consentSource).trim(),
        consented_at: new Date().toISOString(),
      },
    });
    return r.ok ? jsonResponse({ contact: r.data }, 201) : jsonResponse({ error: r.error }, r.status);
  }

  if (action === "suppress") {
    if (!isEmail(b.email) || !isEnumValue(b.reason, ["unsubscribe", "bounce", "complaint", "manual"] as const)) {
      return jsonResponse({ error: "Valid email and suppression reason required." }, 400);
    }
    const email = normalizeEmail(b.email);
    await restQuery(auth.ctx, "ems_marketing_contacts?email=eq." + encodeURIComponent(email), { method: "PATCH", body: { unsubscribed_at: new Date().toISOString() } });
    const r = await restQuery(auth.ctx, "ems_marketing_suppressions", { method: "POST", prefer: "resolution=merge-duplicates", body: { email, reason: b.reason } });
    return r.ok ? jsonResponse({ ok: true }) : jsonResponse({ error: r.error }, r.status);
  }

  if (action === "create-campaign") {
    const sender = typeof b.senderAddress === "string" ? normalizeEmail(b.senderAddress) : "";
    if (!allowedSenders().includes(sender) || !isCleanString(b.name, 2, 160) || !isCleanString(b.subject, 1, 240) || !isCleanString(b.bodyText, 5, 50_000)) {
      return jsonResponse({ error: "Valid campaign name, authorized sender, subject, and body required." }, 400);
    }
    const r = await restQuery(auth.ctx, "ems_marketing_campaigns", {
      method: "POST",
      prefer: "return=representation",
      body: {
        name: String(b.name).trim(),
        list_id: isUuid(b.listId) ? b.listId : null,
        sender_address: sender,
        subject: String(b.subject).trim(),
        body_text: String(b.bodyText),
        status: "Draft",
        created_by: auth.ctx.email,
      },
    });
    return r.ok ? jsonResponse({ campaign: r.data }, 201) : jsonResponse({ error: r.error }, r.status);
  }

  if (action === "send-campaign") {
    if (!isMarketingDeliveryAllowed()) {
      return jsonResponse({ error: "Campaign delivery is strictly blocked until authorized production provider credentials and marketing opt-in are configured." }, 409);
    }
    return jsonResponse({ error: "Campaign dispatch requires queued worker verification." }, 501);
  }

  return jsonResponse({ error: "Unknown marketing action." }, 400);
}
