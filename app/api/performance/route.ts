import { requireAuthedContext, restQuery, jsonResponse, readBoundedJson } from "../../../lib/supabase-rpc";
import { isUuid, isCleanString, isIsoDate, isEnumValue, isSafeId } from "../../../lib/validation";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = await requireAuthedContext(req);
  if (!auth.ok) return auth.response;
  const [goals, reviews, warnings, recognitions] = await Promise.all([
    restQuery(auth.ctx, "ems_goals?order=created_at.desc&limit=200"),
    restQuery(auth.ctx, "ems_performance_reviews?order=created_at.desc&limit=200"),
    restQuery(auth.ctx, "ems_warnings?order=created_at.desc&limit=200"),
    restQuery(auth.ctx, "ems_recognitions?order=created_at.desc&limit=200"),
  ]);
  return jsonResponse({
    goals: goals.ok ? goals.data : [],
    reviews: reviews.ok ? reviews.data : [],
    warnings: warnings.ok ? warnings.data : [],
    recognitions: recognitions.ok ? recognitions.data : [],
  });
}

export async function POST(req: Request) {
  const auth = await requireAuthedContext(req, { requireWriteOrigin: true });
  if (!auth.ok) return auth.response;
  const parsed = await readBoundedJson(req, 32_000);
  if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status);
  const b = parsed.data;
  const action = String(b.action || "");

  if (action === "create-goal") {
    const empId = isSafeId(b.employeeId) ? b.employeeId : auth.ctx.employeeId;
    if (!empId || !isCleanString(b.title, 2, 180)) return jsonResponse({ error: "Employee and goal title required." }, 400);
    const r = await restQuery(auth.ctx, "ems_goals", {
      method: "POST",
      prefer: "return=representation",
      body: {
        employee_id: empId,
        title: String(b.title).trim(),
        kpi_metric: typeof b.kpiMetric === "string" ? b.kpiMetric.trim().slice(0, 120) : "",
        target_value: typeof b.targetValue === "string" ? b.targetValue.trim().slice(0, 120) : "",
        cycle: typeof b.cycle === "string" ? b.cycle.trim().slice(0, 40) : "Annual",
        due_date: isIsoDate(b.dueDate) ? b.dueDate : null,
        created_by: auth.ctx.email,
      },
    });
    return r.ok ? jsonResponse({ goal: r.data }, 201) : jsonResponse({ error: r.error }, r.status);
  }

  if (action === "create-review") {
    if (!["Admin", "HR", "Manager"].includes(auth.ctx.role)) return jsonResponse({ error: "Manager, HR, or Admin role required." }, 403);
    if (!isSafeId(b.employeeId) || !isEnumValue(b.reviewCycle, ["Monthly", "Quarterly", "Annual"] as const) || !isCleanString(b.periodLabel, 2, 80)) {
      return jsonResponse({ error: "Employee, review cycle, and period label required." }, 400);
    }
    const rating = typeof b.rating === "number" && b.rating >= 1 && b.rating <= 5 ? b.rating : null;
    const r = await restQuery(auth.ctx, "ems_performance_reviews", {
      method: "POST",
      prefer: "return=representation",
      body: {
        employee_id: b.employeeId,
        reviewer_id: auth.ctx.employeeId || null,
        review_cycle: b.reviewCycle,
        period_label: String(b.periodLabel).trim(),
        manager_feedback: typeof b.managerFeedback === "string" ? b.managerFeedback.trim().slice(0, 4000) : "",
        rating,
        training_recommendations: typeof b.trainingRecommendations === "string" ? b.trainingRecommendations.trim().slice(0, 2000) : "",
        improvement_plan: typeof b.improvementPlan === "string" ? b.improvementPlan.trim().slice(0, 2000) : "",
        status: "Manager Review",
      },
    });
    return r.ok ? jsonResponse({ review: r.data }, 201) : jsonResponse({ error: r.error }, r.status);
  }

  if (action === "issue-warning") {
    if (!["Admin", "HR"].includes(auth.ctx.role)) return jsonResponse({ error: "HR or Administrator role required." }, 403);
    if (!isSafeId(b.employeeId) || !isCleanString(b.subject, 3, 180) || !isCleanString(b.details, 5, 4000)) {
      return jsonResponse({ error: "Employee, subject, and documented details required." }, 400);
    }
    const r = await restQuery(auth.ctx, "ems_warnings", {
      method: "POST",
      prefer: "return=representation",
      body: {
        employee_id: b.employeeId,
        issued_by_email: auth.ctx.email,
        subject: String(b.subject).trim(),
        details: String(b.details).trim(),
        severity: isEnumValue(b.severity, ["Advisory", "Formal", "Final"] as const) ? b.severity : "Advisory",
        resolution_status: "Open",
      },
    });
    return r.ok ? jsonResponse({ warning: r.data }, 201) : jsonResponse({ error: r.error }, r.status);
  }

  if (action === "respond-warning") {
    if (!isUuid(b.id) || !isCleanString(b.response, 2, 4000)) return jsonResponse({ error: "Valid warning ID and response required." }, 400);
    const r = await restQuery(auth.ctx, `ems_warnings?id=eq.${b.id}`, {
      method: "PATCH",
      body: {
        employee_response: String(b.response).trim(),
        appeal_requested: b.appeal === true,
        resolution_status: b.appeal === true ? "Under Appeal" : "Acknowledged",
      },
    });
    return r.ok ? jsonResponse({ ok: true }) : jsonResponse({ error: r.error }, r.status);
  }

  if (action === "recognize") {
    if (!["Admin", "HR", "Manager"].includes(auth.ctx.role)) return jsonResponse({ error: "Manager, HR, or Admin role required." }, 403);
    if (!isSafeId(b.employeeId) || !isCleanString(b.badgeTitle, 2, 100) || !isCleanString(b.message, 3, 2000)) {
      return jsonResponse({ error: "Employee, badge title, and appreciation message required." }, 400);
    }
    const r = await restQuery(auth.ctx, "ems_recognitions", {
      method: "POST",
      prefer: "return=representation",
      body: { employee_id: b.employeeId, given_by_email: auth.ctx.email, badge_title: String(b.badgeTitle).trim(), message: String(b.message).trim() },
    });
    return r.ok ? jsonResponse({ recognition: r.data }, 201) : jsonResponse({ error: r.error }, r.status);
  }

  return jsonResponse({ error: "Unknown performance action." }, 400);
}
