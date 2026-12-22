/**
 * TechbyHIT One EMS — Granular Role-Based & Scope-Based Access Control Engine.
 * Supports 14 organizational roles, 22 permissions, 8 access scopes, explicit deny precedence,
 * temporary grant expiry, separation of duties (Finance/HR), protected record deletion rules,
 * multi-level approval workflows, communication permissions, and email alias controls.
 */

export const ALL_PERMISSIONS = [
  "view",
  "create",
  "edit",
  "delete",
  "soft_delete",
  "restore",
  "permanent_delete",
  "assign",
  "reassign",
  "approve",
  "reject",
  "review",
  "publish",
  "archive",
  "download",
  "export",
  "import",
  "share",
  "invite",
  "suspend",
  "manage",
  "delegate",
] as const;

export type PermissionCode = (typeof ALL_PERMISSIONS)[number];

export const ALL_SCOPES = [
  "none",
  "own",
  "assigned",
  "team",
  "department",
  "assigned_departments",
  "reporting_hierarchy",
  "company",
] as const;

export type AccessScope = (typeof ALL_SCOPES)[number];

export const SCOPE_RANK: Record<AccessScope, number> = {
  none: 0,
  own: 1,
  assigned: 2,
  team: 3,
  department: 4,
  assigned_departments: 5,
  reporting_hierarchy: 6,
  company: 7,
};

export const ALL_ROLES = [
  "system_admin",
  "ceo",
  "coo",
  "cto",
  "general_manager",
  "finance_manager",
  "hr_manager",
  "product_manager",
  "marketing_manager",
  "department_head",
  "team_leader",
  "employee",
  "trainee",
  "intern",
] as const;

export type OrgRoleCode = (typeof ALL_ROLES)[number];

export const LEADERSHIP_DIRECTORY = [
  { rank: "01", employeeId: "TBH26CEO247", roleCode: "ceo", title: "Founder, Chairman & CEO", name: "Sidhu", primaryEmail: "sidhukoda@techbyhit.com", alias: "ceo@techbyhit.com", reportsTo: "None", oversight: "Corporate governance", aliasVerified: true, aliasStatus: "Existing alias" },
  { rank: "02", employeeId: "TBH26COO248", roleCode: "coo", title: "Chief Operating Officer", name: "Mandeep", primaryEmail: "manideep@techbyhit.com", alias: "coo@techbyhit.com", reportsTo: "CEO", oversight: "CEO", aliasVerified: true, aliasStatus: "Existing alias" },
  { rank: "03", employeeId: "TBH26GM249", roleCode: "general_manager", title: "General Manager", name: "Sesha Reddy", primaryEmail: "seshareddy@techbyhit.com", alias: "gm@techbyhit.com", reportsTo: "COO", oversight: "COO and CTO", aliasVerified: true, aliasStatus: "Existing alias" },
  { rank: "04", employeeId: "TBH26CTO250", roleCode: "cto", title: "Chief Technology Officer", name: "Abhinav", primaryEmail: "abhinav@techbyhit.com", alias: "cto@techbyhit.com", reportsTo: "CEO", oversight: "CEO", aliasVerified: true, aliasStatus: "Existing alias" },
  { rank: "05", employeeId: "TBH26FIN251", roleCode: "finance_manager", title: "Finance Manager", name: "Raju", primaryEmail: "raju@techbyhit.com", alias: "finance@techbyhit.com", reportsTo: "GM", oversight: "COO and CEO", aliasVerified: false, aliasStatus: "Pending verification" },
  { rank: "06", employeeId: "TBH26HR252", roleCode: "hr_manager", title: "HR Manager", name: "Althaf", primaryEmail: "althaf@techbyhit.com", alias: "hr@techbyhit.com", reportsTo: "GM", oversight: "COO", aliasVerified: true, aliasStatus: "Existing alias" },
  { rank: "07", employeeId: "TBH26PM253", roleCode: "product_manager", title: "Product Manager", name: "Irfan", primaryEmail: "irfan@techbyhit.com", alias: "product@techbyhit.com", reportsTo: "GM", oversight: "CTO", aliasVerified: true, aliasStatus: "Existing alias" },
  { rank: "08", employeeId: "TBH26MKT254", roleCode: "marketing_manager", title: "Marketing Manager", name: "Ramu", primaryEmail: "gaddamramu@techbyhit.com", alias: "marketing@techbyhit.com", reportsTo: "GM", oversight: "COO", aliasVerified: true, aliasStatus: "Existing alias" },
] as const;

