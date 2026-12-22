# Role Permissions — TechbyHIT One EMS

Application roles are separate from corporate designations (CEO, COO, CTO, HR Manager).

| Module / Action | Admin | HR | Manager | Employee |
|---|---|---|---|---|
| Workspace settings, roles, audit, backups | Full | Denied | Denied | Denied |
| Employee directory & extended profiles | Full | View/Onboard/Propose edits | Directory | Own profile |
| Confidential banking/PAN/IFSC (`ems_employee_confidential`) | Read/Write | Denied | Denied | Read own |
| Executive profile creation & profile change approvals | Full | Denied (propose only) | Denied | Denied |
| Official documents (`letters`) | Approve/Issue/Revoke | Draft & submit | View own issued | View own issued |
| Attendance sessions & breaks | Own (mapped ID) + view all | Own + view all | Own + direct reports | Own only |
| Attendance shifts & corrections approval | Full | Full | View team / own request | Own request |
| Projects & tasks | Full | Denied | Manage team projects/tasks | Assigned tasks + review submit |
| Leave management | Full | Approve/Policies | Approve team stage 1 | Apply & cancel own |
| Meetings & calendar | Full | Create/RSVP/ICS | Create/RSVP/ICS | Create/RSVP/ICS |
| Persistent notifications | Own only | Own only | Own only | Own only |
| Bug tracker | Full | Report/view | Full | Report/assigned |
| Internal messaging | Member-only (NO bypass) | Member-only | Member-only | Member-only |
| Personal notepad | Own + explicit share | Own + explicit share | Own + explicit share | Own + explicit share |
| Recruitment & offer approval | Full + Approve offers | Pipeline (no offer approval) | View openings/assigned interviews | Denied |
| Offboarding | Full | Manage clearances | View | Submit own resignation |
| Performance & warnings | Full | Full | Reviews/Goals/Recognition | Own goals/appeal response |
| Corporate mail sender | Full (provider-gated) | Full (provider-gated) | Denied | Denied |
| Email marketing | Full (consent/prod-gated) | Denied | Denied | Denied |
| Private attachments | Signed URL via RLS | Signed URL via RLS | Signed URL via RLS | Signed URL via RLS |
