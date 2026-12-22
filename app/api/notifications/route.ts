import { requireAuthedContext, restQuery, jsonResponse, readBoundedJson } from "../../../lib/supabase-rpc";
import { isUuid } from "../../../lib/validation";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = await requireAuthedContext(req);
  if (!auth.ok) return auth.response;
  const [items, prefs] = await Promise.all([
    restQuery<{ id: string; read_at: string | null }[]>(auth.ctx, "ems_notifications?order=created_at.desc&limit=150"),
    restQuery(auth.ctx, `ems_notification_preferences?user_email=eq.${encodeURIComponent(auth.ctx.email)}&limit=1`),
  ]);
  if (!items.ok) return jsonResponse({ error: items.error }, items.status);
  const unreadCount = Array.isArray(items.data) ? items.data.filter((n) => !n.read_at).length : 0;
  return jsonResponse({ notifications: items.data, unreadCount, preferences: prefs.ok && Array.isArray(prefs.data) ? prefs.data[0] || null : null });
}

export async function POST(req: Request) {
  const auth = await requireAuthedContext(req, { requireWriteOrigin: true });
  if (!auth.ok) return auth.response;
  const parsed = await readBoundedJson(req, 4096);
  if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status);
  const b = parsed.data;
  const action = String(b.action || "");

  if (action === "mark-read") {
    if (!isUuid(b.id)) return jsonResponse({ error: "Invalid notification ID." }, 400);
    const r = await restQuery(auth.ctx, `ems_notifications?id=eq.${b.id}`, { method: "PATCH", body: { read_at: new Date().toISOString() } });
    return r.ok ? jsonResponse({ ok: true }) : jsonResponse({ error: r.error }, r.status);
  }

  if (action === "mark-all-read") {
    const r = await restQuery(auth.ctx, "ems_notifications?read_at=is.null", { method: "PATCH", body: { read_at: new Date().toISOString() } });
    return r.ok ? jsonResponse({ ok: true }) : jsonResponse({ error: r.error }, r.status);
  }

  if (action === "update-preferences") {
    const r = await restQuery(auth.ctx, "ems_notification_preferences", {
      method: "POST",
      prefer: "resolution=merge-duplicates,return=representation",
      body: {
        user_email: auth.ctx.email,
        in_app_enabled: b.inAppEnabled !== false,
        email_enabled: b.emailEnabled === true,
        task_reminders: b.taskReminders !== false,
        meeting_reminders: b.meetingReminders !== false,
        leave_updates: b.leaveUpdates !== false,
        message_alerts: b.messageAlerts !== false,
        updated_at: new Date().toISOString(),
      },
    });
    return r.ok ? jsonResponse({ preferences: r.data }) : jsonResponse({ error: r.error }, r.status);
  }

  return jsonResponse({ error: "Unknown notification action." }, 400);
}
