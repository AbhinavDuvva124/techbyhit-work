'use strict';
/**
 * TechbyHIT One EMS — Access Control, Organizational Hierarchy, Departments,
 * Multi-Level Approvals, Recycle Bin & Official Email Aliases UI.
 * Extends the existing workspace shell safely without fake records or bypasses.
 */
(function () {
  if (typeof renderers === 'undefined' || typeof permissions === 'undefined') return;

  const RBAC_PAGES = [
    ['access-control', 'Access Control', 'settings', ['Admin']],
    ['departments', 'Departments & Org', 'users', ['Admin', 'HR', 'Manager', 'Employee']],
    ['approvals', 'Approval Center', 'check', ['Admin', 'HR', 'Manager', 'Employee']],
    ['recycle-bin', 'Recycle Bin', 'folder', ['Admin', 'HR', 'Manager', 'Employee']],
    ['email-permissions', 'Official Email Aliases', 'megaphone', ['Admin', 'HR', 'Manager', 'Employee']],
  ];

  for (const [id, label, ic, roles] of RBAC_PAGES) {
    if (!pages.some((p) => p[0] === id)) pages.push([id, label, ic]);
    for (const r of roles) {
      if (permissions[r] && !permissions[r].includes(id)) permissions[r].push(id);
    }
  }

  navGroups.splice(1, 0, ['Governance & Access', ['access-control', 'departments', 'approvals', 'recycle-bin', 'email-permissions']]);

  const rs = { tab: {}, data: {}, loading: {}, error: {}, matrixModule: 'employees' };

  async function rFetch(url, body) {
    const opts = body
      ? { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
      : { credentials: 'same-origin', cache: 'no-store' };
    const r = await apiFetch(url, opts);
    let d;
    try { d = await r.json(); } catch { d = {}; }
    if (!r.ok) throw Error(d.error || 'Request failed (' + r.status + ')');
    return d;
  }

  async function rLoad(key, url) {
    if (rs.loading[key]) return;
    rs.loading[key] = true;
    rs.error[key] = '';
    try { rs.data[key] = await rFetch(url); }
    catch (e) { rs.error[key] = e.message || 'Service unavailable.'; rs.data[key] = null; }
    finally { rs.loading[key] = false; if (page === key) render(key); }
  }

  function rStatus(key, title) {
    if (rs.loading[key]) return skeletonList('Loading ' + title + '…');
    if (rs.error[key]) return '<section class="card card-pad"><div class="ent-banner-warn"><strong>' + esc(title) + ' unavailable:</strong> ' + esc(rs.error[key]) + '</div><button class="btn secondary small" data-rbac-retry="' + esc(key) + '">Retry</button></section>';
    return '';
  }

  function rTabs(key, items) {
    const active = rs.tab[key] || items[0][0];
    return '<div class="rbac-subtabs" role="tablist">' + items.map(([id, label]) => '<button type="button" role="tab" class="ent-tab ' + (active === id ? 'active' : '') + '" aria-selected="' + (active === id) + '" data-rbac-tab="' + esc(key) + ':' + esc(id) + '">' + esc(label) + '</button>').join('') + '</div>';
  }

  // ============================================================================
  // 1. ACCESS CONTROL DASHBOARD (11 Sections — System Administrator Only)
  // ============================================================================
  function renderAccessControl() {
    const tab = rs.tab['access-control'] || 'matrix';
    const d = rs.data['access-control'];
    const head = pageHead(
      'Access Control',
      'Granular role permissions, explicit deny overrides, temporary access grants, approvals, sessions & audit logs.',
      '<button class="btn secondary small" data-rbac-retry="access-control">Refresh</button>' +
        '<button class="btn small" data-rbac-modal="add-override">Add override</button>'
    );
    if (!d && !rs.loading['access-control'] && !rs.error['access-control']) {
      rLoad('access-control', '/api/access-control');
      return head + skeletonList('Loading access control matrix…');
    }
    const status = rStatus('access-control', 'Access Control');
    if (status && !d) return head + status;

    const tabs = [
      ['matrix', 'Permission Matrix'],
      ['roles', 'Role Management'],
      ['overrides', 'Employee Overrides'],
      ['temp', 'Temporary Access'],
      ['requests', 'Access Requests'],
      ['comm', 'Communication'],
      ['email', 'Email Perms'],
      ['docs', 'Document Classes'],
      ['audit', 'Audit Logs'],
    ];

    let body = '';
    if (tab === 'matrix') {
      const roles = d.roles || [];
      const perms = (d.allPermissions || []).slice(0, 12);
      const rolePerms = d.rolePermissions || [];
      const checkAllow = (roleCode, permCode) => {
        const explicit = rolePerms.find((rp) => rp.role_code === roleCode && rp.module === rs.matrixModule && rp.permission_code === permCode);
        if (explicit) return explicit.effect === 'allow' && explicit.scope !== 'none';
        const def = d.defaultPolicies?.[roleCode];
        if (!def) return false;
        if (permCode === 'view') return def.view !== 'none';
        if (permCode === 'create') return !!def.create;
        if (permCode === 'edit') return def.edit !== 'none';
        if (permCode === 'assign') return !!def.assign;
        if (permCode === 'approve' || permCode === 'reject' || permCode === 'review') return def.approve !== 'None';
        if (permCode === 'delete' || permCode === 'soft_delete') return def.deleteMode === 'controlled' || def.deleteMode === 'own_drafts';
        return roleCode === 'system_admin';
      };
      body = '<div class="card-head"><div><strong>Interactive Permission Matrix</strong><small>Explicit deny overrides always take precedence over grants.</small></div><label>Module <select id="rbac-matrix-module">' + ['employees', 'attendance', 'leave', 'projects', 'finance_restricted', 'hr_confidential', 'documents', 'messages', 'recycle_bin'].map((m) => '<option ' + (m === rs.matrixModule ? 'selected' : '') + '>' + m + '</option>').join('') + '</select></label></div>' +
        '<div class="rbac-matrix-wrap"><table class="rbac-matrix"><thead><tr><th>Role</th>' + perms.map((p) => '<th>' + esc(p.replace('_', ' ')) + '</th>').join('') + '</tr></thead><tbody>' +
        roles.map((r) => '<tr><td>' + esc(r.name) + (r.is_system_role ? ' <span class="rbac-scope-pill">SYS</span>' : '') + '</td>' +
          perms.map((p) => '<td><label class="rbac-switch"><input type="checkbox" data-rbac-toggle="' + esc(r.code + '|' + rs.matrixModule + '|' + p) + '" ' + (checkAllow(r.code, p) ? 'checked' : '') + '><span>' + (checkAllow(r.code, p) ? 'On' : 'Off') + '</span></label></td>').join('') + '</tr>').join('') + '</tbody></table></div>';
    } else if (tab === 'roles') {
      body = table(['Role', 'Code', 'Category', 'System Role', 'Description'], (d.roles || []).map((r) => '<tr><td><strong>' + esc(r.name) + '</strong></td><td><code>' + esc(r.code) + '</code></td><td>' + esc(r.category) + '</td><td>' + (r.is_system_role ? badge('System Admin') : '—') + '</td><td>' + esc(r.description) + '</td></tr>'));
    } else if (tab === 'overrides') {
      body = table(['Employee', 'Module', 'Permission', 'Effect', 'Scope', 'Reason', 'Expires'], (d.overrides || []).map((o) => '<tr><td>' + esc(getName(o.employee_id)) + '</td><td>' + esc(o.module) + '</td><td><code>' + esc(o.permission_code) + '</code></td><td><span class="rbac-scope-pill ' + (o.effect === 'deny' ? 'deny' : '') + '">' + esc(o.effect.toUpperCase()) + '</span></td><td>' + esc(o.scope) + '</td><td>' + esc(o.reason) + '</td><td>' + esc(o.expires_at ? sessionTime(o.expires_at) : 'No expiry') + '</td></tr>'));
    } else if (tab === 'temp') {
      body = table(['Employee', 'Module', 'Permission', 'Scope', 'Granted By', 'Expires', 'Action'], (d.temporaryGrants || []).map((g) => '<tr><td>' + esc(getName(g.employee_id)) + '</td><td>' + esc(g.module) + '</td><td><code>' + esc(g.permission_code) + '</code></td><td>' + esc(g.scope) + '</td><td>' + esc(g.granted_by) + '</td><td>' + esc(sessionTime(g.expires_at)) + '</td><td>' + (!g.revoked_at ? '<button class="btn danger small" data-rbac-revoke-temp="' + esc(g.id) + '">Revoke</button>' : badge('Revoked')) + '</td></tr>'));
    } else if (tab === 'requests') {
      body = '<div class="card-body"><p class="muted">Use the Access Requests API (`/api/access-requests`) to review pending temporary permission requests. Granted requests automatically record expiry dates.</p></div>';
    } else if (tab === 'comm') {
      body = '<div class="card-body"><div class="ent-banner-info">Administrators manage channel configuration & membership without gaining automatic access to private direct messages.</div><div class="rbac-org-grid">' + (d.communicationPermissions || []).map((p) => '<div class="ent-kv-box"><small>TechbyHIT Connect Permission</small><strong>' + esc(p.replace(/_/g, ' ')) + '</strong></div>').join('') + '</div></div>';
    } else if (tab === 'email') {
      body = '<div class="card-body"><div class="rbac-org-grid">' + (d.emailPermissions || []).map((p) => '<div class="ent-kv-box"><small>Official Email Permission</small><strong>' + esc(p.replace(/_/g, ' ')) + '</strong></div>').join('') + '</div></div>';
    } else if (tab === 'docs') {
      body = '<div class="card-body"><div class="rbac-org-grid">' + (d.documentClassifications || []).map((c) => '<div class="ent-kv-box"><small>Document Classification</small><strong>' + esc(c) + '</strong></div>').join('') + '</div></div>';
    } else {
      body = table(['Time (IST)', 'Actor', 'Role', 'Action', 'Module', 'Target', 'Result'], (d.auditLogs || []).map((a) => '<tr><td>' + esc(sessionTime(a.created_at)) + '</td><td>' + esc(a.actor_email) + '</td><td>' + esc(a.actor_role) + '</td><td><strong>' + esc(a.action) + '</strong></td><td>' + esc(a.module) + '</td><td>' + esc(a.affected_record) + '</td><td>' + badge(a.result === 'success' ? 'Approved' : 'Rejected') + '</td></tr>'));
    }

    return head + '<div class="ent-banner-info">Sole System Administrator protection active: CEO, COO, CTO, GM, and Department Managers never inherit technical System Admin privileges automatically.</div><section class="card">' + rTabs('access-control', tabs) + body + '</section>';
  }

  // ============================================================================
  // 2. DEPARTMENTS & CORPORATE HIERARCHY
  // ============================================================================
  function renderDepartments() {
    const tab = rs.tab.departments || 'hierarchy';
    const d = rs.data.departments;
    const head = pageHead('Departments & Hierarchy', 'Executive leadership structure, department categories, oversight, and official aliases.', '<button class="btn secondary small" data-rbac-retry="departments">Refresh</button>');
    if (!d && !rs.loading.departments && !rs.error.departments) {
      rLoad('departments', '/api/departments');
      return head + skeletonList('Loading organizational structure…');
    }
    const status = rStatus('departments', 'Departments');
    if (status && !d) return head + status;

    let body = '';
    if (tab === 'hierarchy') {
      body = '<div class="card-body"><div class="rbac-org-grid">' + (d.leadership || []).map((l) => {
        const cls = l.roleCode === 'coo' ? 'coo' : l.roleCode === 'general_manager' ? 'gm' : '';
        return '<article class="rbac-exec-card ' + cls + '"><span class="rbac-scope-pill ' + (l.aliasVerified ? '' : 'warn') + '">' + esc(l.title) + '</span><strong style="font-size:17px">' + esc(l.name) + '</strong><small>' + esc(l.oversight) + '</small><small><code>' + esc(l.alias) + '</code> ' + (l.aliasVerified ? '· Verified' : '· Pending provider verification') + '</small></article>';
      }).join('') + '</div></div>';
    } else {
      const cat = tab === 'tech' ? 'Technical Operations' : tab === 'biz' ? 'Business Operations' : 'HR, Finance & Administration';
      const rows = (d.departments || []).filter((dept) => dept.category === cat);
      body = table(['Department', 'Executive Oversight', 'Official Alias', 'Status'], rows.map((dept) => '<tr><td><strong>' + esc(dept.name) + '</strong></td><td>' + badge(dept.executive_oversight) + '</td><td>' + (dept.official_alias ? '<code>' + esc(dept.official_alias) + '</code>' + (dept.alias_verified ? '' : ' <span class="rbac-scope-pill warn">Pending</span>') : '—') + '</td><td>' + badge(dept.active ? 'Active' : 'Inactive') + '</td></tr>'));
    }

    return head + '<section class="card">' + rTabs('departments', [['hierarchy', 'Leadership Hierarchy'], ['tech', 'Technical Ops (CTO)'], ['biz', 'Business Ops (COO)'], ['hrfin', 'HR, Finance & Admin']]) + body + '</section>';
  }

  // ============================================================================
  // 3. MULTI-LEVEL APPROVAL CENTER
  // ============================================================================
  function renderApprovals() {
    const tab = rs.tab.approvals || 'requests';
    const d = rs.data.approvals;
    const head = pageHead('Approval Center', 'Configurable sequential, parallel, and conditional approval workflows with self-approval prevention.', '<button class="btn secondary small" data-rbac-retry="approvals">Refresh</button><button class="btn small" data-rbac-modal="submit-approval">New approval request</button>');
    if (!d && !rs.loading.approvals && !rs.error.approvals) {
      rLoad('approvals', '/api/approvals');
      return head + skeletonList('Loading approval engine…');
    }
    const status = rStatus('approvals', 'Approvals');
    if (status && !d) return head + status;

    let body = '';
    if (tab === 'requests') {
      const reqs = d.requests || [];
      const steps = d.steps || [];
      body = table(['Request', 'Type', 'Requester', 'Amount', 'Chain Progress', 'Status'], reqs.map((req) => {
        const mySteps = steps.filter((s) => s.request_id === req.id);
        const chainHtml = '<div class="rbac-step-chain">' + mySteps.map((s) => '<span class="rbac-step ' + s.status.toLowerCase() + '">' + esc(s.approver_role.replace(/_/g, ' ')) + '</span>').join('<span class="rbac-step-arrow">→</span>') + '</div>';
        return '<tr><td><strong>' + esc(req.title) + '</strong></td><td>' + esc(req.request_type) + '</td><td>' + esc(req.requester_email) + '</td><td>' + (req.amount_inr ? currency(req.amount_inr) : '—') + '</td><td>' + chainHtml + '</td><td>' + badge(req.status) + '</td></tr>';
      }));
    } else {
      body = table(['Workflow', 'Request Type', 'Mode', 'Risk', 'SLA (hrs)', 'Approval Steps'], (d.policies || []).map((p) => '<tr><td><strong>' + esc(p.name) + '</strong></td><td>' + esc(p.request_type) + '</td><td>' + esc(p.mode) + '</td><td>' + badge(p.risk_level) + '</td><td>' + esc(p.sla_hours) + 'h</td><td><div class="rbac-step-chain">' + (p.steps || []).map((s) => '<span class="rbac-step">' + esc(s.label || s.role) + '</span>').join('<span class="rbac-step-arrow">→</span>') + '</div></td></tr>'));
    }

    return head + '<section class="card">' + rTabs('approvals', [['requests', 'Approval Queue'], ['policies', 'Workflow Policies (12)']]) + body + '</section>';
  }

  // ============================================================================
  // 4. CENTRALIZED RECYCLE BIN & DELETION REQUESTS
  // ============================================================================
  function renderRecycleBin() {
    const tab = rs.tab['recycle-bin'] || 'bin';
    const d = rs.data['recycle-bin'];
    const head = pageHead('Recycle Bin & Data Protection', 'Controlled soft-delete requests, protected compliance records, retention dates, and administrator restore.', '<button class="btn secondary small" data-rbac-retry="recycle-bin">Refresh</button><button class="btn small" data-rbac-modal="request-deletion">Request deletion</button>');
    if (!d && !rs.loading['recycle-bin'] && !rs.error['recycle-bin']) {
      rLoad('recycle-bin', '/api/recycle-bin');
      return head + skeletonList('Loading recycle bin…');
    }
    const status = rStatus('recycle-bin', 'Recycle Bin');
    if (status && !d) return head + status;

    let body = '';
    if (tab === 'bin') {
      body = table(['Record', 'Type', 'Deleted By', 'Reason', 'Retention Until', 'Status', 'Action'], (d.recycleBin || []).map((r) => '<tr><td><strong>' + esc(r.record_name) + '</strong></td><td>' + esc(r.record_type) + '</td><td>' + esc(r.deleted_by) + '</td><td>' + esc(r.deletion_reason) + '</td><td>' + esc(fmt(String(r.retention_until || '').slice(0, 10))) + '</td><td>' + badge(r.restored_at ? 'Restored' : r.permanently_deleted_at ? 'Deleted' : 'Archived') + '</td><td>' + (!r.restored_at && !r.permanently_deleted_at && user.role === 'Admin' ? '<button class="btn secondary small" data-rbac-restore="' + esc(r.id) + '">Restore</button>' : '—') + '</td></tr>'));
    } else if (tab === 'requests') {
      body = table(['Record', 'Type', 'Sensitive', 'Requested By', 'Reason', 'Status', 'Actions'], (d.deletionRequests || []).map((q) => '<tr><td><strong>' + esc(q.record_name) + '</strong></td><td>' + esc(q.record_type) + '</td><td>' + (q.is_sensitive ? '<span class="rbac-scope-pill deny">Protected</span>' : 'Standard') + '</td><td>' + esc(q.requested_by) + '</td><td>' + esc(q.reason) + '</td><td>' + badge(q.status) + '</td><td>' + (['Admin', 'Manager'].includes(user.role) && q.status.startsWith('Pending') ? '<button class="btn small" data-rbac-del-decide="' + esc(q.id) + ':Approved">Approve</button> <button class="btn danger small" data-rbac-del-decide="' + esc(q.id) + ':Rejected">Reject</button>' : '—') + '</td></tr>'));
    } else {
      body = table(['Protected Record Type', 'Retention (days)', 'Permanent Delete', 'Required Alternative Workflow'], (d.protectedTypes || []).map((p) => '<tr><td><strong>' + esc(p.label) + '</strong></td><td>' + esc(p.retention_days) + '</td><td><span class="rbac-scope-pill deny">Prohibited</span></td><td>' + esc(p.alternative_workflow) + '</td></tr>'));
    }

    return head + '<section class="card">' + rTabs('recycle-bin', [['bin', 'Recycle Bin'], ['requests', 'Deletion Requests'], ['protected', 'Protected Records (13)']]) + body + '</section>';
  }

  // ============================================================================
  // 5. OFFICIAL EMAIL ALIASES & DELEGATIONS
  // ============================================================================
  function renderEmailPermissions() {
    const d = rs.data['email-permissions'];
    const head = pageHead('Official Email Aliases', 'Verified company aliases, pending provider checks, and delegated sending permissions.', '<button class="btn secondary small" data-rbac-retry="email-permissions">Refresh</button>');
    if (!d && !rs.loading['email-permissions'] && !rs.error['email-permissions']) {
      rLoad('email-permissions', '/api/email-permissions');
      return head + skeletonList('Loading email directory…');
    }
    const status = rStatus('email-permissions', 'Email Aliases');
    if (status && !d) return head + status;

    return head + '<div class="ent-banner-warn"><strong>Pending Verification:</strong> <code>finance@techbyhit.com</code> remains marked <em>Pending</em> until verified with the email provider and cannot be delegated for sending yet.</div><section class="card">' +
      table(['Alias', 'Owner / Desk', 'Role', 'Verification', 'Notes'], (d.aliases || []).map((a) => '<tr><td><code><strong>' + esc(a.alias_email) + '</strong></code></td><td>' + esc(a.display_name) + '</td><td>' + esc(a.owner_role) + '</td><td><span class="rbac-scope-pill ' + (a.verification_status === 'verified' ? '' : 'warn') + '">' + esc(a.verification_status.toUpperCase()) + '</span></td><td>' + esc(a.notes) + '</td></tr>')) + '</section>';
  }

  Object.assign(renderers, {
    'access-control': renderAccessControl,
    departments: renderDepartments,
    approvals: renderApprovals,
    'recycle-bin': renderRecycleBin,
    'email-permissions': renderEmailPermissions,
  });

  document.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-rbac-tab]');
    if (t) { const [k, v] = t.dataset.rbacTab.split(':'); rs.tab[k] = v; render(k); return; }
    const rt = e.target.closest('[data-rbac-retry]');
    if (rt) { const k = rt.dataset.rbacRetry; delete rs.data[k]; delete rs.error[k]; render(k); return; }
    const m = e.target.closest('[data-rbac-modal]');
    if (m) {
      const kind = m.dataset.rbacModal;
      const done = async (key, url, payload) => { await rFetch(url, payload); delete rs.data[key]; hideModal(); toast('Saved'); render(key); };
      if (kind === 'add-override') {
        form('Add employee permission override',
          field('Employee ID', 'employeeId') + field('Module', 'module', 'employees') +
          opt('Permission', 'permissionCode', rs.data['access-control']?.allPermissions || ['view', 'edit', 'delete', 'approve']) +
          opt('Effect', 'effect', [['deny', 'Explicit DENY (overrides all grants)'], ['allow', 'Explicit ALLOW']]) +
          opt('Scope', 'scope', rs.data['access-control']?.allScopes || ['none', 'own', 'assigned', 'team', 'department', 'company']) +
          area('Mandatory reason', 'reason'),
          (d) => done('access-control', '/api/access-control', { action: 'set-override', ...d }), 'Save override', true);
      } else if (kind === 'submit-approval') {
        form('Submit approval request',
          opt('Workflow', 'policyCode', (rs.data.approvals?.policies || []).map((p) => [p.code, p.name])) +
          field('Request type', 'requestType', 'expense') +
          field('Title', 'title') +
          field('Amount INR (optional)', 'amountInr', '0', 'number', false),
          (d) => done('approvals', '/api/approvals', { action: 'submit', ...d, amountInr: Number(d.amountInr || 0) }), 'Submit request', true);
      } else if (kind === 'request-deletion') {
        form('Request controlled deletion',
          field('Record type', 'recordType', 'project_draft') +
          field('Record ID', 'recordId') +
          field('Record name', 'recordName') +
          area('Mandatory deletion reason', 'reason'),
          (d) => done('recycle-bin', '/api/recycle-bin', { action: 'request-deletion', ...d }), 'Submit deletion request', true);
      }
      return;
    }
    const rv = e.target.closest('[data-rbac-revoke-temp]');
    if (rv) { try { await rFetch('/api/access-control', { action: 'revoke-temp-grant', id: rv.dataset.rbacRevokeTemp }); delete rs.data['access-control']; toast('Grant revoked'); render('access-control'); } catch (err) { toast(err.message); } return; }
    const resBtn = e.target.closest('[data-rbac-restore]');
    if (resBtn) { try { await rFetch('/api/recycle-bin', { action: 'restore', id: resBtn.dataset.rbacRestore }); delete rs.data['recycle-bin']; toast('Record restored'); render('recycle-bin'); } catch (err) { toast(err.message); } return; }
    const dec = e.target.closest('[data-rbac-del-decide]');
    if (dec) { const [id, decision] = dec.dataset.rbacDelDecide.split(':'); try { await rFetch('/api/recycle-bin', { action: 'decide-deletion', id, decision }); delete rs.data['recycle-bin']; toast('Decision saved'); render('recycle-bin'); } catch (err) { toast(err.message); } }
  });

  document.addEventListener('change', async (e) => {
    if (e.target.id === 'rbac-matrix-module') { rs.matrixModule = e.target.value; render('access-control'); return; }
    if (e.target.dataset.rbacToggle) {
      const [roleCode, mod, permissionCode] = e.target.dataset.rbacToggle.split('|');
      const checked = e.target.checked;
      try {
        await rFetch('/api/access-control', { action: 'set-role-permission', roleCode, module: mod, permissionCode, scope: checked ? 'department' : 'none', effect: checked ? 'allow' : 'deny' });
        delete rs.data['access-control']; toast('Permission updated'); render('access-control');
      } catch (err) { e.target.checked = !checked; toast(err.message); }
    }
  });

  if (typeof ready !== 'undefined' && ready) renderNav();
})();
