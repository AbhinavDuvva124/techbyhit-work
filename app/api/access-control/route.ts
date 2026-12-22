import { requireAuthedContext, restQuery, jsonResponse, readBoundedJson } from "../../../lib/supabase-rpc";
import { ALL_PERMISSIONS, ALL_SCOPES, ALL_ROLES, DEFAULT_ROLE_POLICIES, LEADERSHIP_DIRECTORY, MASTER_ROLE_MATRIX, COMMUNICATION_PERMISSIONS, EMAIL_PERMISSIONS, DOCUMENT_CLASSIFICATIONS, evaluatePermission, mapLegacyRole, type OrgRoleCode, type PermissionCode, type PermissionGrant } from "../../../lib/rbac";
import { isEnumValue, isSafeId, isCleanString, isIsoTimestamp } from "../../../lib/validation";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = await requireAuthedContext(req);
  if (!auth.ok) return auth.response;
  const view = new URL(req.url).searchParams.get("view") || "overview";

  if (view === "my-effective") {
    const myRole = mapLegacyRole(auth.ctx.role);
    const mod = new URL(req.url).searchParams.get("module") || "general";
    const overridesRes = auth.ctx.employeeId
      ? await restQuery<{ module: string; permission_code: PermissionCode; scope: string; effect: "allow" | "deny"; expires_at: string | null }[]>(auth.ctx, `ems_employee_permission_overrides?employee_id=eq.${encodeURIComponent(auth.ctx.employeeId)}&active=eq.true`)
      : { ok: true as const, data: [] };
    const tempsRes = auth.ctx.employeeId
      ? await restQuery<{ module: string; permission_code: PermissionCode; scope: string; expires_at: string }[]>(auth.ctx, `ems_temporary_access_grants?employee_id=eq.${encodeURIComponent(auth.ctx.employeeId)}&revoked_at=is.null`)
      : { ok: true as const, data: [] };
    const overrides: PermissionGrant[] = (overridesRes.ok ? overridesRes.data : []).map((o) => ({ module: o.module, permission: o.permission_code, scope: o.scope as PermissionGrant["scope"], effect: o.effect, expiresAt: o.expires_at }));
    const temps: PermissionGrant[] = (tempsRes.ok ? tempsRes.data : []).map((g) => ({ module: g.module, permission: g.permission_code, scope: g.scope as PermissionGrant["scope"], effect: "allow", expiresAt: g.expires_at }));
    const effective = Object.fromEntries(ALL_PERMISSIONS.map((p) => [p, evaluatePermission({ roles: [myRole], module: mod, permission: p, overrides, temporaryGrants: temps })]));
    return jsonResponse({ role: myRole, module: mod, effective });
  }

  // Full Access Control Dashboard is Administrator-only
  if (auth.ctx.role !== "Admin") {
    return jsonResponse({ error: "System Administrator access is required for Access Control management." }, 403);
  }

  const [roles, perms, rolePerms, overrides, tempGrants, auditLogs] = await Promise.all([
    restQuery(auth.ctx, "ems_roles?order=rank_order.asc"),
    restQuery(auth.ctx, "ems_permissions?order=group_name.asc,code.asc"),
    restQuery(auth.ctx, "ems_role_permissions?limit=1000"),
    restQuery(auth.ctx, "ems_employee_permission_overrides?order=created_at.desc&limit=300"),
    restQuery(auth.ctx, "ems_temporary_access_grants?order=created_at.desc&limit=200"),
    restQuery(auth.ctx, "ems_access_audit_logs?order=created_at.desc&limit=200"),
  ]);

  return jsonResponse({
    roles: roles.ok ? roles.data : [],
    permissions: perms.ok ? perms.data : [],
    rolePermissions: rolePerms.ok ? rolePerms.data : [],
    overrides: overrides.ok ? overrides.data : [],
    temporaryGrants: tempGrants.ok ? tempGrants.data : [],
    auditLogs: auditLogs.ok ? auditLogs.data : [],
    leadershipDirectory: LEADERSHIP_DIRECTORY,
    masterRoleMatrix: MASTER_ROLE_MATRIX,
    defaultPolicies: DEFAULT_ROLE_POLICIES,
    allPermissions: ALL_PERMISSIONS,
    allScopes: ALL_SCOPES,
    communicationPermissions: COMMUNICATION_PERMISSIONS,
    emailPermissions: EMAIL_PERMISSIONS,
    documentClassifications: DOCUMENT_CLASSIFICATIONS,
  });
}