export const DEPARTMENT_EMAIL_DIRECTORY = [
  { department: "CEO Office", email: "ceo@techbyhit.com", status: "verified", label: "Existing alias" },
  { department: "COO Office", email: "coo@techbyhit.com", status: "verified", label: "Existing alias" },
  { department: "CTO Office", email: "cto@techbyhit.com", status: "verified", label: "Existing alias" },
  { department: "General Management", email: "gm@techbyhit.com", status: "verified", label: "Existing alias" },
  { department: "Human Resources", email: "hr@techbyhit.com", status: "verified", label: "Existing alias" },
  { department: "Finance", email: "finance@techbyhit.com", status: "pending", label: "Pending verification" },
  { department: "Product Management", email: "product@techbyhit.com", status: "verified", label: "Existing alias" },
  { department: "Marketing", email: "marketing@techbyhit.com", status: "verified", label: "Existing alias" },
  { department: "Engineering", email: "engineering@techbyhit.com", status: "proposed", label: "Proposed" },
  { department: "Business Development", email: "business@techbyhit.com", status: "proposed", label: "Proposed" },
  { department: "Sales", email: "sales@techbyhit.com", status: "proposed", label: "Proposed" },
  { department: "Customer Support", email: "support@techbyhit.com", status: "proposed", label: "Proposed" },
  { department: "Recruitment", email: "recruitment@techbyhit.com", status: "proposed", label: "Proposed" },
  { department: "Careers", email: "careers@techbyhit.com", status: "proposed", label: "Proposed" },
  { department: "Internships", email: "internships@techbyhit.com", status: "proposed", label: "Proposed" },
  { department: "Accounts", email: "accounts@techbyhit.com", status: "proposed", label: "Proposed" },
  { department: "Billing", email: "billing@techbyhit.com", status: "proposed", label: "Proposed" },
  { department: "Administration", email: "administration@techbyhit.com", status: "proposed", label: "Proposed" },
  { department: "Legal", email: "legal@techbyhit.com", status: "proposed", label: "Proposed" },
  { department: "Security", email: "security@techbyhit.com", status: "proposed", label: "Proposed" },
  { department: "Partnerships", email: "partnerships@techbyhit.com", status: "proposed", label: "Proposed" },
  { department: "Projects", email: "projects@techbyhit.com", status: "proposed", label: "Proposed" },
  { department: "General Enquiries", email: "info@techbyhit.com", status: "proposed", label: "Proposed" },
] as const;

