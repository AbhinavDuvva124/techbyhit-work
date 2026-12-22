import { requireAuthedContext, restQuery, jsonResponse, readBoundedJson } from "../../../lib/supabase-rpc";
import { isUuid, isCleanString, isEmail, isIsoDate, isIsoTimestamp, isEnumValue, isSafeId, isSafeHttpUrl, normalizeEmail } from "../../../lib/validation";

export const dynamic = "force-dynamic";

const STAGES = ["Applied", "Screening", "Interview", "Evaluation", "Shortlisted", "Offer Pending", "Offer Approved", "Hired", "Rejected", "Withdrawn"] as const;

export async function GET(req: Request) {
  const auth = await requireAuthedContext(req, { allowedRoles: ["Admin", "HR", "Manager", "Employee"] });
  if (!auth.ok) return auth.response;
  const [openings, candidates, interviews, internships] = await Promise.all([
    restQuery(auth.ctx, "ems_job_openings?order=created_at.desc&limit=100"),
    ["Admin", "HR"].includes(auth.ctx.role) ? restQuery(auth.ctx, "ems_candidates?order=created_at.desc&limit=300") : Promise.resolve({ ok: true as const, data: [] }),
    ["Admin", "HR", "Manager"].includes(auth.ctx.role) ? restQuery(auth.ctx, "ems_interviews?order=scheduled_at.desc&limit=200") : Promise.resolve({ ok: true as const, data: [] }),
    restQuery(auth.ctx, "ems_internships?order=start_date.desc&limit=200"),
  ]);
  return jsonResponse({
    openings: openings.ok ? openings.data : [],
    candidates: candidates.ok ? candidates.data : [],
    interviews: interviews.ok ? interviews.data : [],
    internships: internships.ok ? internships.data : [],
  });
}

