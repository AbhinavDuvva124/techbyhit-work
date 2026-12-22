import { requireAuthedContext, restQuery, jsonResponse, readBoundedJson } from "../../../lib/supabase-rpc";
import { checkSeparationOfDuties } from "../../../lib/rbac";
import { isUuid, isCleanString, isIsoDate, isEnumValue, isEmail, normalizeEmail } from "../../../lib/validation";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = await requireAuthedContext(req, { allowedRoles: ["Admin"] });
  if (!auth.ok) return auth.response;
  const [budgets, vendors, invoices, ledger] = await Promise.all([
    restQuery(auth.ctx, "ems_budgets?order=fiscal_year.desc,department_code.asc"),
    restQuery(auth.ctx, "ems_vendors?order=name.asc&limit=200"),
    restQuery(auth.ctx, "ems_invoices?order=created_at.desc&limit=200"),
    restQuery(auth.ctx, "ems_financial_ledger?order=created_at.desc&limit=200"),
  ]);
  return jsonResponse({
    paymentExecutionSupported: false,
    budgets: budgets.ok ? budgets.data : [],
    vendors: vendors.ok ? vendors.data : [],
    invoices: invoices.ok ? invoices.data : [],
    ledger: ledger.ok ? ledger.data : [],
  });
}

export async function POST(req: Request) {
  const auth = await requireAuthedContext(req, { requireWriteOrigin: true, allowedRoles: ["Admin"] });
  if (!auth.ok) return auth.response;
  const parsed = await readBoundedJson(req, 32_000);
  if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status);
  const b = parsed.data;
  const action = String(b.action || "");

  if (action === "create-budget") {
    const amount = Number(b.allocatedInr);
    if (!isCleanString(b.departmentCode, 2, 60) || !/^FY\d{2}-\d{2}$/.test(String(b.fiscalYear || "")) || !Number.isFinite(amount) || amount < 0) {
      return jsonResponse({ error: "Valid department, fiscal year (e.g. FY26-27), and amount required." }, 400);
    }
    const r = await restQuery(auth.ctx, "ems_budgets", {
      method: "POST",
      prefer: "return=representation",
      body: { department_code: String(b.departmentCode).trim(), fiscal_year: b.fiscalYear, allocated_inr: amount, created_by: auth.ctx.email, status: "Pending Approval" },
    });
    return r.ok ? jsonResponse({ budget: r.data }, 201) : jsonResponse({ error: r.error }, r.status);
  }

  if (action === "create-invoice") {
    const amount = Number(b.amountInr);
    if (!isEnumValue(b.invoiceType, ["payable", "receivable"] as const) || !isCleanString(b.partyName, 2, 160) || !isIsoDate(b.dueDate) || !Number.isFinite(amount) || amount <= 0) {
      return jsonResponse({ error: "Valid invoice type, party, due date, and positive amount required." }, 400);
    }
    const invoiceNo = "INV-" + new Date().getUTCFullYear() + "-" + crypto.randomUUID().slice(0, 6).toUpperCase();
    const r = await restQuery(auth.ctx, "ems_invoices", {
      method: "POST",
      prefer: "return=representation",
      body: { invoice_no: invoiceNo, invoice_type: b.invoiceType, party_name: String(b.partyName).trim(), amount_inr: amount, due_date: b.dueDate, status: "Draft", creator_email: auth.ctx.email, notes: typeof b.notes === "string" ? b.notes.trim().slice(0, 1000) : "" },
    });
    return r.ok ? jsonResponse({ invoice: r.data }, 201) : jsonResponse({ error: r.error }, r.status);
  }

  if (action === "transition-invoice") {
    if (!isUuid(b.id) || !isEnumValue(b.status, ["Under Review", "Approved", "Paid", "Void"] as const)) {
      return jsonResponse({ error: "Invalid invoice transition." }, 400);
    }
    const existingRes = await restQuery<{ creator_email: string; reviewer_email: string | null; approver_email: string | null }[]>(auth.ctx, `ems_invoices?id=eq.${b.id}&limit=1`);
    const inv = existingRes.ok && Array.isArray(existingRes.data) ? existingRes.data[0] : null;
    if (!inv) return jsonResponse({ error: "Invoice not found." }, 404);

    // Enforce Separation of Duties (Creator != Reviewer != Approver != Executor)
    const sod = checkSeparationOfDuties({
      creatorEmail: inv.creator_email,
      reviewerEmail: b.status === "Under Review" ? auth.ctx.email : inv.reviewer_email,
      approverEmail: b.status === "Approved" ? auth.ctx.email : inv.approver_email,
      executorEmail: b.status === "Paid" ? auth.ctx.email : undefined,
    });
    if (!sod.ok) return jsonResponse({ error: sod.conflict }, 403);

    const patch: Record<string, unknown> = { status: b.status };
    if (b.status === "Under Review") patch.reviewer_email = auth.ctx.email;
    if (b.status === "Approved") patch.approver_email = auth.ctx.email;
    if (b.status === "Paid") patch.executor_email = auth.ctx.email;
    const r = await restQuery(auth.ctx, `ems_invoices?id=eq.${b.id}`, { method: "PATCH", prefer: "return=representation", body: patch });
    return r.ok ? jsonResponse({ invoice: r.data }) : jsonResponse({ error: r.error }, r.status);
  }

  if (action === "create-vendor") {
    if (!isCleanString(b.name, 2, 160)) return jsonResponse({ error: "Vendor name required." }, 400);
    const r = await restQuery(auth.ctx, "ems_vendors", {
      method: "POST",
      prefer: "return=representation",
      body: {
        name: String(b.name).trim(),
        contact_email: isEmail(b.contactEmail) ? normalizeEmail(String(b.contactEmail)) : "",
        category: typeof b.category === "string" ? b.category.trim().slice(0, 60) : "General",
        tax_ref_masked: typeof b.taxRefMasked === "string" ? b.taxRefMasked.trim().slice(0, 40) : "",
        created_by: auth.ctx.email,
      },
    });
    return r.ok ? jsonResponse({ vendor: r.data }, 201) : jsonResponse({ error: r.error }, r.status);
  }

  return jsonResponse({ error: "Unknown finance action." }, 400);
}
