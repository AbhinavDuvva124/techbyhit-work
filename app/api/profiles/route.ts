import { requireAuthedContext, restQuery, jsonResponse, readBoundedJson } from "../../../lib/supabase-rpc";
import { isSafeId, isIsoDate, isEnumValue, validateStringArray } from "../../../lib/validation";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = await requireAuthedContext(req);
  if (!auth.ok) return auth.response;
  const empId = new URL(req.url).searchParams.get("employeeId") || auth.ctx.employeeId;
  const includeConfidential = new URL(req.url).searchParams.get("confidential") === "1";

  if (!empId) return jsonResponse({ profile: null, confidential: null });
  if (!isSafeId(empId)) return jsonResponse({ error: "Invalid employee ID." }, 400);

  const profileRes = await restQuery(auth.ctx, `ems_employee_profiles?employee_id=eq.${encodeURIComponent(empId)}&limit=1`);
  if (!profileRes.ok) return jsonResponse({ error: profileRes.error }, profileRes.status);

  let confidential: unknown = null;
  if (includeConfidential && (auth.ctx.role === "Admin" || empId === auth.ctx.employeeId)) {
    const confRes = await restQuery(auth.ctx, `ems_employee_confidential?employee_id=eq.${encodeURIComponent(empId)}&limit=1`);
    if (confRes.ok && Array.isArray(confRes.data)) confidential = confRes.data[0] || null;
  }

  return jsonResponse({
    profile: Array.isArray(profileRes.data) ? profileRes.data[0] || null : null,
    confidential,
  });
}

export async function POST(req: Request) {
  const auth = await requireAuthedContext(req, { requireWriteOrigin: true });
  if (!auth.ok) return auth.response;
  const parsed = await readBoundedJson(req, 32_000);
  if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status);
  const b = parsed.data;
  const action = String(b.action || "");

  if (action === "update-profile") {
    const empId = isSafeId(b.employeeId) ? b.employeeId : auth.ctx.employeeId;
    if (!empId) return jsonResponse({ error: "Employee ID required." }, 400);
    if (!["Admin", "HR"].includes(auth.ctx.role) && empId !== auth.ctx.employeeId) {
      return jsonResponse({ error: "You may only update your own permitted profile details." }, 403);
    }
    const payload: Record<string, unknown> = {
      employee_id: empId,
      phone: typeof b.phone === "string" ? b.phone.trim().slice(0, 32) : "",
      personal_email: typeof b.personalEmail === "string" ? b.personalEmail.trim().slice(0, 254) : "",
      date_of_birth: isIsoDate(b.dateOfBirth) ? b.dateOfBirth : null,
      location: typeof b.location === "string" ? b.location.trim().slice(0, 120) : "",
      employment_type: isEnumValue(b.employmentType, ["Full-time", "Part-time", "Contract", "Intern", "Consultant"] as const) ? b.employmentType : "Full-time",
      bio: typeof b.bio === "string" ? b.bio.trim().slice(0, 2000) : "",
      skills: validateStringArray(b.skills, 40, 60) ? b.skills : [],
      emergency_contact_name: typeof b.emergencyContactName === "string" ? b.emergencyContactName.trim().slice(0, 120) : "",
      emergency_contact_phone: typeof b.emergencyContactPhone === "string" ? b.emergencyContactPhone.trim().slice(0, 32) : "",
      emergency_contact_relation: typeof b.emergencyContactRelation === "string" ? b.emergencyContactRelation.trim().slice(0, 60) : "",
      updated_at: new Date().toISOString(),
    };
    const r = await restQuery(auth.ctx, "ems_employee_profiles", {
      method: "POST",
      prefer: "resolution=merge-duplicates,return=representation",
      body: payload,
    });
    return r.ok ? jsonResponse({ profile: r.data }) : jsonResponse({ error: r.error }, r.status);
  }

  if (action === "update-confidential") {
    if (auth.ctx.role !== "Admin") {
      return jsonResponse({ error: "Administrator permission required to modify confidential banking/ID records." }, 403);
    }
    if (!isSafeId(b.employeeId)) return jsonResponse({ error: "Valid employee ID required." }, 400);
    const last4 = typeof b.bankAccountLast4 === "string" ? b.bankAccountLast4.trim() : "";
    if (last4 && !/^[0-9]{4}$/.test(last4)) return jsonResponse({ error: "Store only last 4 digits of bank account." }, 400);
    const r = await restQuery(auth.ctx, "ems_employee_confidential", {
      method: "POST",
      prefer: "resolution=merge-duplicates,return=representation",
      body: {
        employee_id: b.employeeId,
        bank_name: typeof b.bankName === "string" ? b.bankName.trim().slice(0, 120) : "",
        bank_account_last4: last4,
        bank_ifsc: typeof b.bankIfsc === "string" ? b.bankIfsc.trim().toUpperCase().slice(0, 20) : "",
        pan_masked: typeof b.panMasked === "string" ? b.panMasked.trim().toUpperCase().slice(0, 20) : "",
        uan_number: typeof b.uanNumber === "string" ? b.uanNumber.trim().slice(0, 24) : "",
        address: typeof b.address === "string" ? b.address.trim().slice(0, 500) : "",
        updated_by: auth.ctx.email,
        updated_at: new Date().toISOString(),
      },
    });
    return r.ok ? jsonResponse({ confidential: r.data }) : jsonResponse({ error: r.error }, r.status);
  }

  return jsonResponse({ error: "Unknown profile action." }, 400);
}
