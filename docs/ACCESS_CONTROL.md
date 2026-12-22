# Granular Access Control & Corporate Operations — TechbyHIT One EMS

## Organizational Hierarchy (Reference)
| Position | Name | Official Alias | Status | Oversight |
|---|---|---|---|---|
| CEO | Sidhu | `ceo@techbyhit.com` | Verified | Strategic corporate management |
| COO | Mandeep | `coo@techbyhit.com` | Verified | Business & administrative operations |
| CTO | Abhinav | `cto@techbyhit.com` | Verified | Technical operations |
| General Manager | Sesha Reddy | `gm@techbyhit.com` | Verified | Cross-department coordination |
| Finance Manager | Raju | `finance@techbyhit.com` | **Pending verification** | Finance & accounts |
| HR Manager | Althaf | `hr@techbyhit.com` | Verified | HR & recruitment (`TBH26HR252`, `althaf@techbyhit.com`) |
| Product Manager | Irfan | `product@techbyhit.com` | Verified | Product management |
| Marketing Manager | Ramu | `marketing@techbyhit.com` | Verified | Marketing & growth |

`system_admin` remains a **separate technical access role**. No CEO, COO, CTO, GM, or manager receives System Administrator privileges automatically.

## Permission Model
- **22 individual permissions:** `view`, `create`, `edit`, `delete`, `soft_delete`, `restore`, `permanent_delete`, `assign`, `reassign`, `approve`, `reject`, `review`, `publish`, `archive`, `download`, `export`, `import`, `share`, `invite`, `suspend`, `manage`, `delegate`.
- **8 access scopes:** `none`, `own`, `assigned`, `team`, `department`, `assigned_departments`, `reporting_hierarchy`, `company`.
- **Deny-by-default precedence:**
  1. `private_messages` and `auth_secrets` are never inherited through company-wide scope.
  2. Explicit `deny` overrides ALWAYS beat role grants, allow overrides, and temporary grants.
  3. Expired overrides and temporary grants are ignored automatically.
  4. Finance Manager cannot inherit HR confidential records; HR Manager cannot inherit restricted Finance/Payroll records.
- **Separation of Duties:** Creator ≠ Reviewer ≠ Approver ≠ Payment Executor (`checkSeparationOfDuties`).

## Multi-Level Approval Engine
12 configurable workflows seeded in `public.ems_approval_policies` (routine leave, extended leave, technical project, marketing campaign, recruitment, promotion, expense reimbursement, major expenditure ≥ ₹50,000, official letter, sensitive deletion, permission change, executive profile change). Self-approval is blocked at both API and PostgreSQL RPC layers (`public.ems_decide_approval_step`).

## Controlled Deletion & Recycle Bin
All 13 protected record types are listed in `public.ems_protected_record_types`. Deletion requests require mandatory justification; sensitive/protected records require System Administrator approval before moving to `ems_recycle_bin`. `security_log` deletion is strictly prohibited and `ems_access_audit_logs` has an immutability trigger blocking UPDATE/DELETE.