export type MatrixLevel = "FULL" | "VIEW" | "LIMITED" | "OWN" | "NONE";
export const MASTER_ROLE_MATRIX: Record<string, Record<"CEO" | "COO" | "CTO" | "GM" | "Finance" | "HR" | "Product" | "Marketing", MatrixLevel>> = {
  "Company Dashboard": { CEO: "FULL", COO: "FULL", CTO: "FULL", GM: "FULL", Finance: "OWN", HR: "OWN", Product: "OWN", Marketing: "OWN" },
  "Employee Directory": { CEO: "FULL", COO: "FULL", CTO: "FULL", GM: "FULL", Finance: "VIEW", HR: "FULL", Product: "VIEW", Marketing: "VIEW" },
  "Employee Management": { CEO: "LIMITED", COO: "LIMITED", CTO: "LIMITED", GM: "LIMITED", Finance: "NONE", HR: "FULL", Product: "NONE", Marketing: "NONE" },
  "Departments": { CEO: "FULL", COO: "FULL", CTO: "LIMITED", GM: "FULL", Finance: "OWN", HR: "OWN", Product: "OWN", Marketing: "OWN" },
  "Tasks": { CEO: "FULL", COO: "FULL", CTO: "FULL", GM: "FULL", Finance: "OWN", HR: "OWN", Product: "OWN", Marketing: "OWN" },
  "Projects": { CEO: "FULL", COO: "FULL", CTO: "FULL", GM: "FULL", Finance: "LIMITED", HR: "LIMITED", Product: "FULL", Marketing: "OWN" },
  "Attendance": { CEO: "VIEW", COO: "VIEW", CTO: "LIMITED", GM: "VIEW", Finance: "LIMITED", HR: "FULL", Product: "OWN", Marketing: "OWN" },
  "Leave Management": { CEO: "LIMITED", COO: "FULL", CTO: "LIMITED", GM: "FULL", Finance: "OWN", HR: "FULL", Product: "OWN", Marketing: "OWN" },
  "Recruitment": { CEO: "LIMITED", COO: "FULL", CTO: "LIMITED", GM: "FULL", Finance: "LIMITED", HR: "FULL", Product: "LIMITED", Marketing: "LIMITED" },
  "Internships": { CEO: "VIEW", COO: "FULL", CTO: "LIMITED", GM: "FULL", Finance: "LIMITED", HR: "FULL", Product: "LIMITED", Marketing: "LIMITED" },
  "Finance": { CEO: "LIMITED", COO: "LIMITED", CTO: "LIMITED", GM: "LIMITED", Finance: "FULL", HR: "NONE", Product: "NONE", Marketing: "NONE" },
  "Payroll": { CEO: "LIMITED", COO: "LIMITED", CTO: "NONE", GM: "LIMITED", Finance: "FULL", HR: "LIMITED", Product: "NONE", Marketing: "NONE" },
  "Product Management": { CEO: "VIEW", COO: "VIEW", CTO: "FULL", GM: "FULL", Finance: "NONE", HR: "NONE", Product: "FULL", Marketing: "LIMITED" },
  "Marketing": { CEO: "VIEW", COO: "FULL", CTO: "VIEW", GM: "FULL", Finance: "LIMITED", HR: "NONE", Product: "LIMITED", Marketing: "FULL" },
  "Sales & CRM": { CEO: "FULL", COO: "FULL", CTO: "LIMITED", GM: "FULL", Finance: "LIMITED", HR: "NONE", Product: "LIMITED", Marketing: "FULL" },
  "Customer Support": { CEO: "VIEW", COO: "FULL", CTO: "LIMITED", GM: "FULL", Finance: "NONE", HR: "NONE", Product: "LIMITED", Marketing: "LIMITED" },
  "Documents": { CEO: "LIMITED", COO: "LIMITED", CTO: "LIMITED", GM: "LIMITED", Finance: "OWN", HR: "OWN", Product: "OWN", Marketing: "OWN" },
  "Communication": { CEO: "LIMITED", COO: "LIMITED", CTO: "LIMITED", GM: "LIMITED", Finance: "OWN", HR: "OWN", Product: "OWN", Marketing: "OWN" },
  "Meetings": { CEO: "FULL", COO: "FULL", CTO: "FULL", GM: "FULL", Finance: "OWN", HR: "OWN", Product: "OWN", Marketing: "OWN" },
  "Announcements": { CEO: "FULL", COO: "FULL", CTO: "LIMITED", GM: "FULL", Finance: "LIMITED", HR: "LIMITED", Product: "LIMITED", Marketing: "LIMITED" },
  "Reports": { CEO: "FULL", COO: "FULL", CTO: "FULL", GM: "FULL", Finance: "OWN", HR: "OWN", Product: "OWN", Marketing: "OWN" },
  "Approvals": { CEO: "FULL", COO: "FULL", CTO: "FULL", GM: "FULL", Finance: "LIMITED", HR: "LIMITED", Product: "LIMITED", Marketing: "LIMITED" },
  "Access Requests": { CEO: "LIMITED", COO: "LIMITED", CTO: "LIMITED", GM: "LIMITED", Finance: "OWN", HR: "OWN", Product: "OWN", Marketing: "OWN" },
  "Permission Management": { CEO: "NONE", COO: "NONE", CTO: "NONE", GM: "NONE", Finance: "NONE", HR: "NONE", Product: "NONE", Marketing: "NONE" },
  "System Settings": { CEO: "NONE", COO: "NONE", CTO: "NONE", GM: "NONE", Finance: "NONE", HR: "NONE", Product: "NONE", Marketing: "NONE" },
  "Database Administration": { CEO: "NONE", COO: "NONE", CTO: "NONE", GM: "NONE", Finance: "NONE", HR: "NONE", Product: "NONE", Marketing: "NONE" },
  "Backup Administration": { CEO: "NONE", COO: "NONE", CTO: "NONE", GM: "NONE", Finance: "NONE", HR: "NONE", Product: "NONE", Marketing: "NONE" },
  "Permanent Deletion": { CEO: "NONE", COO: "NONE", CTO: "NONE", GM: "NONE", Finance: "NONE", HR: "NONE", Product: "NONE", Marketing: "NONE" },
};

