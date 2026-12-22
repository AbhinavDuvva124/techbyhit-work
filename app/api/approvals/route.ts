import { requireAuthedContext, restQuery, rpcCall, jsonResponse, readBoundedJson } from "../../../lib/supabase-rpc";
import { resolveApprovalChain, checkSeparationOfDuties } from "../../../lib/rbac";
import { isUuid, isCleanString, isEnumValue, isEmail } from "../../../lib/validation";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = await requireAuthedContext(req);
  if (!auth.ok) return auth.response;
  const [policies, requests, steps] = await Promise.all([
    restQuery(auth.ctx, "ems_approval_policies?order=name.asc"),
    restQuery(auth.ctx, "ems_approval_requests?order=created_at.desc&limit=200"),
    restQuery(auth.ctx, "ems_approval_steps?order=step_order.asc&limit=1000"),
  ]);
  return jsonResponse({
    policies: policies.ok ? policies.data : [],
    requests: requests.ok ? requests.data : [],
    steps: steps.ok ? steps.data : [],
  });
}

export async function POST(req: Request) {
  const auth = await requireAuthedContext(req, { requireWriteOrigin: true });
  if (!auth.ok) return auth.response;
  const parsed = await readBoundedJson(req, 32_000);
  if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status);
  const b = parsed.data;
  const action = String(b.action || "");

  if (action === "submit") {
    if (!isCleanString(b.policyCode, 2, 60) || !isCleanString(b.requestType, 2, 60) || !isCleanString(b.title, 3, 200)) {
      return jsonResponse({ error: "Policy code, request type, and title required." }, 400);
    }
    const amount = typeof b.amountInr === "number" && Number.isFinite(b.amountInr) && b.amountInr >= 0 ? b.amountInr : null;
    const risk = isEnumValue(b.riskLevel, ["low", "normal", "high", "critical"] as const) ? b.riskLevel : "normal";
    const chain = resolveApprovalChain(String(b.requestType), amount ?? 0);

    const r = await restQuery<{ id: string }[]>(auth.ctx, "ems_approval_requests", {
      method: "POST",
      prefer: "return=representation",
      body: {
        policy_code: String(b.policyCode).trim(),
        request_type: String(b.requestType).trim(),
        title: String(b.title).trim(),
        department_code: typeof b.departmentCode === "string" ? b.departmentCode.trim().slice(0, 50) : null,
        requester_employee_id: auth.ctx.employeeId || null,
        requester_email: auth.ctx.email,
        amount_inr: amount,
        risk_level: risk,
        payload: b.payload && typeof b.payload === "object" ? b.payload : {},
        status: "Pending",
        current_step: 1,
        deadline_at: new Date(Date.now() + 48 * 3600_000).toISOString(),
      },
    });
    if (!r.ok) return jsonResponse({ error: r.error }, r.status);
    const reqId = Array.isArray(r.data) ? r.data[0]?.id : undefined;
    if (reqId) {
      for (let i = 0; i < chain.length; i++) {
        await restQuery(auth.ctx, "ems_approval_steps", {
          method: "POST",
          body: { request_id: reqId, step_order: i + 1, approver_role: chain[i], status: "Pending", due_at: new Date(Date.now() + (i + 1) * 48 * 3600_000).toISOString() },
        });
      }
    }
    return jsonResponse({ request: r.data, chain }, 201);
  }

  if (action === "decide-step") {
    if (!isUuid(b.stepId) || !isEnumValue(b.decision, ["Approved", "Rejected", "Revision Requested"] as const)) {
      return jsonResponse({ error: "Valid step ID and decision required." }, 400);
    }
    // Check separation of duties if provided
    if (typeof b.creatorEmail === "string" && isEmail(b.creatorEmail)) {
      const sod = checkSeparationOfDuties({ creatorEmail: b.creatorEmail, approverEmail: auth.ctx.email });
      if (!sod.ok) return jsonResponse({ error: sod.conflict }, 403);
    }
    const r = await rpcCall(auth.ctx, "ems_decide_approval_step", {
      p_step_id: b.stepId,
      p_decision: b.decision,
      p_note: typeof b.note === "string" ? b.note.trim().slice(0, 1000) : null,
    });
    return r.ok ? jsonResponse(r.data) : jsonResponse({ error: r.error }, r.status);
  }

  return jsonResponse({ error: "Unknown approval action." }, 400);
}
