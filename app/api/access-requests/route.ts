import { requireAuthedContext, restQuery, jsonResponse, readBoundedJson } from "../../../lib/supabase-rpc";
import { ALL_PERMISSIONS, ALL_SCOPES } from "../../../lib/rbac";
import { isUuid, isCleanString, isEnumValue } from "../../../lib/validation";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = await requireAuthedContext(req);
  if (!auth.ok) return auth.response;
  const r = await restQuery(auth.ctx, "ems_access_requests?order=created_at.desc&limit=200");
  return r.ok ? jsonResponse({ requests: r.data }) : jsonResponse({ error: r.error }, r.status);
}

export async function POST(req: Request) {
  const auth = await requireAuthedContext(req, { requireWriteOrigin: true });
  if (!auth.ok) return auth.response;
  const parsed = await readBoundedJson(req, 16_000);
  if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status);
  const b = parsed.data;
  const action = String(b.action || "");

  if (action === "request") {
    if (!isCleanString(b.module, 2, 60) || !isEnumValue(b.permissionCode, ALL_PERMISSIONS) || !isEnumValue(b.requestedScope, ALL_SCOPES.filter((s) => s !== "none") as readonly string[]) || !isCleanString(b.justification, 10, 2000)) {
      return jsonResponse({ error: "Module, permission, valid scope, and justification (10+ chars) required." }, 400);
    }
    const days = Number(b.durationDays ?? 7);
    if (!Number.isInteger(days) || days < 1 || days > 365) return jsonResponse({ error: "Duration must be 1–365 days." }, 400);
    const r = await restQuery(auth.ctx, "ems_access_requests", {
      method: "POST",
      prefer: "return=representation",
      body: {
        employee_id: auth.ctx.employeeId || null,
        requester_email: auth.ctx.email,
        module: String(b.module).trim(),
        permission_code: b.permissionCode,
        requested_scope: b.requestedScope,
        business_justification: String(b.justification).trim(),
        duration_days: days,
        status: "Pending Manager",
      },
    });
    return r.ok ? jsonResponse({ request: r.data }, 201) : jsonResponse({ error: r.error }, r.status);
  }

  if (action === "review") {
    if (!["Admin", "Manager"].includes(auth.ctx.role)) return jsonResponse({ error: "Manager or Administrator access required." }, 403);
    if (!isUuid(b.id) || !isEnumValue(b.decision, ["Advance", "Grant", "Reject"] as const)) return jsonResponse({ error: "Invalid access request decision." }, 400);
    const found = await restQuery<{ id: string; employee_id: string | null; requester_email: string; module: string; permission_code: string; requested_scope: string; duration_days: number; status: string }[]>(auth.ctx, `ems_access_requests?id=eq.${b.id}&limit=1`);
    const rec = found.ok && Array.isArray(found.data) ? found.data[0] : null;
    if (!rec) return jsonResponse({ error: "Access request not found." }, 404);
    if (rec.requester_email === auth.ctx.email && auth.ctx.role !== "Admin") return jsonResponse({ error: "Self-approval is not allowed." }, 403);

    if (b.decision === "Grant" && auth.ctx.role !== "Admin") {
      return jsonResponse({ error: "Only System Administrator can grant temporary access permissions." }, 403);
    }

    const nextStatus = b.decision === "Reject" ? "Rejected" : b.decision === "Grant" ? "Granted" : rec.status === "Pending Manager" ? "Pending Dept Head" : "Pending Admin";
    const expiresAt = nextStatus === "Granted" ? new Date(Date.now() + rec.duration_days * 86_400_000).toISOString() : null;

    const r = await restQuery(auth.ctx, `ems_access_requests?id=eq.${b.id}`, {
      method: "PATCH",
      body: {
        status: nextStatus,
        ...(auth.ctx.role === "Admin" ? { admin_reviewed_by: auth.ctx.email } : { manager_reviewed_by: auth.ctx.email }),
        decision_note: typeof b.note === "string" ? b.note.trim().slice(0, 500) : null,
        expires_at: expiresAt,
        updated_at: new Date().toISOString(),
      },
    });
    if (r.ok && nextStatus === "Granted" && rec.employee_id && expiresAt) {
      await restQuery(auth.ctx, "ems_temporary_access_grants", {
        method: "POST",
        body: {
          request_id: rec.id,
          employee_id: rec.employee_id,
          module: rec.module,
          permission_code: rec.permission_code,
          scope: rec.requested_scope,
          granted_by: auth.ctx.email,
          expires_at: expiresAt,
        },
      });
    }
    return r.ok ? jsonResponse({ ok: true, status: nextStatus, expiresAt }) : jsonResponse({ error: r.error }, r.status);
  }

  return jsonResponse({ error: "Unknown access request action." }, 400);
}
