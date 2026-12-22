import { requireAuthedContext, restQuery, jsonResponse, readBoundedJson } from "../../../lib/supabase-rpc";
import { isUuid, isCleanString, isIsoDate, isEnumValue, isEmail, normalizeEmail } from "../../../lib/validation";

export const dynamic = "force-dynamic";

const STAGES = ["New Lead", "Contacted", "Qualified", "Meeting Scheduled", "Proposal Sent", "Negotiation", "Won", "Lost", "Client Onboarding"] as const;

export async function GET(req: Request) {
  const auth = await requireAuthedContext(req, { allowedRoles: ["Admin", "Manager"] });
  if (!auth.ok) return auth.response;
  const r = await restQuery(auth.ctx, "ems_crm_leads?order=updated_at.desc&limit=300");
  return r.ok ? jsonResponse({ leads: r.data }) : jsonResponse({ error: r.error }, r.status);
}

export async function POST(req: Request) {
  const auth = await requireAuthedContext(req, { requireWriteOrigin: true, allowedRoles: ["Admin", "Manager"] });
  if (!auth.ok) return auth.response;
  const parsed = await readBoundedJson(req, 32_000);
  if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status);
  const b = parsed.data;
  const action = String(b.action || "");

  if (action === "create") {
    if (!isCleanString(b.companyName, 2, 160) || !isCleanString(b.contactName, 2, 160)) {
      return jsonResponse({ error: "Company name and contact name are required." }, 400);
    }
    const val = Number(b.estimatedValueInr ?? 0);
    const code = "LD-" + crypto.randomUUID().slice(0, 6).toUpperCase();
    const r = await restQuery(auth.ctx, "ems_crm_leads", {
      method: "POST",
      prefer: "return=representation",
      body: {
        lead_code: code,
        company_name: String(b.companyName).trim(),
        contact_name: String(b.contactName).trim(),
        contact_email: isEmail(b.contactEmail) ? normalizeEmail(String(b.contactEmail)) : "",
        country: typeof b.country === "string" ? b.country.trim().slice(0, 80) || "India" : "India",
        industry: typeof b.industry === "string" ? b.industry.trim().slice(0, 80) : "",
        estimated_value_inr: Number.isFinite(val) && val >= 0 ? val : 0,
        stage: isEnumValue(b.stage, STAGES) ? b.stage : "New Lead",
        owner_email: auth.ctx.email,
        follow_up_date: isIsoDate(b.followUpDate) ? b.followUpDate : null,
        notes: typeof b.notes === "string" ? b.notes.trim().slice(0, 2000) : "",
      },
    });
    return r.ok ? jsonResponse({ lead: r.data }, 201) : jsonResponse({ error: r.error }, r.status);
  }

  if (action === "update-stage") {
    if (!isUuid(b.id) || !isEnumValue(b.stage, STAGES)) return jsonResponse({ error: "Invalid lead ID or pipeline stage." }, 400);
    const r = await restQuery(auth.ctx, `ems_crm_leads?id=eq.${b.id}`, {
      method: "PATCH",
      prefer: "return=representation",
      body: { stage: b.stage, updated_at: new Date().toISOString() },
    });
    return r.ok ? jsonResponse({ lead: r.data }) : jsonResponse({ error: r.error }, r.status);
  }

  return jsonResponse({ error: "Unknown CRM action." }, 400);
}
