import { getChatGPTUser } from "../../chatgpt-auth";
import { ACCESS, cookieValue } from "../../../lib/employee-auth";
import { SUPABASE_URL } from "../../../lib/supabase-config";
import { requireAuthedContext, restQuery, rpcCall, jsonResponse, readBoundedJson } from "../../../lib/supabase-rpc";
import { summarizeDailyAttendance, attendanceSummariesToCsv, attendanceSummariesToSpreadsheetXml, DEFAULT_SHIFT, type AttendanceSessionRow } from "../../../lib/attendance-rules";
import { isIsoDate, isTimeHHMM, isUuid, isCleanString, isEnumValue, isSameOrigin } from "../../../lib/validation";

export const dynamic = "force-dynamic";
const json = (data: unknown, status = 200) => jsonResponse(data, status);

async function rpc(req: Request, name: string, parameters: unknown) {
  if (process.env.EMS_WORKPLACE_V2 !== "true") return json({ error: "Attendance upgrade is not enabled." }, 404);
  if (!await getChatGPTUser()) return json({ error: "Sign in to your workspace." }, 401);
  const token = cookieValue(req.headers.get("cookie"), ACCESS);
  const key = process.env.EMS_SUPABASE_PUBLISHABLE_KEY;
  if (!token || !key) return json({ error: "Attendance service unavailable." }, 503);
  const r = await fetch(SUPABASE_URL + "/rest/v1/rpc/" + name, {
    method: "POST",
    headers: { apikey: key, Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify(parameters),
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
    redirect: "error",
  });
  if (r.ok) return json(await r.json());
  const failure = (await r.json().catch(() => ({}))) as { message?: string };
  const permitted = [
    "Already checked in",
    "Choose a work location",
    "Check in first",
    "Break already active",
    "No active break",
    "End the current break before checking out",
    "An active linked employee is required",
  ];
  return json(
    {
      error:
        typeof failure.message === "string" && permitted.includes(failure.message)
          ? failure.message
          : r.status === 403
          ? "Attendance permission required."
          : "Attendance service unavailable.",
    },
    r.status === 403 ? 403 : r.status === 400 ? 400 : 503
  );
}

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const view = url.searchParams.get("view") || "sessions";
    const days = Number(url.searchParams.get("days") || 31);
    if (!Number.isInteger(days) || days < 1 || days > 92) return json({ error: "Invalid range." }, 400);

    if (view === "sessions") {
      return await rpc(req, "ems_attendance_read", { p_days: days });
    }

    const auth = await requireAuthedContext(req);
    if (!auth.ok) return auth.response;

    if (view === "shifts") {
      const r = await restQuery(auth.ctx, "ems_shifts?order=is_default.desc,name.asc");
      return r.ok ? json({ shifts: r.data }) : json({ error: r.error }, r.status);
    }

    if (view === "corrections") {
      const r = await restQuery(auth.ctx, "ems_attendance_corrections?order=created_at.desc&limit=200");
      return r.ok ? json({ corrections: r.data }) : json({ error: r.error }, r.status);
    }

    if (view === "summary" || view === "export-csv" || view === "export-xls") {
      const readRes = await rpcCall<{ sessions: AttendanceSessionRow[] }>(auth.ctx, "ems_attendance_read", { p_days: days });
      if (!readRes.ok) return json({ error: readRes.error }, readRes.status);
      const shiftsRes = await restQuery<{ name: string; start_time: string; end_time: string; grace_minutes: number; break_minutes: number; weekly_off_days: number[]; is_default: boolean }[]>(auth.ctx, "ems_shifts?is_default=eq.true&limit=1");
      const s = shiftsRes.ok && shiftsRes.data[0] ? shiftsRes.data[0] : null;
      const shiftRule = s
        ? {
            name: s.name,
            startTime: String(s.start_time).slice(0, 5),
            endTime: String(s.end_time).slice(0, 5),
            graceMinutes: s.grace_minutes,
            breakMinutes: s.break_minutes,
            weeklyOffDays: s.weekly_off_days || [0],
          }
        : DEFAULT_SHIFT;
      const summaries = summarizeDailyAttendance(readRes.data.sessions || [], shiftRule);
      if (view === "export-csv") {
        return new Response(attendanceSummariesToCsv(summaries), {
          headers: {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": 'attachment; filename="techbyhit-attendance-summary.csv"',
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
          },
        });
      }
      if (view === "export-xls") {
        return new Response(attendanceSummariesToSpreadsheetXml(summaries), {
          headers: {
            "Content-Type": "application/vnd.ms-excel; charset=utf-8",
            "Content-Disposition": 'attachment; filename="techbyhit-attendance-summary.xls"',
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
          },
        });
      }
      return json({ summaries, shift: shiftRule });
    }

    return json({ error: "Unknown attendance view." }, 400);
  } catch {
    return json({ error: "Attendance service unavailable." }, 503);
  }
}

