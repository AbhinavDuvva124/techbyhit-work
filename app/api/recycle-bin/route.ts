import { requireAuthedContext, restQuery, jsonResponse, readBoundedJson } from "../../../lib/supabase-rpc";
import { isProtectedRecordType } from "../../../lib/rbac";
import { isUuid, isCleanString, isEnumValue } from "../../../lib/validation";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = await requireAuthedContext(req);
  if (!auth.ok) return auth.response;
  const [protectedTypes, deletionRequests, bin] = await Promise.all([
    restQuery(auth.ctx, "ems_protected_record_types?order=label.asc"),
    restQuery(auth.ctx, "ems_deletion_requests?order=created_at.desc&limit=200"),
    ["Admin", "HR", "Manager"].includes(auth.ctx.role)
      ? restQuery(auth.ctx, "ems_recycle_bin?order=deleted_at.desc&limit=200")
      : Promise.resolve({ ok: true as const, data: [] }),
  ]);
  return jsonResponse({
    protectedTypes: protectedTypes.ok ? protectedTypes.data : [],
    deletionRequests: deletionRequests.ok ? deletionRequests.data : [],
    recycleBin: bin.ok ? bin.data : [],
  });
}

export async function POST(req: Request) {
  const auth = await requireAuthedContext(req, { requireWriteOrigin: true });
  if (!auth.ok) return auth.response;
  const parsed = await readBoundedJson(req, 16_000);
  if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status);
  const b = parsed.data;
  const action = String(b.action || "");

  if (action === "request-deletion") {
    if (!isCleanString(b.recordType, 2, 80) || !isCleanString(b.recordId, 1, 128) || !isCleanString(b.recordName, 1, 200) || !isCleanString(b.reason, 5, 2000)) {
      return jsonResponse({ error: "Record type, ID, name, and mandatory justification reason (5+ chars) required." }, 400);
    }
    if (String(b.recordType) === "security_log") {
      return jsonResponse({ error: "Security and audit logs are immutable and cannot be requested for deletion." }, 403);
    }
    const sensitive = isProtectedRecordType(String(b.recordType));
    const r = await restQuery(auth.ctx, "ems_deletion_requests", {
      method: "POST",
      prefer: "return=representation",
      body: {
        record_type: String(b.recordType).trim(),
        record_id: String(b.recordId).trim(),
        record_name: String(b.recordName).trim(),
        department_code: typeof b.departmentCode === "string" ? b.departmentCode.trim().slice(0, 50) : null,
        requested_by: auth.ctx.email,
        reason: String(b.reason).trim(),
        is_sensitive: sensitive,
        status: sensitive ? "Pending Admin" : "Pending Manager",
      },
    });
    if (r.ok) {
      await restQuery(auth.ctx, "ems_access_audit_logs", {
        method: "POST",
        body: { actor_email: auth.ctx.email, actor_role: auth.ctx.role, action: "deletion_requested", module: "recycle_bin", affected_record: `${b.recordType}:${b.recordId}`, updated_value: { reason: b.reason, sensitive }, result: "success" },
      });
    }
    return r.ok ? jsonResponse({ deletionRequest: r.data, sensitive }, 201) : jsonResponse({ error: r.error }, r.status);
  }

  if (action === "decide-deletion") {
    if (!["Admin", "Manager"].includes(auth.ctx.role)) return jsonResponse({ error: "Manager or Administrator approval required." }, 403);
    if (!isUuid(b.id) || !isEnumValue(b.decision, ["Approved", "Rejected"] as const)) return jsonResponse({ error: "Invalid decision." }, 400);
    const meta = await restQuery<{ id: string; record_type: string; record_id: string; record_name: string; department_code: string | null; requested_by: string; reason: string; is_sensitive: boolean }[]>(auth.ctx, `ems_deletion_requests?id=eq.${b.id}&limit=1`);
    const rec = meta.ok && Array.isArray(meta.data) ? meta.data[0] : null;
    if (!rec) return jsonResponse({ error: "Deletion request not found." }, 404);
    if (rec.is_sensitive && auth.ctx.role !== "Admin") {
      return jsonResponse({ error: "System Administrator approval is required for sensitive/protected records." }, 403);
    }
    if (rec.requested_by === auth.ctx.email && auth.ctx.role !== "Admin") {
      return jsonResponse({ error: "Self-approval of deletion requests is not allowed." }, 403);
    }
    const now = new Date().toISOString();
    const r = await restQuery(auth.ctx, `ems_deletion_requests?id=eq.${b.id}`, {
      method: "PATCH",
      body: {
        status: b.decision,
        ...(auth.ctx.role === "Admin" ? { admin_reviewed_by: auth.ctx.email, admin_reviewed_at: now } : { manager_reviewed_by: auth.ctx.email, manager_reviewed_at: now }),
        decision_note: typeof b.note === "string" ? b.note.trim().slice(0, 500) : null,
        updated_at: now,
      },
    });
    if (r.ok && b.decision === "Approved") {
      await restQuery(auth.ctx, "ems_recycle_bin", {
        method: "POST",
        body: {
          record_type: rec.record_type,
          record_id: rec.record_id,
          record_name: rec.record_name,
          department_code: rec.department_code,
          deleted_by: rec.requested_by,
          deletion_reason: rec.reason,
          approval_history: [{ actor: auth.ctx.email, role: auth.ctx.role, decision: "Approved", at: now }],
        },
      });
    }
    return r.ok ? jsonResponse({ ok: true, status: b.decision }) : jsonResponse({ error: r.error }, r.status);
  }

  if (action === "restore") {
    if (auth.ctx.role !== "Admin") return jsonResponse({ error: "Administrator permission required to restore records." }, 403);
    if (!isUuid(b.id)) return jsonResponse({ error: "Invalid recycle bin ID." }, 400);
    const r = await restQuery(auth.ctx, `ems_recycle_bin?id=eq.${b.id}`, {
      method: "PATCH",
      body: { restored_at: new Date().toISOString(), restored_by: auth.ctx.email },
    });
    if (r.ok) {
      await restQuery(auth.ctx, "ems_access_audit_logs", {
        method: "POST",
        body: { actor_email: auth.ctx.email, actor_role: auth.ctx.role, action: "record_restored", module: "recycle_bin", affected_record: b.id, result: "success" },
      });
    }
    return r.ok ? jsonResponse({ ok: true }) : jsonResponse({ error: r.error }, r.status);
  }

  if (action === "permanent-delete") {
    if (auth.ctx.role !== "Admin") return jsonResponse({ error: "Only System Administrator may permanently delete eligible records." }, 403);
    if (!isUuid(b.id) || !isCleanString(b.justification, 10, 1000) || b.reauthenticated !== true) {
      return jsonResponse({ error: "Reauthentication confirmation and justification (10+ characters) are mandatory." }, 400);
    }
    const meta = await restQuery<{ record_type: string }[]>(auth.ctx, `ems_recycle_bin?id=eq.${b.id}&limit=1`);
    const rec = meta.ok && Array.isArray(meta.data) ? meta.data[0] : null;
    if (!rec) return jsonResponse({ error: "Recycle bin entry not found." }, 404);
    if (isProtectedRecordType(rec.record_type)) {
      return jsonResponse({ error: "Protected compliance records cannot be permanently deleted via the portal." }, 403);
    }
    const r = await restQuery(auth.ctx, `ems_recycle_bin?id=eq.${b.id}`, {
      method: "PATCH",
      body: { permanently_deleted_at: new Date().toISOString(), permanently_deleted_by: auth.ctx.email, permanent_delete_justification: String(b.justification).trim() },
    });
    return r.ok ? jsonResponse({ ok: true }) : jsonResponse({ error: r.error }, r.status);
  }

  return jsonResponse({ error: "Unknown recycle bin action." }, 400);
}
