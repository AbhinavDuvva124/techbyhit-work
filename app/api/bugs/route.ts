import { requireAuthedContext, restQuery, jsonResponse, readBoundedJson } from "../../../lib/supabase-rpc";
import { isUuid, isCleanString, isEnumValue, isSafeId } from "../../../lib/validation";

export const dynamic = "force-dynamic";

const BUG_STATUSES = ["Open", "Assigned", "In Progress", "Fixed", "Testing", "Verified", "Closed", "Reopened", "Rejected"] as const;
const SEVERITIES = ["Low", "Medium", "High", "Critical"] as const;
const PRIORITIES = ["Low", "Medium", "High", "Urgent"] as const;

export async function GET(req: Request) {
  const auth = await requireAuthedContext(req);
  if (!auth.ok) return auth.response;
  const id = new URL(req.url).searchParams.get("id");
  if (id) {
    if (!isUuid(id)) return jsonResponse({ error: "Invalid bug ID." }, 400);
    const [comments, history] = await Promise.all([
      restQuery(auth.ctx, `ems_bug_comments?bug_id=eq.${id}&order=created_at.asc`),
      restQuery(auth.ctx, `ems_bug_history?bug_id=eq.${id}&order=created_at.desc`),
    ]);
    return jsonResponse({ comments: comments.ok ? comments.data : [], history: history.ok ? history.data : [] });
  }
  const r = await restQuery(auth.ctx, "ems_bugs?order=created_at.desc&limit=300");
  return r.ok ? jsonResponse({ bugs: r.data }) : jsonResponse({ error: r.error }, r.status);
}

export async function POST(req: Request) {
  const auth = await requireAuthedContext(req, { requireWriteOrigin: true });
  if (!auth.ok) return auth.response;
  const parsed = await readBoundedJson(req, 32_000);
  if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status);
  const b = parsed.data;
  const action = String(b.action || "");

  if (action === "create") {
    if (!isCleanString(b.title, 3, 200)) return jsonResponse({ error: "Bug title (3+ characters) is required." }, 400);
    const code = "BUG-" + crypto.randomUUID().slice(0, 8).toUpperCase();
    const r = await restQuery(auth.ctx, "ems_bugs", {
      method: "POST",
      prefer: "return=representation",
      body: {
        bug_code: code,
        project_id: isUuid(b.projectId) ? b.projectId : null,
        title: String(b.title).trim(),
        description: typeof b.description === "string" ? b.description.trim().slice(0, 6000) : "",
        reproduction_steps: typeof b.reproductionSteps === "string" ? b.reproductionSteps.trim().slice(0, 4000) : "",
        expected_result: typeof b.expectedResult === "string" ? b.expectedResult.trim().slice(0, 2000) : "",
        actual_result: typeof b.actualResult === "string" ? b.actualResult.trim().slice(0, 2000) : "",
        reporter_id: auth.ctx.employeeId || null,
        developer_id: isSafeId(b.developerId) ? b.developerId : null,
        tester_id: isSafeId(b.testerId) ? b.testerId : null,
        severity: isEnumValue(b.severity, SEVERITIES) ? b.severity : "Medium",
        priority: isEnumValue(b.priority, PRIORITIES) ? b.priority : "Medium",
        status: isSafeId(b.developerId) ? "Assigned" : "Open",
      },
    });
    return r.ok ? jsonResponse({ bug: r.data }, 201) : jsonResponse({ error: r.error }, r.status);
  }

  if (action === "transition") {
    if (!isUuid(b.id) || !isEnumValue(b.status, BUG_STATUSES)) return jsonResponse({ error: "Invalid bug ID or status." }, 400);
    const patch: Record<string, unknown> = { status: b.status, updated_at: new Date().toISOString() };
    if (isSafeId(b.developerId)) patch.developer_id = b.developerId;
    if (isSafeId(b.testerId)) patch.tester_id = b.testerId;
    if (typeof b.resolutionNotes === "string") patch.resolution_notes = b.resolutionNotes.trim().slice(0, 4000);
    const r = await restQuery(auth.ctx, `ems_bugs?id=eq.${b.id}`, { method: "PATCH", prefer: "return=representation", body: patch });
    if (r.ok) {
      await restQuery(auth.ctx, "ems_bug_history", {
        method: "POST",
        body: { bug_id: b.id, actor_email: auth.ctx.email, to_status: b.status, note: typeof b.note === "string" ? b.note.trim().slice(0, 500) : "" },
      });
    }
    return r.ok ? jsonResponse({ bug: r.data }) : jsonResponse({ error: r.error }, r.status);
  }

  if (action === "comment") {
    if (!isUuid(b.bugId) || !isCleanString(b.body, 1, 4000)) return jsonResponse({ error: "Comment text is required." }, 400);
    const r = await restQuery(auth.ctx, "ems_bug_comments", { method: "POST", prefer: "return=representation", body: { bug_id: b.bugId, author_email: auth.ctx.email, body: String(b.body).trim() } });
    return r.ok ? jsonResponse({ comment: r.data }, 201) : jsonResponse({ error: r.error }, r.status);
  }

  return jsonResponse({ error: "Unknown bug action." }, 400);
}