export async function POST(req: Request) {
  try {
    if (!isSameOrigin(req)) return json({ error: "Cross-origin writes prohibited." }, 403);
    const parsed = await readBoundedJson(req, 8192);
    if (!parsed.ok) return json({ error: parsed.error }, parsed.status);
    const b = parsed.data;
    const action = String(b.action || "");

    if (["checkin", "checkout", "start-break", "end-break"].includes(action)) {
      if (Object.keys(b).some((k) => !["action", "mode"].includes(k))) return json({ error: "Invalid attendance action." }, 400);
      if (action === "checkin" && !["Office", "Remote"].includes(String(b.mode))) return json({ error: "Choose a work location." }, 400);
      return await rpc(req, "ems_attendance_command", { p_action: action, p_mode: action === "checkin" ? b.mode : null });
    }

    const auth = await requireAuthedContext(req, { requireWriteOrigin: true });
    if (!auth.ok) return auth.response;

    if (action === "request-correction") {
      if (!auth.ctx.employeeId) return json({ error: "No linked employee record." }, 403);
      if (!isIsoDate(b.correctionDate) || !isEnumValue(b.requestType, ["missing_checkout", "time_correction", "mode_change", "missed_checkin"] as const) || !isCleanString(b.reason, 5, 1000)) {
        return json({ error: "Enter valid correction date, type, and reason (5+ characters)." }, 400);
      }
      const r = await restQuery(auth.ctx, "ems_attendance_corrections", {
        method: "POST",
        prefer: "return=representation",
        body: {
          employee_id: auth.ctx.employeeId,
          session_id: isUuid(b.sessionId) ? b.sessionId : null,
          correction_date: b.correctionDate,
          request_type: b.requestType,
          requested_started_at: typeof b.requestedStartedAt === "string" && Number.isFinite(Date.parse(b.requestedStartedAt)) ? b.requestedStartedAt : null,
          requested_ended_at: typeof b.requestedEndedAt === "string" && Number.isFinite(Date.parse(b.requestedEndedAt)) ? b.requestedEndedAt : null,
          requested_mode: isEnumValue(b.requestedMode, ["Office", "Remote", "Hybrid"] as const) ? b.requestedMode : null,
          reason: String(b.reason).trim(),
          status: "Pending",
        },
      });
      return r.ok ? json({ correction: r.data }, 201) : json({ error: r.error }, r.status);
    }

    if (action === "review-correction") {
      if (!["Admin", "HR"].includes(auth.ctx.role)) return json({ error: "HR or Administrator role required." }, 403);
      if (!isUuid(b.id) || !isEnumValue(b.decision, ["Approved", "Rejected"] as const)) return json({ error: "Invalid correction decision." }, 400);
      const r = await rpcCall(auth.ctx, "ems_review_attendance_correction", {
        p_id: b.id,
        p_decision: b.decision,
        p_note: typeof b.note === "string" ? b.note.trim().slice(0, 500) : null,
      });
      return r.ok ? json(r.data) : json({ error: r.error }, r.status);
    }

    if (action === "create-shift") {
      if (!["Admin", "HR"].includes(auth.ctx.role)) return json({ error: "HR or Administrator role required." }, 403);
      if (!isCleanString(b.name, 2, 80) || !isTimeHHMM(b.startTime) || !isTimeHHMM(b.endTime)) {
        return json({ error: "Provide valid shift name and HH:MM start/end times." }, 400);
      }
      const grace = Number(b.graceMinutes ?? 15);
      const brk = Number(b.breakMinutes ?? 60);
      if (!Number.isInteger(grace) || grace < 0 || grace > 120 || !Number.isInteger(brk) || brk < 0 || brk > 180) {
        return json({ error: "Invalid grace or break minutes." }, 400);
      }
      const r = await restQuery(auth.ctx, "ems_shifts", {
        method: "POST",
        prefer: "return=representation",
        body: {
          name: String(b.name).trim(),
          start_time: b.startTime,
          end_time: b.endTime,
          grace_minutes: grace,
          break_minutes: brk,
          weekly_off_days: Array.isArray(b.weeklyOffDays) ? b.weeklyOffDays.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6) : [0],
          is_default: b.isDefault === true,
        },
      });
      return r.ok ? json({ shift: r.data }, 201) : json({ error: r.error }, r.status);
    }

    return json({ error: "Invalid attendance action." }, 400);
  } catch {
    return json({ error: "Attendance request could not be completed." }, 400);
  }
}
