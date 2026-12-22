import { requireAuthedContext, restQuery, jsonResponse, readBoundedJson } from "../../../lib/supabase-rpc";
import { isUuid, isCleanString, isIsoDate, isEnumValue } from "../../../lib/validation";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = await requireAuthedContext(req);
  if (!auth.ok) return auth.response;
  const [resignations, clearances] = await Promise.all([
    restQuery(auth.ctx, "ems_resignations?order=created_at.desc&limit=200"),
    ["Admin", "HR"].includes(auth.ctx.role) ? restQuery(auth.ctx, "ems_offboarding_clearances?limit=500") : Promise.resolve({ ok: true as const, data: [] }),
  ]);
  if (!resignations.ok) return jsonResponse({ error: resignations.error }, resignations.status);
  return jsonResponse({ resignations: resignations.data, clearances: clearances.ok ? clearances.data : [] });
}

export async function POST(req: Request) {
  const auth = await requireAuthedContext(req, { requireWriteOrigin: true });
  if (!auth.ok) return auth.response;
  const parsed = await readBoundedJson(req, 16_000);
  if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status);
  const b = parsed.data;
  const action = String(b.action || "");

  if (action === "submit") {
    if (!auth.ctx.employeeId || !isCleanString(b.reason, 5, 2000)) return jsonResponse({ error: "Linked employee and resignation reason (5+ chars) required." }, 400);
    const notice = Number(b.noticeDays ?? 30);
    const r = await restQuery(auth.ctx, "ems_resignations", {
      method: "POST",
      prefer: "return=representation",
      body: {
        employee_id: auth.ctx.employeeId,
        reason: String(b.reason).trim(),
        last_working_date: isIsoDate(b.lastWorkingDate) ? b.lastWorkingDate : null,
        notice_days: Number.isInteger(notice) && notice >= 0 && notice <= 180 ? notice : 30,
        status: "Pending",
      },
    });
    return r.ok ? jsonResponse({ resignation: r.data }, 201) : jsonResponse({ error: r.error }, r.status);
  }

  if (action === "decide") {
    if (!["Admin", "HR"].includes(auth.ctx.role)) return jsonResponse({ error: "HR or Administrator role required." }, 403);
    if (!isUuid(b.id) || !isEnumValue(b.status, ["Approved", "Rejected", "Completed"] as const)) return jsonResponse({ error: "Invalid decision." }, 400);
    const r = await restQuery(auth.ctx, `ems_resignations?id=eq.${b.id}`, {
      method: "PATCH",
      prefer: "return=representation",
      body: {
        status: b.status,
        reviewed_by: auth.ctx.email,
        reviewed_at: new Date().toISOString(),
        decision_note: typeof b.decisionNote === "string" ? b.decisionNote.trim().slice(0, 1000) : null,
      },
    });
    return r.ok ? jsonResponse({ resignation: r.data }) : jsonResponse({ error: r.error }, r.status);
  }

  if (action === "toggle-clearance") {
    if (!["Admin", "HR"].includes(auth.ctx.role)) return jsonResponse({ error: "HR or Administrator role required." }, 403);
    if (!isUuid(b.id) || typeof b.cleared !== "boolean") return jsonResponse({ error: "Invalid clearance update." }, 400);
    const r = await restQuery(auth.ctx, `ems_offboarding_clearances?id=eq.${b.id}`, {
      method: "PATCH",
      body: { cleared: b.cleared, cleared_by: b.cleared ? auth.ctx.email : null, cleared_at: b.cleared ? new Date().toISOString() : null },
    });
    return r.ok ? jsonResponse({ ok: true }) : jsonResponse({ error: r.error }, r.status);
  }

  return jsonResponse({ error: "Unknown offboarding action." }, 400);
}
