import { requireAuthedContext, restQuery, jsonResponse, readBoundedJson } from "../../../lib/supabase-rpc";
import { isUuid, isCleanString, isEnumValue } from "../../../lib/validation";

export const dynamic = "force-dynamic";

const STATUSES = ["Open", "Assigned", "In Progress", "Waiting for Response", "Resolved", "Closed", "Reopened"] as const;

export async function GET(req: Request) {
  const auth = await requireAuthedContext(req);
  if (!auth.ok) return auth.response;
  const r = await restQuery(auth.ctx, "ems_support_tickets?order=created_at.desc&limit=300");
  return r.ok ? jsonResponse({ tickets: r.data }) : jsonResponse({ error: r.error }, r.status);
}

export async function POST(req: Request) {
  const auth = await requireAuthedContext(req, { requireWriteOrigin: true });
  if (!auth.ok) return auth.response;
  const parsed = await readBoundedJson(req, 16_000);
  if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status);
  const b = parsed.data;
  const action = String(b.action || "");

  if (action === "create") {
    if (!isCleanString(b.subject, 3, 200)) return jsonResponse({ error: "Ticket subject (3+ chars) required." }, 400);
    const priority = isEnumValue(b.priority, ["Low", "Medium", "High", "Urgent"] as const) ? b.priority : "Medium";
    const slaHours = priority === "Urgent" ? 4 : priority === "High" ? 12 : priority === "Medium" ? 24 : 72;
    const ticketNo = "SUP-" + crypto.randomUUID().slice(0, 6).toUpperCase();
    const r = await restQuery(auth.ctx, "ems_support_tickets", {
      method: "POST",
      prefer: "return=representation",
      body: {
        ticket_no: ticketNo,
        source: isEnumValue(b.source, ["client", "internal"] as const) ? b.source : "client",
        subject: String(b.subject).trim(),
        description: typeof b.description === "string" ? b.description.trim().slice(0, 4000) : "",
        client_ref: typeof b.clientRef === "string" ? b.clientRef.trim().slice(0, 120) : null,
        priority,
        status: "Open",
        sla_due_at: new Date(Date.now() + slaHours * 3600_000).toISOString(),
        created_by: auth.ctx.email,
      },
    });
    return r.ok ? jsonResponse({ ticket: r.data }, 201) : jsonResponse({ error: r.error }, r.status);
  }

  if (action === "update-status") {
    if (!isUuid(b.id) || !isEnumValue(b.status, STATUSES)) return jsonResponse({ error: "Invalid ticket ID or status." }, 400);
    const r = await restQuery(auth.ctx, `ems_support_tickets?id=eq.${b.id}`, {
      method: "PATCH",
      prefer: "return=representation",
      body: { status: b.status, escalated: b.escalated === true, updated_at: new Date().toISOString() },
    });
    return r.ok ? jsonResponse({ ticket: r.data }) : jsonResponse({ error: r.error }, r.status);
  }

  return jsonResponse({ error: "Unknown support ticket action." }, 400);
}
