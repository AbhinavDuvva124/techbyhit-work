import { requireAuthedContext, restQuery, jsonResponse, readBoundedJson } from "../../../lib/supabase-rpc";
import { buildIcsCalendar, type CalendarEvent } from "../../../lib/ics";
import { isUuid, isIsoTimestamp, isIsoDate, isCleanString, isSafeHttpUrl, isEnumValue, isSafeId, validateStringArray } from "../../../lib/validation";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = await requireAuthedContext(req);
  if (!auth.ok) return auth.response;
  const url = new URL(req.url);
  const view = url.searchParams.get("view") || "list";

  const [meetings, participants, actionItems] = await Promise.all([
    restQuery<{ id: string; title: string; agenda: string; starts_at: string; ends_at: string; location: string; meeting_link?: string; status: string }[]>(auth.ctx, "ems_meetings?order=starts_at.asc&limit=300"),
    restQuery(auth.ctx, "ems_meeting_participants?limit=1000"),
    restQuery(auth.ctx, "ems_meeting_action_items?order=created_at.desc&limit=300"),
  ]);
  if (!meetings.ok) return jsonResponse({ error: meetings.error }, meetings.status);

  if (view === "ics") {
    const events: CalendarEvent[] = (meetings.data || [])
      .filter((m) => m.status !== "Cancelled")
      .map((m) => ({
        uid: m.id,
        title: m.title,
        description: m.agenda || "",
        location: m.meeting_link || m.location || "",
        startsAt: m.starts_at,
        endsAt: m.ends_at,
      }));
    return new Response(buildIcsCalendar(events), {
      headers: {
        "Content-Type": "text/calendar; charset=utf-8",
        "Content-Disposition": 'attachment; filename="techbyhit-meetings.ics"',
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  return jsonResponse({
    meetings: meetings.data,
    participants: participants.ok ? participants.data : [],
    actionItems: actionItems.ok ? actionItems.data : [],
  });
}

export async function POST(req: Request) {
  const auth = await requireAuthedContext(req, { requireWriteOrigin: true });
  if (!auth.ok) return auth.response;
  const parsed = await readBoundedJson(req, 32_000);
  if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status);
  const b = parsed.data;
  const action = String(b.action || "");

  if (action === "create") {
    if (!isCleanString(b.title, 2, 180) || !isIsoTimestamp(b.startsAt) || !isIsoTimestamp(b.endsAt)) {
      return jsonResponse({ error: "Meeting title, start time, and end time are required." }, 400);
    }
    if (Date.parse(b.endsAt) <= Date.parse(b.startsAt)) {
      return jsonResponse({ error: "End time must be after start time." }, 400);
    }
    if (b.meetingLink && !isSafeHttpUrl(b.meetingLink)) {
      return jsonResponse({ error: "Meeting link must be a valid HTTP/HTTPS URL." }, 400);
    }
    const r = await restQuery<{ id: string }[]>(auth.ctx, "ems_meetings", {
      method: "POST",
      prefer: "return=representation",
      body: {
        title: String(b.title).trim(),
        agenda: typeof b.agenda === "string" ? b.agenda.trim().slice(0, 4000) : "",
        organizer_id: auth.ctx.employeeId || null,
        organizer_email: auth.ctx.email,
        starts_at: b.startsAt,
        ends_at: b.endsAt,
        meeting_link: typeof b.meetingLink === "string" && b.meetingLink.trim() ? b.meetingLink.trim() : null,
        location: typeof b.location === "string" ? b.location.trim().slice(0, 200) : "",
        recurrence_rule: isEnumValue(b.recurrenceRule, ["daily", "weekly", "biweekly", "monthly"] as const) ? b.recurrenceRule : null,
        visibility: isEnumValue(b.visibility, ["Participants", "Team", "Company"] as const) ? b.visibility : "Participants",
      },
    });
    if (!r.ok) return jsonResponse({ error: r.error }, r.status);
    const createdId = Array.isArray(r.data) ? r.data[0]?.id : undefined;
    if (createdId && validateStringArray(b.participants, 50, 128)) {
      for (const empId of new Set(b.participants)) {
        if (isSafeId(empId)) {
          await restQuery(auth.ctx, "ems_meeting_participants", {
            method: "POST",
            body: { meeting_id: createdId, employee_id: empId, rsvp: empId === auth.ctx.employeeId ? "Accepted" : "Invited" },
          });
        }
      }
    }
    return jsonResponse({ meeting: r.data }, 201);
  }

  if (action === "rsvp") {
    if (!isUuid(b.meetingId) || !auth.ctx.employeeId || !isEnumValue(b.rsvp, ["Accepted", "Declined", "Tentative"] as const)) {
      return jsonResponse({ error: "Invalid RSVP request." }, 400);
    }
    const r = await restQuery(auth.ctx, `ems_meeting_participants?meeting_id=eq.${b.meetingId}&employee_id=eq.${encodeURIComponent(auth.ctx.employeeId)}`, {
      method: "PATCH",
      body: { rsvp: b.rsvp },
    });
    return r.ok ? jsonResponse({ ok: true }) : jsonResponse({ error: r.error }, r.status);
  }

  if (action === "update-mom") {
    if (!isUuid(b.meetingId)) return jsonResponse({ error: "Invalid meeting ID." }, 400);
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (typeof b.notes === "string") patch.notes = b.notes.trim().slice(0, 8000);
    if (typeof b.minutesOfMeeting === "string") patch.minutes_of_meeting = b.minutesOfMeeting.trim().slice(0, 8000);
    if (isEnumValue(b.status, ["Scheduled", "Completed", "Cancelled"] as const)) patch.status = b.status;
    const r = await restQuery(auth.ctx, `ems_meetings?id=eq.${b.meetingId}`, { method: "PATCH", body: patch });
    return r.ok ? jsonResponse({ ok: true }) : jsonResponse({ error: r.error }, r.status);
  }

  if (action === "add-action-item") {
    if (!isUuid(b.meetingId) || !isCleanString(b.title, 2, 240)) return jsonResponse({ error: "Meeting ID and action title required." }, 400);
    const r = await restQuery(auth.ctx, "ems_meeting_action_items", {
      method: "POST",
      prefer: "return=representation",
      body: {
        meeting_id: b.meetingId,
        title: String(b.title).trim(),
        owner_id: isSafeId(b.ownerId) ? b.ownerId : null,
        due_date: isIsoDate(b.dueDate) ? b.dueDate : null,
      },
    });
    return r.ok ? jsonResponse({ actionItem: r.data }, 201) : jsonResponse({ error: r.error }, r.status);
  }

  return jsonResponse({ error: "Unknown meeting action." }, 400);
}