export async function POST(req: Request) {
  const auth = await requireAuthedContext(req, { requireWriteOrigin: true, allowedRoles: ["Admin"] });
  if (!auth.ok) return auth.response;
  const parsed = await readBoundedJson(req, 32_000);
  if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status);
  const b = parsed.data;
  const action = String(b.action || "");

  if (action === "set-role-permission") {
    if (!isEnumValue(b.roleCode, ALL_ROLES) || !isCleanString(b.module, 2, 60) || !isEnumValue(b.permissionCode, ALL_PERMISSIONS) || !isEnumValue(b.scope, ALL_SCOPES) || !isEnumValue(b.effect, ["allow", "deny"] as const)) {
      return jsonResponse({ error: "Invalid role permission parameters." }, 400);
    }
    const r = await restQuery(auth.ctx, "ems_role_permissions", {
      method: "POST",
      prefer: "resolution=merge-duplicates,return=representation",
      body: {
        role_code: b.roleCode,
        module: String(b.module).trim(),
        permission_code: b.permissionCode,
        scope: b.scope,
        effect: b.effect,
        updated_at: new Date().toISOString(),
      },
    });
    if (r.ok) {
      await restQuery(auth.ctx, "ems_access_audit_logs", {
        method: "POST",
        body: { actor_email: auth.ctx.email, actor_role: auth.ctx.role, action: "role_permission_updated", module: String(b.module).trim(), affected_record: `${b.roleCode}:${b.permissionCode}`, updated_value: { scope: b.scope, effect: b.effect }, result: "success" },
      });
    }
    return r.ok ? jsonResponse({ rolePermission: r.data }) : jsonResponse({ error: r.error }, r.status);
  }

  if (action === "set-override") {
    if (!isSafeId(b.employeeId) || !isCleanString(b.module, 2, 60) || !isEnumValue(b.permissionCode, ALL_PERMISSIONS) || !isEnumValue(b.scope, ALL_SCOPES) || !isEnumValue(b.effect, ["allow", "deny"] as const) || !isCleanString(b.reason, 3, 500)) {
      return jsonResponse({ error: "Valid employee, module, permission, scope, effect, and reason required." }, 400);
    }
    const r = await restQuery(auth.ctx, "ems_employee_permission_overrides", {
      method: "POST",
      prefer: "return=representation",
      body: {
        employee_id: b.employeeId,
        module: String(b.module).trim(),
        permission_code: b.permissionCode,
        scope: b.scope,
        effect: b.effect,
        reason: String(b.reason).trim(),
        granted_by: auth.ctx.email,
        expires_at: isIsoTimestamp(b.expiresAt) ? b.expiresAt : null,
        active: true,
      },
    });
    if (r.ok) {
      await restQuery(auth.ctx, "ems_access_audit_logs", {
        method: "POST",
        body: { actor_email: auth.ctx.email, actor_role: auth.ctx.role, action: "employee_override_created", module: String(b.module).trim(), affected_record: b.employeeId, updated_value: { permission: b.permissionCode, scope: b.scope, effect: b.effect, expiresAt: b.expiresAt || null }, result: "success" },
      });
    }
    return r.ok ? jsonResponse({ override: r.data }, 201) : jsonResponse({ error: r.error }, r.status);
  }

  if (action === "revoke-temp-grant") {
    if (!isCleanString(b.id, 10, 64)) return jsonResponse({ error: "Invalid grant ID." }, 400);
    const r = await restQuery(auth.ctx, `ems_temporary_access_grants?id=eq.${encodeURIComponent(String(b.id))}`, {
      method: "PATCH",
      body: { revoked_at: new Date().toISOString(), revoked_by: auth.ctx.email },
    });
    return r.ok ? jsonResponse({ ok: true }) : jsonResponse({ error: r.error }, r.status);
  }

  if (action === "assign-employee-role") {
    if (!isSafeId(b.employeeId) || !isEnumValue(b.roleCode, ALL_ROLES)) return jsonResponse({ error: "Invalid employee or role code." }, 400);
    // Explicitly guard system_admin assignment — never silent!
    if (b.roleCode === "system_admin" && b.confirmSystemAdmin !== true) {
      return jsonResponse({ error: "Explicit confirmation required to grant System Administrator role." }, 403);
    }
    const r = await restQuery(auth.ctx, "ems_employee_roles", {
      method: "POST",
      prefer: "resolution=merge-duplicates,return=representation",
      body: { employee_id: b.employeeId, role_code: b.roleCode as OrgRoleCode, is_primary: b.isPrimary === true, assigned_by: auth.ctx.email, active: true },
    });
    if (r.ok) {
      await restQuery(auth.ctx, "ems_access_audit_logs", {
        method: "POST",
        body: { actor_email: auth.ctx.email, actor_role: auth.ctx.role, action: "employee_role_assigned", module: "access_control", affected_record: b.employeeId, updated_value: { roleCode: b.roleCode }, result: "success" },
      });
    }
    return r.ok ? jsonResponse({ assignment: r.data }, 201) : jsonResponse({ error: r.error }, r.status);
  }

  return jsonResponse({ error: "Unknown access control action." }, 400);
}
