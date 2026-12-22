import { requireAuthedContext, restQuery, jsonResponse, readBoundedJson } from "../../../lib/supabase-rpc";
import { LEADERSHIP_DIRECTORY, DEPARTMENT_EMAIL_DIRECTORY } from "../../../lib/rbac";
import { isUuid, isSafeId, isCleanString, isEnumValue } from "../../../lib/validation";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = await requireAuthedContext(req);
  if (!auth.ok) return auth.response;
  const [departments, memberships, reporting, masterDir] = await Promise.all([
    restQuery(auth.ctx, "ems_departments?order=category.asc,name.asc"),
    restQuery(auth.ctx, "ems_department_memberships?limit=1000"),
    restQuery(auth.ctx, "ems_reporting_relationships?limit=1000"),
    restQuery(auth.ctx, "ems_employee_master_directory?order=rank_order.asc"),
  ]);
  return jsonResponse({
    departments: departments.ok ? departments.data : [],
    memberships: memberships.ok ? memberships.data : [],
    reporting: reporting.ok ? reporting.data : [],
    leadership: LEADERSHIP_DIRECTORY,
    masterDirectory: masterDir.ok ? masterDir.data : [],
    emailDirectory: DEPARTMENT_EMAIL_DIRECTORY,
  });
}

export async function POST(req: Request) {
  const auth = await requireAuthedContext(req, { requireWriteOrigin: true, allowedRoles: ["Admin", "HR"] });
  if (!auth.ok) return auth.response;
  const parsed = await readBoundedJson(req, 16_000);
  if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status);
  const b = parsed.data;
  const action = String(b.action || "");

  if (action === "assign-member") {
    if (!isUuid(b.departmentId) || !isSafeId(b.employeeId)) return jsonResponse({ error: "Valid department ID and employee ID required." }, 400);
    const r = await restQuery(auth.ctx, "ems_department_memberships", {
      method: "POST",
      prefer: "resolution=merge-duplicates,return=representation",
      body: { department_id: b.departmentId, employee_id: b.employeeId, is_head: b.isHead === true, is_primary: b.isPrimary === true, assigned_by: auth.ctx.email },
    });
    if (r.ok) {
      await restQuery(auth.ctx, "ems_access_audit_logs", {
        method: "POST",
        body: { actor_email: auth.ctx.email, actor_role: auth.ctx.role, action: "department_member_assigned", module: "departments", affected_record: b.employeeId, updated_value: { departmentId: b.departmentId, isHead: b.isHead === true }, result: "success" },
      });
    }
    return r.ok ? jsonResponse({ membership: r.data }, 201) : jsonResponse({ error: r.error }, r.status);
  }

  if (action === "set-reporting") {
    if (!isSafeId(b.employeeId) || !isSafeId(b.managerEmployeeId) || b.employeeId === b.managerEmployeeId) {
      return jsonResponse({ error: "Valid employee and distinct manager IDs required." }, 400);
    }
    const r = await restQuery(auth.ctx, "ems_reporting_relationships", {
      method: "POST",
      prefer: "resolution=merge-duplicates,return=representation",
      body: {
        employee_id: b.employeeId,
        manager_employee_id: b.managerEmployeeId,
        relationship_type: isEnumValue(b.relationshipType, ["direct", "dotted", "acting"] as const) ? b.relationshipType : "direct",
        updated_by: auth.ctx.email,
        updated_at: new Date().toISOString(),
      },
    });
    return r.ok ? jsonResponse({ relationship: r.data }, 201) : jsonResponse({ error: r.error }, r.status);
  }

  if (action === "create-department") {
    if (auth.ctx.role !== "Admin") return jsonResponse({ error: "System Administrator required to create departments." }, 403);
    if (!isCleanString(b.name, 2, 100) || !isEnumValue(b.category, ["Technical Operations", "Business Operations", "HR, Finance & Administration"] as const)) {
      return jsonResponse({ error: "Valid department name and category required." }, 400);
    }
    const code = String(b.name).trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 48);
    const r = await restQuery(auth.ctx, "ems_departments", {
      method: "POST",
      prefer: "return=representation",
      body: { code, name: String(b.name).trim(), category: b.category, executive_oversight: b.category === "Technical Operations" ? "CTO" : "COO", description: typeof b.description === "string" ? b.description.trim().slice(0, 500) : "" },
    });
    return r.ok ? jsonResponse({ department: r.data }, 201) : jsonResponse({ error: r.error }, r.status);
  }

  return jsonResponse({ error: "Unknown department action." }, 400);
}
