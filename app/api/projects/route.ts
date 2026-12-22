import { requireAuthedContext, restQuery, jsonResponse, readBoundedJson } from "../../../lib/supabase-rpc";
import { isUuid, isIsoDate, isCleanString, isEnumValue, isSafeId } from "../../../lib/validation";

export const dynamic = "force-dynamic";

const TASK_STATUSES = ["To Do", "In Progress", "Under Review", "Approved", "Completed", "On Hold", "Changes Requested", "Cancelled"] as const;
const PRIORITIES = ["Low", "Medium", "High", "Critical"] as const;
const PROJECT_STATUSES = ["Planning", "Active", "On Hold", "Completed", "Cancelled"] as const;

export async function GET(req: Request) {
  const auth = await requireAuthedContext(req);
  if (!auth.ok) return auth.response;
  const view = new URL(req.url).searchParams.get("view") || "all";

  if (view === "all") {
    const [projects, tasks, milestones] = await Promise.all([
      restQuery(auth.ctx, "ems_projects?order=created_at.desc&limit=200"),
      restQuery(auth.ctx, "ems_tasks?order=due_date.asc.nullslast,created_at.desc&limit=500"),
      restQuery(auth.ctx, "ems_project_milestones?order=due_date.asc.nullslast&limit=300"),
    ]);
    if (!projects.ok) return jsonResponse({ error: projects.error }, projects.status);
    return jsonResponse({ projects: projects.data, tasks: tasks.ok ? tasks.data : [], milestones: milestones.ok ? milestones.data : [] });
  }

  if (view === "task-detail") {
    const id = new URL(req.url).searchParams.get("id");
    if (!isUuid(id)) return jsonResponse({ error: "Invalid task ID." }, 400);
    const [checklists, comments, timeLogs, extensions, activity] = await Promise.all([
      restQuery(auth.ctx, `ems_task_checklists?task_id=eq.${id}&order=position.asc`),
      restQuery(auth.ctx, `ems_task_comments?task_id=eq.${id}&order=created_at.asc`),
      restQuery(auth.ctx, `ems_task_time_logs?task_id=eq.${id}&order=created_at.desc`),
      restQuery(auth.ctx, `ems_task_extensions?task_id=eq.${id}&order=created_at.desc`),
      restQuery(auth.ctx, `ems_task_activity?task_id=eq.${id}&order=created_at.desc&limit=50`),
    ]);
    return jsonResponse({
      checklists: checklists.ok ? checklists.data : [],
      comments: comments.ok ? comments.data : [],
      timeLogs: timeLogs.ok ? timeLogs.data : [],
      extensions: extensions.ok ? extensions.data : [],
      activity: activity.ok ? activity.data : [],
    });
  }

  return jsonResponse({ error: "Unknown view." }, 400);
}