export const CONFIDENTIAL_MODULES = new Set([
  "private_messages",
  "auth_secrets",
  "hr_confidential",
  "finance_restricted",
  "payroll",
  "banking",
]);

export const PROTECTED_RECORD_TYPES = [
  "employee_profile",
  "executive_profile",
  "attendance_record",
  "approved_leave",
  "payroll_record",
  "financial_transaction",
  "invoice",
  "official_document",
  "issued_certificate",
  "signed_agreement",
  "completed_approval",
  "security_log",
  "backup_record",
] as const;

export type ProtectedRecordType = (typeof PROTECTED_RECORD_TYPES)[number];

export const COMMUNICATION_PERMISSIONS = [
  "view_channel",
  "join_channel",
  "send_message",
  "reply_message",
  "edit_own_message",
  "delete_own_message",
  "moderate_channel",
  "create_channel",
  "archive_channel",
  "add_members",
  "remove_members",
  "share_files",
  "download_files",
  "publish_announcements",
  "schedule_meetings",
] as const;

export const EMAIL_PERMISSIONS = [
  "view_email_directory",
  "send_own_email",
  "send_alias",
  "access_shared_mailbox",
  "manage_department_mailbox",
  "delegate_email_access",
  "manage_email_signatures",
  "send_company_email",
  "manage_email_aliases",
] as const;

export const DOCUMENT_CLASSIFICATIONS = [
  "Internal",
  "Department Restricted",
  "Confidential",
  "Executive Restricted",
  "Personal Employee Record",
] as const;

export type PermissionGrant = {
  module: string;
  permission: PermissionCode;
  scope: AccessScope;
  effect: "allow" | "deny";
  expiresAt?: string | null;
  departmentCodes?: string[];
};

export type DefaultRolePolicy = {
  view: AccessScope;
  create: boolean;
  edit: AccessScope;
  deleteMode: "controlled" | "request" | "own_drafts" | "none";
  approve: string;
  assign: boolean;
  isSystemAdmin?: boolean;
};

/** Exact default permission policy matrix mapped to corporate hierarchy. */
export const DEFAULT_ROLE_POLICIES: Record<OrgRoleCode, DefaultRolePolicy> = {
  system_admin: { view: "company", create: true, edit: "company", deleteMode: "controlled", approve: "Configurable", assign: true, isSystemAdmin: true },
  ceo: { view: "company", create: true, edit: "company", deleteMode: "request", approve: "Strategic", assign: true },
  coo: { view: "assigned_departments", create: true, edit: "assigned_departments", deleteMode: "request", approve: "Operations", assign: true },
  cto: { view: "assigned_departments", create: true, edit: "assigned_departments", deleteMode: "request", approve: "Technical", assign: true },
  general_manager: { view: "company", create: true, edit: "company", deleteMode: "request", approve: "Operational", assign: true },
  finance_manager: { view: "department", create: true, edit: "department", deleteMode: "request", approve: "Within limits", assign: true },
  hr_manager: { view: "department", create: true, edit: "department", deleteMode: "request", approve: "HR workflows", assign: true },
  product_manager: { view: "department", create: true, edit: "department", deleteMode: "request", approve: "Product workflows", assign: true },
  marketing_manager: { view: "department", create: true, edit: "department", deleteMode: "request", approve: "Marketing workflows", assign: true },
  department_head: { view: "department", create: true, edit: "department", deleteMode: "request", approve: "Department workflows", assign: true },
  team_leader: { view: "team", create: true, edit: "assigned", deleteMode: "request", approve: "Limited", assign: true },
  employee: { view: "assigned", create: true, edit: "own", deleteMode: "own_drafts", approve: "None", assign: false },
  trainee: { view: "assigned", create: true, edit: "own", deleteMode: "own_drafts", approve: "None", assign: false },
  intern: { view: "assigned", create: true, edit: "own", deleteMode: "own_drafts", approve: "None", assign: false },
};

