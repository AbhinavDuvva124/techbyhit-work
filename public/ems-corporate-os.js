'use strict';
/**
 * TechbyHIT One — Corporate OS Business Modules & Official Master Directory UI.
 * Adds Finance Ops (SoD enforced), Sales & International CRM, Product & Releases,
 * Customer Support, and Interactive Org Chart with TBH26* IDs & Althaf correction.
 */
(function () {
  if (typeof renderers === 'undefined' || typeof permissions === 'undefined') return;

  const COS_PAGES = [
    ['finance-ops', 'Finance & Payroll Ops', 'wallet', ['Admin']],
    ['crm', 'Sales & CRM', 'folder', ['Admin', 'Manager']],
    ['product-ops', 'Product & Releases', 'tasks', ['Admin', 'Manager', 'Employee']],
    ['support', 'Customer Support', 'bell', ['Admin', 'HR', 'Manager', 'Employee']],
    ['org-master', 'Master Org Chart', 'users', ['Admin', 'HR', 'Manager', 'Employee']],
  ];

  for (const [id, label, ic, roles] of COS_PAGES) {
    if (!pages.some((p) => p[0] === id)) pages.push([id, label, ic]);
    for (const r of roles) {
      if (permissions[r] && !permissions[r].includes(id)) permissions[r].push(id);
    }
  }

  navGroups.splice(3, 0, ['Corporate Operations', ['org-master', 'finance-ops', 'crm', 'product-ops', 'support']]);

  const cs = { tab: {}, data: {}, loading: {}, error: {} };

  async function cFetch(url, body) {
    const opts = body
      ? { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
      : { credentials: 'same-origin', cache: 'no-store' };
    const r = await apiFetch(url, opts);
    let d;
    try { d = await r.json(); } catch { d = {}; }
    if (!r.ok) throw Error(d.error || 'Request failed (' + r.status + ')');
    return d;
  }

  async function cLoad(key, url) {
    if (cs.loading[key]) return;
    cs.loading[key] = true; cs.error[key] = '';
    try { cs.data[key] = await cFetch(url); }
    catch (e) { cs.error[key] = e.message || 'Service unavailable.'; cs.data[key] = null; }
    finally { cs.loading[key] = false; if (page === key) render(key); }
  }

  function cStatus(key, title) {
    if (cs.loading[key]) return skeletonList('Loading ' + title + '…');
    if (cs.error[key]) return '<section class="card card-pad"><div class="ent-banner-warn"><strong>' + esc(title) + ' unavailable:</strong> ' + esc(cs.error[key]) + '</div><button class="btn secondary small" data-cos-retry="' + esc(key) + '">Retry</button></section>';
    return '';
  }

  function cTabs(key, items) {
    const cur = cs.tab[key] || items[0][0];
    return '<div class="rbac-subtabs" role="tablist">' + items.map(([id, label]) => '<button type="button" role="tab" class="ent-tab ' + (cur === id ? 'active' : '') + '" aria-selected="' + (cur === id) + '" data-cos-tab="' + esc(key) + ':' + esc(id) + '">' + esc(label) + '</button>').join('') + '</div>';
  }

  function renderOrgMaster() {
    const d = cs.data['org-master'];
    const tab = cs.tab['org-master'] || 'leadership';
    const head = pageHead('Master Organization Chart', 'Authoritative leadership hierarchy, TBH26 employee IDs, executive oversight, and 23-entry email directory.', '<button class="btn secondary small" data-cos-retry="org-master">Refresh</button>');
    if (!d && !cs.loading['org-master'] && !cs.error['org-master']) {
      cLoad('org-master', '/api/departments');
      return head + skeletonList('Loading official master directory…');
    }
    const status = cStatus('org-master', 'Master Organization Chart');
    if (status && !d) return head + status;

    let body = '';
    if (tab === 'leadership') {
      const rows = d.leadership || [];
      body = '<div class="card-body"><div class="ent-banner-info">Directory rank does not automatically grant System Administrator privileges. Missing personal details, salaries, and joining dates are intentionally left blank until verified.</div><div class="rbac-org-grid">' +
        rows.map((l) => '<article class="rbac-exec-card ' + (l.roleCode === 'coo' ? 'coo' : l.roleCode === 'general_manager' ? 'gm' : '') + '">' +
          '<div class="project-row-top"><span class="rbac-scope-pill">' + esc(l.rank) + ' · ' + esc(l.employeeId) + '</span>' + badge(l.aliasVerified ? 'Active' : 'Pending') + '</div>' +
          '<strong style="font-size:18px">' + esc(l.name) + '</strong>' +
          '<small>' + esc(l.title) + '</small>' +
          '<small>Primary: <code>' + esc(l.primaryEmail) + '</code></small>' +
          '<small>Alias: <code>' + esc(l.alias) + '</code> (' + esc(l.aliasStatus) + ')</small>' +
          '<small>Reports to: <strong>' + esc(l.reportsTo) + '</strong> · Oversight: <strong>' + esc(l.oversight) + '</strong></small></article>').join('') +
        '</div></div>';
    } else if (tab === 'emails') {
      const emails = d.emailDirectory || [];
      body = '<div class="card-body"><div class="ent-banner-warn"><strong>Proposed</strong> aliases are planning records only and are NOT provisioned mailboxes. <code>finance@techbyhit.com</code> remains <strong>Pending verification</strong>.</div></div>' +
        table(['Department', 'Official Email', 'Status'], emails.map((em) => '<tr><td><strong>' + esc(em.department) + '</strong></td><td><code>' + esc(em.email) + '</code></td><td><span class="rbac-scope-pill ' + (em.status === 'verified' ? '' : em.status === 'pending' ? 'warn' : 'deny') + '">' + esc(em.label) + '</span></td></tr>'));
    } else {
      const depts = d.departments || [];
      body = table(['Department', 'Category', 'Executive Oversight', 'Head Status', 'Alias'], depts.map((dep) => '<tr><td><strong>' + esc(dep.name) + '</strong></td><td>' + esc(dep.category) + '</td><td>' + badge(dep.executive_oversight) + '</td><td>' + (dep.head_employee_id ? esc(dep.head_employee_id) : '<span class="rbac-scope-pill warn">Vacant</span>') + '</td><td>' + (dep.official_alias ? '<code>' + esc(dep.official_alias) + '</code>' : '—') + '</td></tr>'));
    }

    return head + '<section class="card">' + cTabs('org-master', [['leadership', 'Leadership Chart (8)'], ['depts', 'Subdepartments'], ['emails', 'Email Directory (23)']]) + body + '</section>';
  }

  function renderFinanceOps() {
    const d = cs.data['finance-ops'];
    const tab = cs.tab['finance-ops'] || 'invoices';
    const head = pageHead('Finance & Payroll Operations', 'Budgets, invoices, vendors, and ledger tracking with strict separation of duties.', '<button class="btn secondary small" data-cos-retry="finance-ops">Refresh</button><button class="btn small" data-cos-modal="create-invoice">New invoice</button>');
    if (!d && !cs.loading['finance-ops'] && !cs.error['finance-ops']) {
      cLoad('finance-ops', '/api/finance');
      return head + skeletonList('Loading finance operations…');
    }
    const status = cStatus('finance-ops', 'Finance Operations');
    if (status && !d) return head + status;
    let body = '';
    if (tab === 'invoices') body = table(['Invoice #', 'Type', 'Party', 'Amount', 'Due', 'Status'], (d.invoices || []).map((i) => '<tr><td><strong>' + esc(i.invoice_no) + '</strong></td><td>' + esc(i.invoice_type) + '</td><td>' + esc(i.party_name) + '</td><td>' + currency(i.amount_inr) + '</td><td>' + esc(fmt(i.due_date)) + '</td><td>' + badge(i.status) + '</td></tr>'));
    else if (tab === 'budgets') body = table(['Department', 'FY', 'Allocated', 'Spent', 'Status'], (d.budgets || []).map((b) => '<tr><td>' + esc(b.department_code) + '</td><td>' + esc(b.fiscal_year) + '</td><td>' + currency(b.allocated_inr) + '</td><td>' + currency(b.spent_inr) + '</td><td>' + badge(b.status) + '</td></tr>'));
    else body = table(['Vendor', 'Email', 'Category', 'Status'], (d.vendors || []).map((v) => '<tr><td><strong>' + esc(v.name) + '</strong></td><td>' + esc(v.contact_email || '—') + '</td><td>' + esc(v.category) + '</td><td>' + badge(v.status) + '</td></tr>'));
    return head + '<div class="ent-banner-info">Separation of duties enforced: Creator ≠ Reviewer ≠ Approver ≠ Payment Executor. Portal does not execute live bank transfers.</div><section class="card">' + cTabs('finance-ops', [['invoices', 'Invoices'], ['budgets', 'Budgets'], ['vendors', 'Vendors']]) + body + '</section>';
  }

  function renderCrm() {
    const d = cs.data.crm;
    const head = pageHead('Sales & International CRM', 'Manage Indian and international leads, pipeline stages, proposals, and client handovers.', '<button class="btn secondary small" data-cos-retry="crm">Refresh</button><button class="btn small" data-cos-modal="create-lead">Add lead</button>');
    if (!d && !cs.loading.crm && !cs.error.crm) { cLoad('crm', '/api/crm'); return head + skeletonList('Loading CRM pipeline…'); }
    const status = cStatus('crm', 'Sales & CRM');
    if (status && !d) return head + status;
    return head + '<section class="card">' + table(['Code', 'Company', 'Contact', 'Country', 'Est. Value', 'Stage'], (d.leads || []).map((l) => '<tr><td><strong>' + esc(l.lead_code) + '</strong></td><td>' + esc(l.company_name) + '</td><td>' + esc(l.contact_name) + '</td><td>' + esc(l.country) + '</td><td>' + currency(l.estimated_value_inr) + '</td><td>' + badge(l.stage) + '</td></tr>')) + '</section>';
  }

  function renderProductOps() {
    const d = cs.data['product-ops'];
    const tab = cs.tab['product-ops'] || 'products';
    const head = pageHead('Product & Releases', 'Product portfolio, roadmap features, sprint planning, and CTO-gated major releases.', '<button class="btn secondary small" data-cos-retry="product-ops">Refresh</button><button class="btn small" data-cos-modal="create-product">New product</button>');
    if (!d && !cs.loading['product-ops'] && !cs.error['product-ops']) { cLoad('product-ops', '/api/product'); return head + skeletonList('Loading product operations…'); }
    const status = cStatus('product-ops', 'Product Operations');
    if (status && !d) return head + status;
    let body = '';
    if (tab === 'products') body = table(['Code', 'Product', 'Owner', 'Status'], (d.products || []).map((p) => '<tr><td><strong>' + esc(p.code) + '</strong></td><td>' + esc(p.name) + '</td><td>' + esc(p.owner_email) + '</td><td>' + badge(p.status) + '</td></tr>'));
    else if (tab === 'features') body = table(['Feature', 'Priority', 'Sprint', 'Stage'], (d.features || []).map((f) => '<tr><td><strong>' + esc(f.title) + '</strong></td><td>' + badge(f.priority) + '</td><td>' + esc(f.target_sprint || '—') + '</td><td>' + badge(f.stage) + '</td></tr>'));
    else body = table(['Version', 'Type', 'Requested By', 'Status'], (d.releases || []).map((r) => '<tr><td><strong>' + esc(r.version_tag) + '</strong></td><td>' + esc(r.release_type) + '</td><td>' + esc(r.requested_by) + '</td><td>' + badge(r.status) + '</td></tr>'));
    return head + '<section class="card">' + cTabs('product-ops', [['products', 'Portfolio'], ['features', 'Features'], ['releases', 'Releases (CTO Gate)']]) + body + '</section>';
  }

  function renderSupport() {
    const d = cs.data.support;
    const head = pageHead('Customer Support', 'Client and internal support tickets with priority SLA tracking and escalation.', '<button class="btn secondary small" data-cos-retry="support">Refresh</button><button class="btn small" data-cos-modal="create-ticket">New ticket</button>');
    if (!d && !cs.loading.support && !cs.error.support) { cLoad('support', '/api/support'); return head + skeletonList('Loading support tickets…'); }
    const status = cStatus('support', 'Customer Support');
    if (status && !d) return head + status;
    return head + '<section class="card">' + table(['Ticket #', 'Source', 'Subject', 'Priority', 'SLA Due (IST)', 'Status'], (d.tickets || []).map((t) => '<tr><td><strong>' + esc(t.ticket_no) + '</strong></td><td>' + esc(t.source) + '</td><td>' + esc(t.subject) + '</td><td>' + badge(t.priority) + '</td><td>' + esc(t.sla_due_at ? sessionTime(t.sla_due_at) : '—') + '</td><td>' + badge(t.status) + '</td></tr>')) + '</section>';
  }

  Object.assign(renderers, {
    'org-master': renderOrgMaster,
    'finance-ops': renderFinanceOps,
    crm: renderCrm,
    'product-ops': renderProductOps,
    support: renderSupport,
  });

  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-cos-tab]');
    if (t) { const [k, v] = t.dataset.cosTab.split(':'); cs.tab[k] = v; render(k); return; }
    const rt = e.target.closest('[data-cos-retry]');
    if (rt) { const k = rt.dataset.cosRetry; delete cs.data[k]; delete cs.error[k]; render(k); return; }
    const m = e.target.closest('[data-cos-modal]');
    if (!m) return;
    const kind = m.dataset.cosModal;
    const done = async (key, url, payload) => { await cFetch(url, payload); delete cs.data[key]; hideModal(); toast('Saved'); render(key); };
    if (kind === 'create-invoice') {
      form('New invoice draft', opt('Type', 'invoiceType', [['payable', 'Payable'], ['receivable', 'Receivable']]) + field('Party name', 'partyName') + field('Amount (INR)', 'amountInr', '1000', 'number') + field('Due date', 'dueDate', date(15), 'date'), (d) => done('finance-ops', '/api/finance', { action: 'create-invoice', ...d, amountInr: Number(d.amountInr) }), 'Create draft', true);
    } else if (kind === 'create-lead') {
      form('Add CRM lead', field('Company name', 'companyName') + field('Contact name', 'contactName') + field('Email', 'contactEmail', '', 'email', false) + field('Country', 'country', 'India') + field('Est. value (INR)', 'estimatedValueInr', '0', 'number', false), (d) => done('crm', '/api/crm', { action: 'create', ...d, estimatedValueInr: Number(d.estimatedValueInr || 0) }), 'Add lead', true);
    } else if (kind === 'create-product') {
      form('New product', field('Product name', 'name') + area('Description', 'description'), (d) => done('product-ops', '/api/product', { action: 'create-product', ...d }), 'Create', true);
    } else if (kind === 'create-ticket') {
      form('New support ticket', opt('Source', 'source', [['client', 'Client'], ['internal', 'Internal']]) + field('Subject', 'subject') + opt('Priority', 'priority', ['Low', 'Medium', 'High', 'Urgent'], 'Medium') + area('Description', 'description'), (d) => done('support', '/api/support', { action: 'create', ...d }), 'Submit ticket', true);
    }
  });

  if (typeof ready !== 'undefined' && ready) renderNav();
})();
