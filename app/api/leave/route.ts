import { requireAuthedContext, restQuery, rpcCall, jsonResponse, readBoundedJson } from "../../../lib/supabase-rpc";
import { isUuid, isIsoDate, isCleanString, isEnumValue } from "../../../lib/validation";

export const dynamic = "force-dynamic";

const LEAVE_TYPES = ["Casual Leave", "Sick Leave", "Earned Leave", "Paid Leave", "Unpaid Leave", "Emergency Leave", "Compensatory Leave", "Compensatory Off", "Maternity Leave", "Paternity Leave", "Special Leave"] as const;
const DAY_PARTS = ["Full Day", "First Half", "Second Half"] as const;

export async function GET(req: Request) {
  const auth = await requireAuthedContext(req);
  if (!auth.ok) return auth.response;
  const [policies, balances, requests, ledger] = await Promise.all([
    restQuery(auth.ctx, "ems_leave_policies?order=leave_type.asc"),
    restQuery(auth.ctx, "ems_leave_balances?order=year.desc,leave_type.asc"),
    restQuery(auth.ctx, "ems_leave_requests?order=created_at.desc&limit=300"),
    restQuery(auth.ctx, "ems_leave_balance_ledger?order=created_at.desc&limit=200"),
  ]);
  if (!policies.ok) return jsonResponse({ error: policies.error }, policies.status);
  return jsonResponse({
    policies: policies.data,
    balances: balances.ok ? balances.data : [],
    requests: requests.ok ? requests.data : [],
    ledger: ledger.ok ? ledger.data : [],
  });
}

export async function POST(req: Request) {
  const auth = await requireAuthedContext(req, { requireWriteOrigin: true });
  if (!auth.ok) return auth.response;
  const parsed = await readBoundedJson(req, 16_000);
  if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status);
  const b = parsed.data;
  const action = String(b.action || "");

  if (action === "apply") {
    if (!auth.ctx.employeeId) return jsonResponse({ error: "Linked employee record required to apply for leave." }, 403);
    if (!isEnumValue(b.leaveType, LEAVE_TYPES) || !isIsoDate(b.fromDate) || !isIsoDate(b.toDate) || !isCleanString(b.reason, 3, 2000)) {
      return jsonResponse({ error: "Provide valid leave type, dates, and reason." }, 400);
    }
    if (b.toDate < b.fromDate) return jsonResponse({ error: "End date must be on or after start date." }, 400);
    const dayPart = isEnumValue(b.dayPart, DAY_PARTS) ? b.dayPart : "Full Day";
    const diffDays = Math.floor((Date.parse(b.toDate) - Date.parse(b.fromDate)) / 86_400_000) + 1;
    if (dayPart !== "Full Day" && diffDays !== 1) return jsonResponse({ error: "Half-day leave must be a single date." }, 400);
    const totalDays = dayPart === "Full Day" ? diffDays : 0.5;

    const r = await restQuery(auth.ctx, "ems_leave_requests", {
      method: "POST",
      prefer: "return=representation",
      body: {
        employee_id: auth.ctx.employeeId,
        leave_type: b.leaveType,
        from_date: b.fromDate,
        to_date: b.toDate,
        day_part: dayPart,
        total_days: totalDays,
        reason: String(b.reason).trim(),
        status: auth.ctx.role === "Manager" ? "Pending HR" : "Pending Manager",
      },
    });
    return r.ok ? jsonResponse({ request: r.data }, 201) : jsonResponse({ error: r.error }, r.status);
  }

  if (action === "decide") {
    if (!isUuid(b.id) || !isEnumValue(b.decision, ["Approved", "Rejected", "Cancelled"] as const)) {
      return jsonResponse({ error: "Invalid leave decision." }, 400);
    }
    const r = await rpcCall(auth.ctx, "ems_decide_leave_request", {
      p_id: b.id,
      p_decision: b.decision,
      p_reason: typeof b.reason === "string" ? b.reason.trim().slice(0, 1000) : null,
    });
    return r.ok ? jsonResponse(r.data) : jsonResponse({ error: r.error }, r.status);
  }

  if (action === "update-policy") {
    if (!["Admin", "HR"].includes(auth.ctx.role)) return jsonResponse({ error: "HR or Administrator role required." }, 403);
    if (!isEnumValue(b.leaveType, LEAVE_TYPES)) return jsonResponse({ error: "Invalid leave type." }, 400);
    const annual = Number(b.annualDays);
    const accrual = Number(b.monthlyAccrual ?? 0);
    const cf = Number(b.carryForwardLimit ?? 0);
    if (!Number.isFinite(annual) || annual < 0 || annual > 365 || !Number.isFinite(accrual) || accrual < 0 || accrual > 31 || !Number.isFinite(cf) || cf < 0 || cf > 365) {
      return jsonResponse({ error: "Invalid policy numbers." }, 400);
    }
    const r = await restQuery(auth.ctx, `ems_leave_policies?leave_type=eq.${encodeURIComponent(b.leaveType)}`, {
      method: "PATCH",
      prefer: "return=representation",
      body: { annual_days: annual, monthly_accrual: accrual, carry_forward_limit: cf, allow_half_day: b.allowHalfDay !== false, requires_hr_approval: b.requiresHrApproval !== false, updated_at: new Date().toISOString() },
    });
    return r.ok ? jsonResponse({ policy: r.data }) : jsonResponse({ error: r.error }, r.status);
  }

  return jsonResponse({ error: "Unknown leave action." }, 400);
}