export function isExpired(expiresAt: string | null | undefined, nowMs = Date.now()): boolean {
  if (!expiresAt) return false;
  const parsed = Date.parse(expiresAt);
  return Number.isFinite(parsed) && parsed <= nowMs;
}

/** Map existing portal role string cleanly to OrgRoleCode without escalating executives to System Admin. */
export function mapLegacyRole(role: string): OrgRoleCode {
  if (role === "Admin") return "system_admin";
  if (role === "HR") return "hr_manager";
  if (role === "Manager") return "team_leader";
  return "employee";
}

/**
 * Deny-by-default granular permission evaluator.
 * Precedence:
 *  1. Confidential guard blocks company-wide inheritance for private/secret/restricted modules.
 *  2. Explicit DENY override beats EVERY allow grant (role, allow override, or temporary grant).
 *  3. Expired overrides & temporary grants are ignored automatically.
 *  4. Otherwise returns the widest matching active ALLOW scope.
 */
export function evaluatePermission(input: {
  roles: OrgRoleCode[];
  module: string;
  permission: PermissionCode;
  overrides?: PermissionGrant[];
  temporaryGrants?: PermissionGrant[];
  nowMs?: number;
}): { allowed: boolean; scope: AccessScope; reason: string } {
  const nowMs = input.nowMs ?? Date.now();
  const activeOverrides = (input.overrides || []).filter(
    (o) => o.module === input.module && o.permission === input.permission && !isExpired(o.expiresAt, nowMs)
  );
  const activeTemps = (input.temporaryGrants || []).filter(
    (g) => g.module === input.module && g.permission === input.permission && !isExpired(g.expiresAt, nowMs)
  );

  // Rule 1: Explicit DENY ALWAYS wins.
  if (activeOverrides.some((o) => o.effect === "deny")) {
    return { allowed: false, scope: "none", reason: "Denied by explicit restriction override." };
  }

  // Rule 2: Confidential modules are strictly deny-by-default unless explicitly granted by override/temp (except private messages).
  if (input.module === "private_messages") {
    return { allowed: false, scope: "none", reason: "Private conversations require explicit conversation membership." };
  }
  if (input.module === "auth_secrets") {
    return { allowed: false, scope: "none", reason: "Authentication secrets are never exposed through role permissions." };
  }

  // Rule 3: Evaluate baseline role permissions (never grants system_admin to executives!).
  let bestScope: AccessScope = "none";
  const consider = (s: AccessScope) => {
    if (SCOPE_RANK[s] > SCOPE_RANK[bestScope]) bestScope = s;
  };

  for (const role of input.roles) {
    // Finance and HR confidentiality separation
    if (input.module === "hr_confidential" && role === "finance_manager") continue;
    if ((input.module === "finance_restricted" || input.module === "payroll") && role === "hr_manager") continue;

    // Confidential HR / restricted finance never inherited purely from company-wide executive view
    if (CONFIDENTIAL_MODULES.has(input.module) && !["system_admin", "hr_manager", "finance_manager"].includes(role)) {
      continue;
    }

    const policy = DEFAULT_ROLE_POLICIES[role];
    if (!policy) continue;

    if (input.permission === "view") consider(policy.view);
    else if (input.permission === "create" && policy.create) consider(policy.view === "company" ? "company" : "own");
    else if (input.permission === "edit") consider(policy.edit);
    else if (input.permission === "assign" && policy.assign) consider(policy.view);
    else if (input.permission === "reassign" && policy.assign && role !== "employee" && role !== "trainee" && role !== "intern") consider(policy.view);
    else if ((input.permission === "approve" || input.permission === "reject" || input.permission === "review") && policy.approve !== "None") consider(policy.view);
    else if (input.permission === "delete" || input.permission === "soft_delete") {
      if (policy.deleteMode === "controlled") consider("company");
      else if (policy.deleteMode === "own_drafts") consider("own");
    } else if (["restore", "permanent_delete", "suspend", "manage", "invite", "import"].includes(input.permission) && role === "system_admin") {
      consider("company");
    } else if (["download", "export", "share", "archive", "publish", "delegate"].includes(input.permission) && policy.view !== "none") {
      if (["export", "publish", "delegate"].includes(input.permission) && ["employee", "trainee", "intern"].includes(role)) continue;
      consider(policy.view);
    }
  }

  for (const grant of [...activeOverrides.filter((o) => o.effect === "allow"), ...activeTemps.filter((g) => g.effect === "allow")]) {
    consider(grant.scope);
  }

  return bestScope !== "none"
    ? { allowed: true, scope: bestScope, reason: `Granted with ${bestScope} scope.` }
    : { allowed: false, scope: "none", reason: "Denied by default policy." };
}

