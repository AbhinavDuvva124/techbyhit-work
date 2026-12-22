import { requireAuthedContext, restQuery, jsonResponse, readBoundedJson } from "../../../lib/supabase-rpc";
import { EMAIL_PERMISSIONS } from "../../../lib/rbac";
import { isEmail, isEnumValue, isIsoTimestamp, normalizeEmail } from "../../../lib/validation";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = await requireAuthedContext(req);
  if (!auth.ok) return auth.response;
  const [aliases, delegations] = await Promise.all([
    restQuery(auth.ctx, "ems_email_aliases?order=alias_email.asc"),
    restQuery(auth.ctx, "ems_email_delegations?active=eq.true&order=created_at.desc&limit=200"),
  ]);
  return jsonResponse({
    aliases: aliases.ok ? aliases.data : [],
    delegations: delegations.ok ? delegations.data : [],
    permissions: EMAIL_PERMISSIONS,
  });
}

export async function POST(req: Request) {
  const auth = await requireAuthedContext(req, { requireWriteOrigin: true, allowedRoles: ["Admin"] });
  if (!auth.ok) return auth.response;
  const parsed = await readBoundedJson(req, 16_000);
  if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status);
  const b = parsed.data;
  const action = String(b.action || "");

  if (action === "delegate") {
    if (!isEmail(b.aliasEmail) || !String(b.aliasEmail).toLowerCase().endsWith("@techbyhit.com") || !isEmail(b.delegateEmail) || !isEnumValue(b.permissionCode, EMAIL_PERMISSIONS)) {
      return jsonResponse({ error: "Valid @techbyhit.com alias, delegate email, and permission required." }, 400);
    }
    const alias = normalizeEmail(String(b.aliasEmail));
    const aliasCheck = await restQuery<{ verification_status: string }[]>(auth.ctx, `ems_email_aliases?alias_email=eq.${encodeURIComponent(alias)}&limit=1`);
    if (aliasCheck.ok && aliasCheck.data[0]?.verification_status === "pending" && b.permissionCode === "send_alias") {
      return jsonResponse({ error: "This email alias is pending provider verification and cannot be delegated for sending yet." }, 409);
    }
    const r = await restQuery(auth.ctx, "ems_email_delegations", {
      method: "POST",
      prefer: "resolution=merge-duplicates,return=representation",
      body: {
        alias_email: alias,
        delegate_email: normalizeEmail(String(b.delegateEmail)),
        permission_code: b.permissionCode,
        granted_by: auth.ctx.email,
        expires_at: isIsoTimestamp(b.expiresAt) ? b.expiresAt : null,
        active: true,
      },
    });
    if (r.ok) {
      await restQuery(auth.ctx, "ems_access_audit_logs", {
        method: "POST",
        body: { actor_email: auth.ctx.email, actor_role: auth.ctx.role, action: "email_delegation_updated", module: "email_permissions", affected_record: `${alias}->${b.delegateEmail}`, updated_value: { permission: b.permissionCode }, result: "success" },
      });
    }
    return r.ok ? jsonResponse({ delegation: r.data }, 201) : jsonResponse({ error: r.error }, r.status);
  }

  return jsonResponse({ error: "Unknown email permission action." }, 400);
}