export async function POST(req: Request) {
  const auth = await requireAuthedContext(req, { requireWriteOrigin: true, allowedRoles: ["Admin", "HR"] });
  if (!auth.ok) return auth.response;
  const parsed = await readBoundedJson(req, 32_000);
  if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status);
  const b = parsed.data;
  const action = String(b.action || "");

  if (action === "create-opening") {
    if (!isCleanString(b.title, 2, 160) || !isCleanString(b.department, 2, 100)) return jsonResponse({ error: "Title and department required." }, 400);
    const count = Number(b.openingsCount ?? 1);
    const r = await restQuery(auth.ctx, "ems_job_openings", {
      method: "POST",
      prefer: "return=representation",
      body: {
        title: String(b.title).trim(),
        department: String(b.department).trim(),
        employment_type: isEnumValue(b.employmentType, ["Full-time", "Part-time", "Contract", "Intern"] as const) ? b.employmentType : "Full-time",
        location: typeof b.location === "string" ? b.location.trim().slice(0, 120) : "Remote / Hybrid",
        description: typeof b.description === "string" ? b.description.trim().slice(0, 4000) : "",
        openings_count: Number.isInteger(count) && count >= 1 && count <= 50 ? count : 1,
        status: isEnumValue(b.status, ["Draft", "Open", "On Hold", "Closed"] as const) ? b.status : "Open",
        created_by: auth.ctx.email,
      },
    });
    return r.ok ? jsonResponse({ opening: r.data }, 201) : jsonResponse({ error: r.error }, r.status);
  }

  if (action === "add-candidate") {
    if (!isCleanString(b.fullName, 2, 160) || !isEmail(b.email)) return jsonResponse({ error: "Candidate name and valid email required." }, 400);
    const r = await restQuery(auth.ctx, "ems_candidates", {
      method: "POST",
      prefer: "return=representation",
      body: {
        job_id: isUuid(b.jobId) ? b.jobId : null,
        full_name: String(b.fullName).trim(),
        email: normalizeEmail(b.email),
        phone: typeof b.phone === "string" ? b.phone.trim().slice(0, 32) : "",
        source: typeof b.source === "string" ? b.source.trim().slice(0, 80) : "Direct",
        stage: "Applied",
        notes: typeof b.notes === "string" ? b.notes.trim().slice(0, 4000) : "",
      },
    });
    return r.ok ? jsonResponse({ candidate: r.data }, 201) : jsonResponse({ error: r.error }, r.status);
  }

  if (action === "update-stage") {
    if (!isUuid(b.id) || !isEnumValue(b.stage, STAGES)) return jsonResponse({ error: "Invalid candidate stage." }, 400);
    if (b.stage === "Offer Approved" && auth.ctx.role !== "Admin") {
      return jsonResponse({ error: "Administrator approval is required to approve candidate offers." }, 403);
    }
    const patch: Record<string, unknown> = { stage: b.stage, updated_at: new Date().toISOString() };
    if (b.stage === "Offer Approved") {
      patch.offer_approved_by = auth.ctx.email;
      patch.offer_approved_at = new Date().toISOString();
    }
    if (typeof b.evaluationScore === "number" && b.evaluationScore >= 0 && b.evaluationScore <= 10) patch.evaluation_score = b.evaluationScore;
    if (typeof b.notes === "string") patch.notes = b.notes.trim().slice(0, 4000);
    const r = await restQuery(auth.ctx, `ems_candidates?id=eq.${b.id}`, { method: "PATCH", prefer: "return=representation", body: patch });
    return r.ok ? jsonResponse({ candidate: r.data }) : jsonResponse({ error: r.error }, r.status);
  }

  if (action === "schedule-interview") {
    if (!isUuid(b.candidateId) || !isCleanString(b.roundName, 2, 100) || !isIsoTimestamp(b.scheduledAt)) {
      return jsonResponse({ error: "Candidate, round name, and interview time required." }, 400);
    }
    if (b.meetingLink && !isSafeHttpUrl(b.meetingLink)) return jsonResponse({ error: "Invalid meeting URL." }, 400);
    const r = await restQuery(auth.ctx, "ems_interviews", {
      method: "POST",
      prefer: "return=representation",
      body: {
        candidate_id: b.candidateId,
        round_name: String(b.roundName).trim(),
        interviewer_id: isSafeId(b.interviewerId) ? b.interviewerId : null,
        scheduled_at: b.scheduledAt,
        meeting_link: typeof b.meetingLink === "string" && b.meetingLink.trim() ? b.meetingLink.trim() : null,
      },
    });
    return r.ok ? jsonResponse({ interview: r.data }, 201) : jsonResponse({ error: r.error }, r.status);
  }

  if (action === "create-internship") {
    if (!isCleanString(b.internName, 2, 160) || !isEmail(b.internEmail) || !isCleanString(b.program, 2, 120) || !isIsoDate(b.startDate) || !isIsoDate(b.endDate)) {
      return jsonResponse({ error: "Intern name, email, program, and start/end dates required." }, 400);
    }
    if (b.endDate < b.startDate) return jsonResponse({ error: "End date must be on or after start date." }, 400);
    const r = await restQuery(auth.ctx, "ems_internships", {
      method: "POST",
      prefer: "return=representation",
      body: {
        employee_id: isSafeId(b.employeeId) ? b.employeeId : null,
        intern_name: String(b.internName).trim(),
        intern_email: normalizeEmail(b.internEmail),
        program: String(b.program).trim(),
        mentor_id: isSafeId(b.mentorId) ? b.mentorId : null,
        start_date: b.startDate,
        end_date: b.endDate,
        stipend_note: typeof b.stipendNote === "string" ? b.stipendNote.trim().slice(0, 120) : "",
        status: "Active",
      },
    });
    return r.ok ? jsonResponse({ internship: r.data }, 201) : jsonResponse({ error: r.error }, r.status);
  }

  return jsonResponse({ error: "Unknown recruitment action." }, 400);
}