export async function POST(req: Request) {
  const auth = await requireAuthedContext(req, { requireWriteOrigin: true });
  if (!auth.ok) return auth.response;
  const parsed = await readBoundedJson(req, 32_000);
  if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status);
  const b = parsed.data;
  const action = String(b.action || "");

  if (action === "create-project") {
    if (!["Admin", "Manager"].includes(auth.ctx.role)) return jsonResponse({ error: "Manager or Administrator role required." }, 403);
    if (!isCleanString(b.name, 2, 160)) return jsonResponse({ error: "Project name is required." }, 400);
    const code = "PRJ-" + crypto.randomUUID().slice(0, 6).toUpperCase();
    const r = await restQuery(auth.ctx, "ems_projects", {
      method: "POST",
      prefer: "return=representation",
      body: {
        code,
        name: String(b.name).trim(),
        description: typeof b.description === "string" ? b.description.trim().slice(0, 4000) : "",
        owner_id: isSafeId(b.ownerId) ? b.ownerId : auth.ctx.employeeId,
        client_ref: typeof b.clientRef === "string" ? b.clientRef.trim().slice(0, 120) : null,
        start_date: isIsoDate(b.startDate) ? b.startDate : null,
        deadline: isIsoDate(b.deadline) ? b.deadline : null,
        status: isEnumValue(b.status, PROJECT_STATUSES) ? b.status : "Active",
        created_by: auth.ctx.email,
      },
    });
    return r.ok ? jsonResponse({ project: r.data }, 201) : jsonResponse({ error: r.error }, r.status);
  }

  if (action === "create-milestone") {
    if (!["Admin", "Manager"].includes(auth.ctx.role)) return jsonResponse({ error: "Manager or Administrator role required." }, 403);
    if (!isUuid(b.projectId) || !isCleanString(b.title, 2, 160)) return jsonResponse({ error: "Valid project and milestone title required." }, 400);
    const r = await restQuery(auth.ctx, "ems_project_milestones", {
      method: "POST",
      prefer: "return=representation",
      body: { project_id: b.projectId, title: String(b.title).trim(), due_date: isIsoDate(b.dueDate) ? b.dueDate : null, status: "Open" },
    });
    return r.ok ? jsonResponse({ milestone: r.data }, 201) : jsonResponse({ error: r.error }, r.status);
  }

  if (action === "create-task") {
    if (!["Admin", "Manager"].includes(auth.ctx.role)) return jsonResponse({ error: "Manager or Administrator role required." }, 403);
    if (!isCleanString(b.title, 2, 200) || !isSafeId(b.assigneeId)) return jsonResponse({ error: "Task title and assignee are required." }, 400);
    const taskCode = "TSK-" + crypto.randomUUID().slice(0, 8).toUpperCase();
    const est = Number(b.estimatedMinutes ?? 0);
    const r = await restQuery(auth.ctx, "ems_tasks", {
      method: "POST",
      prefer: "return=representation",
      body: {
        task_code: taskCode,
        project_id: isUuid(b.projectId) ? b.projectId : null,
        milestone_id: isUuid(b.milestoneId) ? b.milestoneId : null,
        title: String(b.title).trim(),
        description: typeof b.description === "string" ? b.description.trim().slice(0, 6000) : "",
        assignee_id: b.assigneeId,
        reviewer_id: isSafeId(b.reviewerId) ? b.reviewerId : null,
        priority: isEnumValue(b.priority, PRIORITIES) ? b.priority : "Medium",
        status: isEnumValue(b.status, TASK_STATUSES) ? b.status : "To Do",
        due_date: isIsoDate(b.dueDate) ? b.dueDate : null,
        estimated_minutes: Number.isInteger(est) && est >= 0 && est <= 100000 ? est : 0,
        recurrence_rule: isEnumValue(b.recurrenceRule, ["daily", "weekly", "biweekly", "monthly"] as const) ? b.recurrenceRule : null,
        parent_task_id: isUuid(b.parentTaskId) ? b.parentTaskId : null,
        depends_on_task_id: isUuid(b.dependsOnTaskId) ? b.dependsOnTaskId : null,
        created_by: auth.ctx.email,
      },
    });
    return r.ok ? jsonResponse({ task: r.data }, 201) : jsonResponse({ error: r.error }, r.status);
  }

  if (action === "update-task-status") {
    if (!isUuid(b.id) || !isEnumValue(b.status, TASK_STATUSES)) return jsonResponse({ error: "Invalid task ID or status." }, 400);
    if (["Approved", "Completed"].includes(b.status) && !["Admin", "Manager"].includes(auth.ctx.role)) {
      return jsonResponse({ error: "Only Manager or Administrator can approve or finalize tasks. Submit Under Review." }, 403);
    }
    const patch: Record<string, unknown> = { status: b.status, updated_at: new Date().toISOString() };
    if (typeof b.reviewNote === "string") patch.review_note = b.reviewNote.trim().slice(0, 1000);
    if (b.status === "Completed") patch.completed_at = new Date().toISOString();
    const r = await restQuery(auth.ctx, `ems_tasks?id=eq.${b.id}`, { method: "PATCH", prefer: "return=representation", body: patch });
    if (r.ok) {
      await restQuery(auth.ctx, "ems_task_activity", { method: "POST", body: { task_id: b.id, actor_email: auth.ctx.email, action: `Status changed to ${b.status}` } });
    }
    return r.ok ? jsonResponse({ task: r.data }) : jsonResponse({ error: r.error }, r.status);
  }

  if (action === "add-checklist") {
    if (!isUuid(b.taskId) || !isCleanString(b.label, 1, 240)) return jsonResponse({ error: "Invalid checklist item." }, 400);
    const r = await restQuery(auth.ctx, "ems_task_checklists", { method: "POST", prefer: "return=representation", body: { task_id: b.taskId, label: String(b.label).trim() } });
    return r.ok ? jsonResponse({ item: r.data }, 201) : jsonResponse({ error: r.error }, r.status);
  }

  if (action === "toggle-checklist") {
    if (!isUuid(b.id) || typeof b.done !== "boolean") return jsonResponse({ error: "Invalid checklist update." }, 400);
    const r = await restQuery(auth.ctx, `ems_task_checklists?id=eq.${b.id}`, { method: "PATCH", body: { done: b.done, updated_at: new Date().toISOString() } });
    return r.ok ? jsonResponse({ ok: true }) : jsonResponse({ error: r.error }, r.status);
  }

  if (action === "comment-task") {
    if (!isUuid(b.taskId) || !isCleanString(b.body, 1, 4000)) return jsonResponse({ error: "Comment text is required." }, 400);
    const r = await restQuery(auth.ctx, "ems_task_comments", { method: "POST", prefer: "return=representation", body: { task_id: b.taskId, author_email: auth.ctx.email, author_employee_id: auth.ctx.employeeId || null, body: String(b.body).trim() } });
    return r.ok ? jsonResponse({ comment: r.data }, 201) : jsonResponse({ error: r.error }, r.status);
  }

  if (action === "log-time") {
    if (!isUuid(b.taskId) || !auth.ctx.employeeId) return jsonResponse({ error: "Task ID and linked employee required." }, 400);
    const minutes = Number(b.minutes);
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) return jsonResponse({ error: "Minutes must be 1–1440." }, 400);
    const r = await restQuery(auth.ctx, "ems_task_time_logs", { method: "POST", prefer: "return=representation", body: { task_id: b.taskId, employee_id: auth.ctx.employeeId, minutes, work_date: isIsoDate(b.workDate) ? b.workDate : new Date().toISOString().slice(0, 10), note: typeof b.note === "string" ? b.note.trim().slice(0, 500) : "" } });
    return r.ok ? jsonResponse({ log: r.data }, 201) : jsonResponse({ error: r.error }, r.status);
  }

  if (action === "request-extension") {
    if (!isUuid(b.taskId) || !auth.ctx.employeeId || !isIsoDate(b.requestedDueDate) || !isCleanString(b.reason, 5, 1000)) {
      return jsonResponse({ error: "Valid task, proposed date, and reason required." }, 400);
    }
    const r = await restQuery(auth.ctx, "ems_task_extensions", { method: "POST", prefer: "return=representation", body: { task_id: b.taskId, requested_by: auth.ctx.employeeId, requested_due_date: b.requestedDueDate, reason: String(b.reason).trim(), status: "Pending" } });
    return r.ok ? jsonResponse({ extension: r.data }, 201) : jsonResponse({ error: r.error }, r.status);
  }

  return jsonResponse({ error: "Unknown projects/tasks action." }, 400);
}