/** Check whether a record type requires controlled deletion workflow (no direct employee/manager delete). */
export function isProtectedRecordType(recordType: string): boolean {
  return (PROTECTED_RECORD_TYPES as readonly string[]).includes(recordType);
}

/** Separation of duties for sensitive Finance transactions: Creator ≠ Reviewer ≠ Approver ≠ Payment Executor. */
export function checkSeparationOfDuties(stages: {
  creatorEmail: string;
  reviewerEmail?: string | null;
  approverEmail?: string | null;
  executorEmail?: string | null;
}): { ok: boolean; conflict?: string } {
  const norm = (v?: string | null) => (v || "").trim().toLowerCase();
  const c = norm(stages.creatorEmail);
  const r = norm(stages.reviewerEmail);
  const a = norm(stages.approverEmail);
  const e = norm(stages.executorEmail);

  if (r && r === c) return { ok: false, conflict: "Record creator cannot also act as reviewer." };
  if (a && (a === c || a === r)) return { ok: false, conflict: "Approver must be distinct from creator and reviewer." };
  if (e && (e === c || e === a)) return { ok: false, conflict: "Payment executor must be distinct from creator and approver." };
  return { ok: true };
}

/** Configurable multi-level approval workflow resolver (24 default corporate workflows). */
export function resolveApprovalChain(requestType: string, amountInr = 0): string[] {
  switch (requestType) {
    case "leave":
      return ["reporting_manager", "hr_manager"];
    case "extended_leave":
      return ["reporting_manager", "general_manager", "hr_manager"];
    case "attendance_correction":
      return ["reporting_manager", "hr_manager"];
    case "task_completion":
      return ["team_leader"];
    case "department_project":
      return ["department_head", "general_manager"];
    case "technical_project":
      return ["product_manager", "general_manager", "cto"];
    case "technical_release":
      return ["technical_reviewer", "cto"];
    case "marketing_campaign":
      return ["marketing_manager", "general_manager", "coo"];
    case "recruitment":
      return ["hr_manager", "general_manager", "executive"];
    case "employee_onboarding":
      return ["hr_manager", "department_head", "system_admin"];
    case "promotion":
      return ["department_head", "hr_manager", "general_manager", "executive"];
    case "employee_transfer":
      return ["department_head", "hr_manager", "general_manager"];
    case "employee_termination":
      return ["hr_manager", "general_manager", "executive"];
    case "salary_change":
      return ["hr_manager", "finance_manager", "executive"];
    case "payroll":
      return ["finance_manager", "independent_approver"];
    case "expense":
      return amountInr >= 50000
        ? ["finance_manager", "coo", "ceo"]
        : ["reporting_manager", "finance_manager", "authorized_approver"];
    case "major_expenditure":
      return ["finance_manager", "coo", "ceo"];
    case "official_letter":
      return ["hr_manager", "authorized_signatory"];
    case "document_cancellation":
      return ["department_head", "authorized_signatory"];
    case "routine_deletion":
      return ["department_head"];
    case "deletion":
      return ["department_head", "system_admin"];
    case "permission_change":
      return ["reporting_manager", "system_admin"];
    case "executive_profile":
      return ["ceo", "system_admin"];
    case "temporary_access":
      return ["reporting_manager", "resource_owner", "system_admin"];
    default:
      return ["team_leader", "department_head", "general_manager", "executive"];
  }
}

export function isSelfApprovalBlocked(requesterEmail: string, approverEmail: string, allowSelfApproval = false): boolean {
  if (allowSelfApproval) return false;
  return requesterEmail.trim().toLowerCase() === approverEmail.trim().toLowerCase();
}
