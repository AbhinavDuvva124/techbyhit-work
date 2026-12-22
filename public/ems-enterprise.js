'use strict';
/**
 * TechbyHIT One EMS — Enterprise Modules Frontend Extension.
 * Uses existing shell, icons, esc(), badge(), apiFetch(), showModal(), hideModal(), toast(), renderNav().
 * Zero fake data, zero dead placeholder buttons. Fails cleanly with real API error messages.
 */
(function () {
  if (typeof renderers === 'undefined' || typeof permissions === 'undefined') return;

  const ENT_PAGES = [
    ['attendance-ops', 'Attendance Ops', 'clock', ['Admin', 'HR', 'Manager', 'Employee']],
    ['meetings', 'Meetings & Calendar', 'calendar', ['Admin', 'HR', 'Manager', 'Employee']],
    ['notifications-center', 'Notifications Center', 'bell', ['Admin', 'HR', 'Manager', 'Employee']],
    ['bugs', 'Bug Tracker', 'tasks', ['Admin', 'Manager', 'Employee', 'HR']],
    ['messages', 'Messaging', 'megaphone', ['Admin', 'HR', 'Manager', 'Employee']],
    ['notes', 'Personal Notepad', 'file', ['Admin', 'HR', 'Manager', 'Employee']],
    ['recruitment', 'Recruitment & Interns', 'users', ['Admin', 'HR', 'Manager']],
    ['performance', 'Performance & Goals', 'check', ['Admin', 'HR', 'Manager', 'Employee']],
    ['offboarding', 'Offboarding', 'users', ['Admin', 'HR', 'Manager', 'Employee']],
    ['mail', 'Corporate Mail', 'megaphone', ['Admin', 'HR']],
    ['marketing', 'Email Marketing', 'megaphone', ['Admin']],
    ['files', 'Private Files', 'folder', ['Admin', 'HR', 'Manager', 'Employee']],
  ];

  // Register pages, permissions, and navigation groups cleanly
  for (const [id, label, ic, roles] of ENT_PAGES) {
    if (!pages.some((p) => p[0] === id)) pages.push([id, label, ic]);
    for (const r of roles) {
      if (permissions[r] && !permissions[r].includes(id)) permissions[r].push(id);
    }
  }

  navGroups.splice(
    2,
    0,
    ['Collaboration', ['meetings', 'messages', 'notes', 'notifications-center']],
    ['Engineering', ['bugs']],
    ['Talent & People Ops', ['attendance-ops', 'recruitment', 'performance', 'offboarding']],
    ['Communications', ['mail', 'marketing', 'files']]
  );

  // Module runtime cache (no synthetic records!)
  const entState = {
    activeTab: {},
    loading: {},
    error: {},
    data: {},
    selectedConvId: null,
    convMessages: [],
    calMonth: new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }).slice(0, 7),
  };

  async function entFetch(url, body) {
    const opts = body
      ? { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
      : { credentials: 'same-origin', cache: 'no-store' };
    const r = await apiFetch(url, opts);
    let d;
    try { d = await r.json(); } catch { d = {}; }
    if (!r.ok) throw Error(d.error || 'Request failed (' + r.status + ')');
    return d;
  }

  async function entLoad(key, url) {
    if (entState.loading[key]) return;
    entState.loading[key] = true;
    entState.error[key] = '';
    try {
      entState.data[key] = await entFetch(url);
    } catch (e) {
      entState.error[key] = e.message || 'Service unavailable.';
      entState.data[key] = null;
    } finally {
      entState.loading[key] = false;
      if (page === key) render(key);
    }
  }

  function entStatusBlock(key, title) {
    if (entState.loading[key]) return skeletonList('Loading ' + title + '…');
    if (entState.error[key]) {
      return '<section class="card card-pad"><div class="ent-banner-warn"><strong>' + esc(title) + ' unavailable:</strong> ' + esc(entState.error[key]) + '</div><button class="btn secondary small" data-ent-retry="' + esc(key) + '">Retry</button></section>';
    }
    return '';
  }

  function entEmpty(title, desc) {
    return '<div class="card card-pad empty"><h3>' + esc(title) + '</h3><p class="muted" style="margin-top:8px">' + esc(desc) + '</p></div>';
  }

  function entRefreshBtn(key) {
    return '<button class="btn secondary small" data-ent-retry="' + esc(key) + '">Refresh</button>';
  }

  function entTabBar(key, tabs) {
    const cur = entState.activeTab[key] || tabs[0][0];
    return '<div class="ent-tabs" role="tablist">' + tabs.map(([id, label]) => '<button type="button" role="tab" class="ent-tab ' + (cur === id ? 'active' : '') + '" aria-selected="' + (cur === id) + '" data-ent-tab="' + esc(key) + ':' + esc(id) + '">' + esc(label) + '</button>').join('') + '</div>';
  }

  // ============================================================================
  // 1. ATTENDANCE OPS (Daily Summary, Shifts, Corrections, CSV/XLS Exports)
  // ============================================================================
  function renderAttendanceOps() {
    const tab = entState.activeTab['attendance-ops'] || 'summary';
    const d = entState.data['attendance-ops'];
    const head = pageHead(
      'Attendance Operations',
      'IST daily summaries, shift schedules, late/early/overtime calculations, and correction approvals.',
      entRefreshBtn('attendance-ops') +
        '<a class="btn secondary small" href="/api/attendance?view=export-csv&days=31" download>Export CSV</a>' +
        '<a class="btn secondary small" href="/api/attendance?view=export-xls&days=31" download>Export Excel</a>' +
        '<button class="btn small" data-ent-modal="request-correction">Request correction</button>'
    );
    if (!d && !entState.loading['attendance-ops'] && !entState.error['attendance-ops']) {
      Promise.all([
        entFetch('/api/attendance?view=summary&days=31').catch(() => ({ summaries: [], shift: null })),
        entFetch('/api/attendance?view=shifts').catch(() => ({ shifts: [] })),
        entFetch('/api/attendance?view=corrections').catch(() => ({ corrections: [] })),
      ]).then(([sum, shifts, corr]) => {
        entState.data['attendance-ops'] = { summaries: sum.summaries || [], shift: sum.shift, shifts: shifts.shifts || [], corrections: corr.corrections || [] };
        if (page === 'attendance-ops') render('attendance-ops');
      }).catch((e) => { entState.error['attendance-ops'] = e.message; if (page === 'attendance-ops') render('attendance-ops'); });
      entState.loading['attendance-ops'] = true;
      setTimeout(() => { entState.loading['attendance-ops'] = false; }, 12000);
      return head + skeletonList('Loading attendance operations…');
    }
    const status = entStatusBlock('attendance-ops', 'Attendance Operations');
    if (status && !d) return head + status;

    let body = '';
    if (tab === 'summary') {
      const rows = d.summaries || [];
      body = table(
        ['Employee', 'Date (IST)', 'First in', 'Last out', 'Net time', 'Break', 'Late', 'Overtime', 'Mode', 'Status'],
        rows.map((r) => '<tr><td><strong>' + esc(getName(r.employeeId)) + '</strong><br><small class="muted">' + esc(r.employeeId) + '</small></td><td>' + esc(fmt(r.date)) + '</td><td>' + esc(r.firstCheckInIst) + '</td><td>' + esc(r.lastCheckOutIst) + '</td><td>' + esc(Math.floor(r.netMinutes / 60) + 'h ' + String(r.netMinutes % 60).padStart(2, '0') + 'm') + '</td><td>' + esc(r.breakMinutes) + 'm</td><td>' + esc(r.lateMinutes) + 'm</td><td>' + esc(r.overtimeMinutes) + 'm</td><td>' + esc((r.workModes || []).join(' / ')) + '</td><td>' + badge(r.status) + '</td></tr>')
      );
    } else if (tab === 'corrections') {
      const rows = d.corrections || [];
      const canReview = ['Admin', 'HR'].includes(user.role);
      body = table(
        ['Employee', 'Date', 'Type', 'Reason', 'Status', 'Actions'],
        rows.map((c) => '<tr><td>' + esc(getName(c.employee_id)) + '</td><td>' + esc(fmt(c.correction_date)) + '</td><td>' + esc(c.request_type) + '</td><td>' + esc(c.reason) + '</td><td>' + badge(c.status) + '</td><td>' + (canReview && c.status === 'Pending' ? '<div class="button-group"><button class="btn small" data-ent-corr-decide="' + esc(c.id) + ':Approved">Approve</button><button class="btn danger small" data-ent-corr-decide="' + esc(c.id) + ':Rejected">Reject</button></div>' : '—') + '</td></tr>')
      );
    } else {
      const rows = d.shifts || [];
      const addBtn = ['Admin', 'HR'].includes(user.role) ? '<div style="padding:0 18px 14px"><button class="btn small" data-ent-modal="create-shift">Add shift</button></div>' : '';
      body = addBtn + table(
        ['Shift', 'Start (IST)', 'End (IST)', 'Grace (min)', 'Break (min)', 'Default'],
        rows.map((s) => '<tr><td><strong>' + esc(s.name) + '</strong></td><td>' + esc(String(s.start_time).slice(0, 5)) + '</td><td>' + esc(String(s.end_time).slice(0, 5)) + '</td><td>' + esc(s.grace_minutes) + '</td><td>' + esc(s.break_minutes) + '</td><td>' + (s.is_default ? badge('Active') : '—') + '</td></tr>')
      );
    }
    return head + '<div class="ent-banner-info">Attendance records never trigger automatic salary deductions. All calculations use <strong>Asia/Kolkata (IST)</strong>.</div><section class="card">' + entTabBar('attendance-ops', [['summary', 'Daily Summary'], ['corrections', 'Corrections'], ['shifts', 'Shifts']]) + body + '</section>';
  }

  // ============================================================================
  // 2. MEETINGS & CALENDAR (With RFC 5545 ICS Export)
  // ============================================================================
  function renderCalendarGrid(monthStr, meetings) {
    const [y, m] = monthStr.split('-').map(Number);
    const first = new Date(Date.UTC(y, m - 1, 1));
    const startDay = first.getUTCDay();
    const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const todayStr = today();
    const cells = [];
    for (let i = 0; i < startDay; i++) cells.push('<div class="ent-cal-cell muted-day"></div>');
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const pills = [];
      for (const h of state.holidays || []) if (h.date === iso) pills.push('<span class="ent-cal-pill holiday">' + esc(h.name) + '</span>');
      for (const mt of meetings || []) if ((mt.starts_at || '').slice(0, 10) === iso && mt.status !== 'Cancelled') pills.push('<span class="ent-cal-pill">' + esc(mt.title) + '</span>');
      for (const lv of state.leaves || []) if (lv.status === 'Approved' && lv.from <= iso && lv.to >= iso) pills.push('<span class="ent-cal-pill leave">' + esc(getName(lv.employee)) + ' · Leave</span>');
      cells.push('<div class="ent-cal-cell ' + (iso === todayStr ? 'today' : '') + '"><div class="ent-cal-num">' + d + '</div>' + pills.slice(0, 3).join('') + (pills.length > 3 ? '<small class="muted">+' + (pills.length - 3) + ' more</small>' : '') + '</div>');
    }
    return '<div class="ent-calendar-grid">' + ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((w) => '<div class="ent-cal-head">' + w + '</div>').join('') + cells.join('') + '</div>';
  }

  function renderMeetings() {
    const tab = entState.activeTab.meetings || 'list';
    const d = entState.data.meetings;
    const head = pageHead(
      'Meetings & Calendar',
      'Schedule meetings, confirm RSVPs, capture minutes of meeting, and export ICS calendars.',
      entRefreshBtn('meetings') + '<a class="btn secondary small" href="/api/meetings?view=ics" download>Export ICS</a><button class="btn small" data-ent-modal="create-meeting">Schedule meeting</button>'
    );
    if (!d && !entState.loading.meetings && !entState.error.meetings) {
      entLoad('meetings', '/api/meetings');
      return head + skeletonList('Loading meetings…');
    }
    const status = entStatusBlock('meetings', 'Meetings');
    if (status && !d) return head + status;
    const list = d.meetings || [];
    const content = tab === 'calendar'
      ? '<div class="card-head"><strong>' + esc(entState.calMonth) + '</strong><input type="month" id="ent-cal-month" value="' + esc(entState.calMonth) + '" aria-label="Select calendar month"></div>' + renderCalendarGrid(entState.calMonth, list)
      : table(
          ['Meeting', 'Date & Time (IST)', 'Location / Link', 'Visibility', 'Status', 'RSVP'],
          list.map((m) => '<tr><td><strong>' + esc(m.title) + '</strong><br><small class="muted">' + esc(m.agenda || '') + '</small></td><td>' + esc(sessionTime(m.starts_at)) + ' – ' + esc(sessionTime(m.ends_at)) + '</td><td>' + (m.meeting_link ? '<a href="' + esc(m.meeting_link) + '" target="_blank" rel="noopener noreferrer" class="btn ghost small">Join link</a>' : esc(m.location || '—')) + '</td><td>' + esc(m.visibility) + '</td><td>' + badge(m.status) + '</td><td><div class="button-group"><button class="btn secondary small" data-ent-rsvp="' + esc(m.id) + ':Accepted">Accept</button><button class="btn secondary small" data-ent-rsvp="' + esc(m.id) + ':Declined">Decline</button></div></td></tr>')
        );
    return head + '<section class="card">' + entTabBar('meetings', [['list', 'Meetings List'], ['calendar', 'Monthly Calendar']]) + content + '</section>';
  }

  // ============================================================================
  // 3. PERSISTENT PRIVATE NOTIFICATIONS CENTER
  // ============================================================================
  function renderNotificationsCenter() {
    const d = entState.data['notifications-center'];
    const head = pageHead(
      'Notifications Center',
      'Private, recipient-specific cross-device notifications and delivery preferences.',
      entRefreshBtn('notifications-center') + '<button class="btn secondary small" data-ent-notif-all>Mark all read</button><button class="btn small" data-ent-modal="notif-prefs">Preferences</button>'
    );
    if (!d && !entState.loading['notifications-center'] && !entState.error['notifications-center']) {
      entLoad('notifications-center', '/api/notifications');
      return head + skeletonList('Loading persistent notifications…');
    }
    const status = entStatusBlock('notifications-center', 'Notifications');
    if (status && !d) return head + status;
    const rows = d.notifications || [];
    return head + '<div class="notice">Unread notifications: <strong>' + esc(d.unreadCount || 0) + '</strong>. Synced across devices via PostgreSQL RLS.</div>' +
      '<section class="card">' + (rows.length ? '<div class="card-body activity-list">' + rows.map((n) => '<div class="activity-row"><span class="notification-dot" style="background:' + (n.read_at ? '#cbd5e1' : '#0868d8') + '"></span><div class="activity-main"><strong>' + esc(n.title) + '</strong><small>' + esc(n.body) + ' · ' + esc(sessionTime(n.created_at)) + '</small></div>' + (!n.read_at ? '<button class="btn secondary small" data-ent-notif-read="' + esc(n.id) + '">Mark read</button>' : badge('Read')) + '</div>').join('') + '</div>' : '<p class="empty">No persistent notifications yet.</p>') + '</section>';
  }

  // ============================================================================
  // 4. BUG TRACKER
  // ============================================================================
  function renderBugs() {
    const tab = entState.activeTab.bugs || 'list';
    const d = entState.data.bugs;
    const head = pageHead('Bug Tracker', 'Track internal engineering issues from Open through Verification and Closure.', entRefreshBtn('bugs') + '<button class="btn small" data-ent-modal="create-bug">Report bug</button>');
    if (!d && !entState.loading.bugs && !entState.error.bugs) {
      entLoad('bugs', '/api/bugs');
      return head + skeletonList('Loading bug tracker…');
    }
    const status = entStatusBlock('bugs', 'Bug Tracker');
    if (status && !d) return head + status;
    const rows = d.bugs || [];
    const sevClass = (s) => 'ent-severity-' + String(s || 'low').toLowerCase();
    let content;
    if (tab === 'kanban') {
      content = '<div class="card-body ent-kanban-bugs">' + ['Open', 'Assigned', 'In Progress', 'Fixed', 'Testing', 'Verified', 'Closed'].map((col) => {
        const items = rows.filter((b) => b.status === col);
        return '<section class="kanban-col"><div class="kanban-head"><span>' + esc(col) + '</span><span class="badge">' + items.length + '</span></div>' + (items.map((b) => '<article class="task-card"><div class="project-row-top"><span class="tag">' + esc(b.bug_code) + '</span><span class="badge ' + sevClass(b.severity) + '">' + esc(b.severity) + '</span></div><h3>' + esc(b.title) + '</h3><small>Dev: ' + esc(getName(b.developer_id)) + '</small><select aria-label="Status of ' + esc(b.title) + '" data-ent-bug-status="' + esc(b.id) + '">' + ['Open', 'Assigned', 'In Progress', 'Fixed', 'Testing', 'Verified', 'Closed', 'Reopened', 'Rejected'].map((st) => '<option ' + (st === b.status ? 'selected' : '') + '>' + st + '</option>').join('') + '</select></article>').join('') || '<p class="empty">Empty</p>') + '</section>';
      }).join('') + '</div>';
    } else {
      content = table(
        ['ID', 'Bug', 'Severity', 'Priority', 'Developer', 'Status'],
        rows.map((b) => '<tr><td><strong>' + esc(b.bug_code) + '</strong></td><td>' + esc(b.title) + '</td><td><span class="badge ' + sevClass(b.severity) + '">' + esc(b.severity) + '</span></td><td>' + badge(b.priority) + '</td><td>' + esc(getName(b.developer_id)) + '</td><td><select aria-label="Status of ' + esc(b.title) + '" data-ent-bug-status="' + esc(b.id) + '">' + ['Open', 'Assigned', 'In Progress', 'Fixed', 'Testing', 'Verified', 'Closed', 'Reopened', 'Rejected'].map((st) => '<option ' + (st === b.status ? 'selected' : '') + '>' + st + '</option>').join('') + '</select></td></tr>')
      );
    }
    return head + '<section class="card">' + entTabBar('bugs', [['list', 'List View'], ['kanban', 'Kanban Board']]) + content + '</section>';
  }

  // ============================================================================
  // 5. INTERNAL MESSAGING (Strict Participant-Only Privacy)
  // ============================================================================
  function renderMessages() {
    const d = entState.data.messages;
    const head = pageHead('Internal Messaging', 'Private direct messages, groups, department and project channels.', entRefreshBtn('messages') + '<button class="btn small" data-ent-modal="create-conv">New conversation</button>');
    if (!d && !entState.loading.messages && !entState.error.messages) {
      entLoad('messages', '/api/messages');
      return head + skeletonList('Loading conversations…');
    }
    const status = entStatusBlock('messages', 'Messaging');
    if (status && !d) return head + status;
    const convs = d.conversations || [];
    const active = convs.find((c) => c.id === entState.selectedConvId) || convs[0] || null;
    if (active && entState.selectedConvId !== active.id) {
      entState.selectedConvId = active.id;
      entFetch('/api/messages?conversationId=' + encodeURIComponent(active.id)).then((res) => { entState.convMessages = res.messages || []; if (page === 'messages') render('messages'); }).catch(() => {});
    }
    const listHtml = convs.length
      ? convs.map((c) => '<button class="ent-pane-item ' + (active && active.id === c.id ? 'active' : '') + '" data-ent-conv="' + esc(c.id) + '"><strong>' + esc(c.title || (c.kind + ' chat')) + '</strong><small>' + esc(c.kind) + ' · ' + esc(sessionTime(c.created_at)) + '</small></button>').join('')
      : '<p class="empty">No conversations yet.</p>';
    const mainHtml = active
      ? '<div class="ent-pane-head"><div><strong>' + esc(active.title || active.kind) + '</strong><br><small class="muted">Participant-only privacy enforced by PostgreSQL RLS</small></div></div>' +
        '<div class="ent-msg-stream">' + (entState.convMessages.length ? entState.convMessages.map((m) => '<div class="ent-msg-bubble ' + (m.sender_email === user.email ? 'mine' : '') + '"><small>' + esc(m.sender_email) + ' · ' + esc(sessionTime(m.created_at)) + '</small>' + esc(m.body) + '</div>').join('') : '<p class="empty">Start the conversation below.</p>') + '</div>' +
        '<form class="ent-composer" id="ent-msg-form"><input type="text" id="ent-msg-input" placeholder="Write a message…" maxlength="8000" required><button class="btn small" type="submit">Send</button></form>'
      : '<div class="empty">Select or create a conversation to message teammates.</div>';
    return head + '<div class="ent-banner-info">Conversations are strictly restricted to participants via RLS. Administrators cannot read private threads they are not members of.</div><div class="ent-split-pane"><aside class="ent-pane-list">' + listHtml + '</aside><section class="ent-pane-main">' + mainHtml + '</section></div>';
  }

  // ============================================================================
  // 6. PERSONAL NOTEPAD (Private By Default)
  // ============================================================================
  function renderNotes() {
    const d = entState.data.notes;
    const head = pageHead('Personal Notepad', 'Private personal notes, tags, checklists, and controlled colleague sharing.', entRefreshBtn('notes') + '<button class="btn small" data-ent-modal="create-note">New note</button>');
    if (!d && !entState.loading.notes && !entState.error.notes) {
      entLoad('notes', '/api/notes');
      return head + skeletonList('Loading private notes…');
    }
    const status = entStatusBlock('notes', 'Personal Notepad');
    if (status && !d) return head + status;
    const rows = (d.notes || []).filter((n) => !n.archived);
    return head + '<div class="ent-banner-info">All notes are strictly private to you unless you explicitly share them with a colleague.</div>' +
      (rows.length ? '<div class="ent-notes-grid">' + rows.map((n) => '<article class="card ent-note-card"><div class="project-row-top"><h3>' + esc(n.title) + '</h3>' + (n.pinned ? badge('Pinned') : '') + '</div><p>' + esc(n.content) + '</p><div class="ent-note-tags"><span class="ent-tag-pill">' + esc(n.category || 'General') + '</span>' + (n.tags || []).map((t) => '<span class="ent-tag-pill">#' + esc(t) + '</span>').join('') + '</div><div class="button-group" style="margin-top:8px"><button class="btn secondary small" data-ent-note-export="' + esc(n.id) + '">Export .md</button><button class="btn danger small" data-ent-note-del="' + esc(n.id) + '">Delete</button></div></article>').join('') + '</div>' : entEmpty('No notes yet', 'Create your first private note using the button above.'));
  }

  // ============================================================================
  // 7. RECRUITMENT & INTERNSHIPS
  // ============================================================================
  function renderRecruitment() {
    const tab = entState.activeTab.recruitment || 'openings';
    const d = entState.data.recruitment;
    const canEdit = ['Admin', 'HR'].includes(user.role);
    const head = pageHead(
      'Recruitment & Internships',
      'Track job openings, candidate evaluations, interviews, offers, and internship programs.',
      entRefreshBtn('recruitment') + (canEdit ? '<button class="btn secondary small" data-ent-modal="create-opening">New opening</button><button class="btn small" data-ent-modal="add-candidate">Add candidate</button>' : '')
    );
    if (!d && !entState.loading.recruitment && !entState.error.recruitment) {
      entLoad('recruitment', '/api/recruitment');
      return head + skeletonList('Loading recruitment pipeline…');
    }
    const status = entStatusBlock('recruitment', 'Recruitment');
    if (status && !d) return head + status;
    let body = '';
    if (tab === 'openings') {
      body = table(['Opening', 'Department', 'Type', 'Positions', 'Location', 'Status'], (d.openings || []).map((o) => '<tr><td><strong>' + esc(o.title) + '</strong></td><td>' + esc(o.department) + '</td><td>' + esc(o.employment_type) + '</td><td>' + esc(o.openings_count) + '</td><td>' + esc(o.location) + '</td><td>' + badge(o.status) + '</td></tr>'));
    } else if (tab === 'candidates') {
      body = table(['Candidate', 'Email', 'Source', 'Score', 'Stage'], (d.candidates || []).map((c) => '<tr><td><strong>' + esc(c.full_name) + '</strong></td><td>' + esc(c.email) + '</td><td>' + esc(c.source) + '</td><td>' + esc(c.evaluation_score ?? '—') + '</td><td>' + badge(c.stage) + '</td></tr>'));
    } else {
      body = table(['Intern', 'Program', 'Mentor', 'Duration', 'Status'], (d.internships || []).map((i) => '<tr><td><strong>' + esc(i.intern_name) + '</strong><br><small class="muted">' + esc(i.intern_email) + '</small></td><td>' + esc(i.program) + '</td><td>' + esc(getName(i.mentor_id)) + '</td><td>' + esc(fmt(i.start_date)) + ' – ' + esc(fmt(i.end_date)) + '</td><td>' + badge(i.status) + '</td></tr>'));
    }
    return head + '<section class="card">' + entTabBar('recruitment', [['openings', 'Job Openings'], ['candidates', 'Candidates'], ['internships', 'Internships']]) + body + '</section>';
  }

  // ============================================================================
  // 8. PERFORMANCE & GOALS
  // ============================================================================
  function renderPerformance() {
    const tab = entState.activeTab.performance || 'goals';
    const d = entState.data.performance;
    const head = pageHead('Performance & Goals', 'Track KPIs, periodic reviews, recognition, and documented improvement plans.', entRefreshBtn('performance') + '<button class="btn small" data-ent-modal="create-goal">Add goal</button>');
    if (!d && !entState.loading.performance && !entState.error.performance) {
      entLoad('performance', '/api/performance');
      return head + skeletonList('Loading performance records…');
    }
    const status = entStatusBlock('performance', 'Performance');
    if (status && !d) return head + status;
    let body = '';
    if (tab === 'goals') body = table(['Employee', 'Goal', 'KPI / Target', 'Progress', 'Status'], (d.goals || []).map((g) => '<tr><td>' + esc(getName(g.employee_id)) + '</td><td><strong>' + esc(g.title) + '</strong></td><td>' + esc(g.kpi_metric || '—') + ' · ' + esc(g.target_value || '—') + '</td><td>' + esc(g.current_progress) + '%</td><td>' + badge(g.status) + '</td></tr>'));
    else if (tab === 'reviews') body = table(['Employee', 'Cycle', 'Period', 'Rating', 'Status'], (d.reviews || []).map((r) => '<tr><td>' + esc(getName(r.employee_id)) + '</td><td>' + esc(r.review_cycle) + '</td><td>' + esc(r.period_label) + '</td><td>' + esc(r.rating ?? '—') + '</td><td>' + badge(r.status) + '</td></tr>'));
    else if (tab === 'warnings') body = table(['Employee', 'Subject', 'Severity', 'Appeal', 'Status'], (d.warnings || []).map((w) => '<tr><td>' + esc(getName(w.employee_id)) + '</td><td><strong>' + esc(w.subject) + '</strong></td><td>' + badge(w.severity) + '</td><td>' + (w.appeal_requested ? 'Yes' : 'No') + '</td><td>' + badge(w.resolution_status) + '</td></tr>'));
    else body = table(['Employee', 'Badge', 'Message', 'Given by'], (d.recognitions || []).map((r) => '<tr><td>' + esc(getName(r.employee_id)) + '</td><td><strong>' + esc(r.badge_title) + '</strong></td><td>' + esc(r.message) + '</td><td>' + esc(r.given_by_email) + '</td></tr>'));
    return head + '<div class="ent-banner-info">Performance ratings never trigger automatic salary deductions or account deactivation. All formal actions require human review.</div><section class="card">' + entTabBar('performance', [['goals', 'Goals & KPIs'], ['reviews', 'Reviews'], ['recognitions', 'Recognition'], ['warnings', 'Warnings & Appeals']]) + body + '</section>';
  }

  // ============================================================================
  // 9. OFFBOARDING
  // ============================================================================
  function renderOffboarding() {
    const d = entState.data.offboarding;
    const head = pageHead('Offboarding', 'Manage resignation requests, notice periods, clearances, and archival workflows.', entRefreshBtn('offboarding') + '<button class="btn small" data-ent-modal="submit-resignation">Submit resignation</button>');
    if (!d && !entState.loading.offboarding && !entState.error.offboarding) {
      entLoad('offboarding', '/api/offboarding');
      return head + skeletonList('Loading offboarding…');
    }
    const status = entStatusBlock('offboarding', 'Offboarding');
    if (status && !d) return head + status;
    return head + '<section class="card">' + table(
      ['Employee', 'Submitted', 'Last Working Day', 'Notice (days)', 'Reason', 'Status'],
      (d.resignations || []).map((r) => '<tr><td>' + esc(getName(r.employee_id)) + '</td><td>' + esc(fmt(r.resignation_date)) + '</td><td>' + esc(fmt(r.last_working_date)) + '</td><td>' + esc(r.notice_days) + '</td><td>' + esc(r.reason) + '</td><td>' + badge(r.status) + '</td></tr>')
    ) + '</section>';
  }

  // ============================================================================
  // 10. CORPORATE MAIL SENDER
  // ============================================================================
  function renderMail() {
    const d = entState.data.mail;
    const head = pageHead('Corporate Mail Sender', 'Send authorized corporate emails using verified TechbyHIT sender identities.', entRefreshBtn('mail') + '<button class="btn small" data-ent-modal="compose-mail">Compose email</button>');
    if (!d && !entState.loading.mail && !entState.error.mail) {
      entLoad('mail', '/api/mail');
      return head + skeletonList('Loading mail sender…');
    }
    const status = entStatusBlock('mail', 'Corporate Mail');
    if (status && !d) return head + status;
    const banner = !d.providerConfigured || d.testMode
      ? '<div class="ent-banner-warn"><strong>External email delivery is blocked in this environment.</strong> ' + (!d.providerConfigured ? 'Configure an authorized provider key (SPF/DKIM/DMARC verified) before sending.' : 'Staging test mode prevents real external emails.') + ' You may save drafts safely.</div>'
      : '<div class="ent-banner-info">Authorized senders: ' + esc((d.allowedSenders || []).join(', ')) + '</div>';
    return head + banner + '<section class="card">' + table(['From', 'To', 'Subject', 'Status', 'Created'], (d.messages || []).map((m) => '<tr><td>' + esc(m.sender_address) + '</td><td>' + esc((m.to_addresses || []).join(', ')) + '</td><td><strong>' + esc(m.subject) + '</strong></td><td>' + badge(m.status) + '</td><td>' + esc(sessionTime(m.created_at)) + '</td></tr>')) + '</section>';
  }

  // ============================================================================
  // 11. EMAIL MARKETING (Admin Only — Consent & Suppression Gated)
  // ============================================================================
  function renderMarketing() {
    const d = entState.data.marketing;
    const tab = entState.activeTab.marketing || 'campaigns';
    const head = pageHead('Email Marketing', 'Consent-tracked contact lists, suppressions, and approval-gated campaigns.', entRefreshBtn('marketing'));
    if (!d && !entState.loading.marketing && !entState.error.marketing) {
      entLoad('marketing', '/api/marketing');
      return head + skeletonList('Loading marketing…');
    }
    const status = entStatusBlock('marketing', 'Email Marketing');
    if (status && !d) return head + status;
    const banner = !d.deliveryAllowed ? '<div class="ent-banner-warn"><strong>Bulk campaign delivery is disabled.</strong> Production approval, verified sender credentials, and explicit opt-in consent are required.</div>' : '';
    let body = '';
    if (tab === 'campaigns') body = table(['Campaign', 'Sender', 'Subject', 'Recipients', 'Delivered', 'Status'], (d.campaigns || []).map((c) => '<tr><td><strong>' + esc(c.name) + '</strong></td><td>' + esc(c.sender_address) + '</td><td>' + esc(c.subject) + '</td><td>' + esc(c.recipient_count) + '</td><td>' + esc(c.delivered_count) + '</td><td>' + badge(c.status) + '</td></tr>'));
    else if (tab === 'contacts') body = table(['Email', 'Name', 'Segment', 'Consent Source', 'Status'], (d.contacts || []).map((c) => '<tr><td>' + esc(c.email) + '</td><td>' + esc(c.full_name || '—') + '</td><td>' + esc(c.segment) + '</td><td>' + esc(c.consent_source) + '</td><td>' + badge(c.unsubscribed_at ? 'Unsubscribed' : c.consented ? 'Active' : 'No consent') + '</td></tr>'));
    else body = table(['Email', 'Reason', 'Added'], (d.suppressions || []).map((s) => '<tr><td>' + esc(s.email) + '</td><td>' + esc(s.reason) + '</td><td>' + esc(sessionTime(s.created_at)) + '</td></tr>'));
    return head + banner + '<section class="card">' + entTabBar('marketing', [['campaigns', 'Campaigns'], ['contacts', 'Opt-in Contacts'], ['suppressions', 'Suppressions']]) + body + '</section>';
  }

  // ============================================================================
  // 12. PRIVATE ATTACHMENTS
  // ============================================================================
  function renderFiles() {
    const d = entState.data.files;
    const head = pageHead('Private Attachments', 'Secure private file metadata in the dedicated attachments bucket (separate from backups).', entRefreshBtn('files'));
    if (!d && !entState.loading.files && !entState.error.files) {
      entLoad('files', '/api/files');
      return head + skeletonList('Loading attachments…');
    }
    const status = entStatusBlock('files', 'Private Files');
    if (status && !d) return head + status;
    return head + '<div class="ent-banner-info">Allowed types: PDF, PNG, JPEG, WebP, TXT, CSV, DOCX, XLSX, PPTX (max 10 MB). Private bucket <code>techbyhit-ems-private-files</code> is never public.</div><section class="card">' + table(['File', 'Module', 'Size', 'Uploaded By', 'Date', 'Action'], (d.files || []).map((f) => '<tr><td><strong>' + esc(f.file_name) + '</strong></td><td>' + esc(f.module) + '</td><td>' + esc(backupSize(f.size_bytes)) + '</td><td>' + esc(f.uploaded_by_email) + '</td><td>' + esc(sessionTime(f.created_at)) + '</td><td><button class="btn secondary small" data-ent-file-dl="' + esc(f.id) + '">Signed download</button></td></tr>')) + '</section>';
  }

  // Register all enterprise renderers
  Object.assign(renderers, {
    'attendance-ops': renderAttendanceOps,
    meetings: renderMeetings,
    'notifications-center': renderNotificationsCenter,
    bugs: renderBugs,
    messages: renderMessages,
    notes: renderNotes,
    recruitment: renderRecruitment,
    performance: renderPerformance,
    offboarding: renderOffboarding,
    mail: renderMail,
    marketing: renderMarketing,
    files: renderFiles,
  });

  // Modal openers for creating records
  function openEntModal(kind) {
    const submitAndRefresh = async (key, url, payload) => {
      await entFetch(url, payload);
      delete entState.data[key];
      hideModal();
      toast('Saved successfully');
      render(key);
    };

    if (kind === 'request-correction') {
      form('Request attendance correction',
        field('Date', 'correctionDate', today(), 'date') +
        opt('Request type', 'requestType', [['missing_checkout', 'Missing check-out'], ['time_correction', 'Time correction'], ['mode_change', 'Work mode change'], ['missed_checkin', 'Missed check-in']]) +
        opt('Requested mode', 'requestedMode', ['Office', 'Remote', 'Hybrid']) +
        area('Reason', 'reason'),
        (d) => submitAndRefresh('attendance-ops', '/api/attendance', { action: 'request-correction', ...d }), 'Submit request', true);
    } else if (kind === 'create-shift') {
      form('Add shift',
        field('Shift name', 'name') +
        field('Start time (HH:MM IST)', 'startTime', '09:30') +
        field('End time (HH:MM IST)', 'endTime', '18:30') +
        field('Grace minutes', 'graceMinutes', '15', 'number') +
        field('Break minutes', 'breakMinutes', '60', 'number'),
        (d) => submitAndRefresh('attendance-ops', '/api/attendance', { action: 'create-shift', ...d, graceMinutes: Number(d.graceMinutes), breakMinutes: Number(d.breakMinutes) }), 'Create shift', true);
    } else if (kind === 'create-meeting') {
      form('Schedule meeting',
        field('Title', 'title') +
        area('Agenda', 'agenda') +
        field('Start (ISO e.g. 2026-12-23T10:00+05:30)', 'startsAt', today() + 'T10:00+05:30') +
        field('End (ISO e.g. 2026-12-23T11:00+05:30)', 'endsAt', today() + 'T11:00+05:30') +
        field('Meeting link (optional)', 'meetingLink', '', 'url', false) +
        field('Location (optional)', 'location', '', 'text', false) +
        opt('Visibility', 'visibility', ['Participants', 'Team', 'Company']),
        (d) => submitAndRefresh('meetings', '/api/meetings', { action: 'create', ...d }), 'Schedule', true);
    } else if (kind === 'create-bug') {
      form('Report bug',
        field('Title', 'title') +
        opt('Severity', 'severity', ['Low', 'Medium', 'High', 'Critical'], 'Medium') +
        opt('Priority', 'priority', ['Low', 'Medium', 'High', 'Urgent'], 'Medium') +
        area('Description & reproduction steps', 'description'),
        (d) => submitAndRefresh('bugs', '/api/bugs', { action: 'create', ...d, reproductionSteps: d.description }), 'Report bug', true);
    } else if (kind === 'create-conv') {
      form('New conversation',
        opt('Type', 'kind', ['direct', 'group', 'department', 'project'], 'direct') +
        field('Title (for groups/channels)', 'title', '', 'text', false) +
        field('Member emails (comma-separated)', 'members'),
        (d) => submitAndRefresh('messages', '/api/messages', { action: 'create-conversation', kind: d.kind, title: d.title, members: d.members.split(',').map((s) => s.trim()).filter(Boolean) }), 'Create', true);
    } else if (kind === 'create-note') {
      form('New private note',
        field('Title', 'title') +
        field('Category', 'category', 'General') +
        field('Tags (comma-separated)', 'tags', '', 'text', false) +
        area('Note content', 'content'),
        (d) => submitAndRefresh('notes', '/api/notes', { action: 'create', title: d.title, category: d.category, content: d.content, tags: d.tags ? d.tags.split(',').map((s) => s.trim()).filter(Boolean) : [] }), 'Save note', true);
    } else if (kind === 'create-opening') {
      form('New job opening',
        field('Title', 'title') + field('Department', 'department') +
        opt('Type', 'employmentType', ['Full-time', 'Part-time', 'Contract', 'Intern']) +
        field('Location', 'location', 'Remote / Hybrid') +
        field('Openings count', 'openingsCount', '1', 'number'),
        (d) => submitAndRefresh('recruitment', '/api/recruitment', { action: 'create-opening', ...d, openingsCount: Number(d.openingsCount) }), 'Create opening', true);
    } else if (kind === 'add-candidate') {
      form('Add candidate',
        field('Full name', 'fullName') + field('Email', 'email', '', 'email') +
        field('Phone', 'phone', '', 'text', false) + field('Source', 'source', 'Direct'),
        (d) => submitAndRefresh('recruitment', '/api/recruitment', { action: 'add-candidate', ...d }), 'Add candidate', true);
    } else if (kind === 'create-goal') {
      form('Add goal / KPI',
        field('Goal title', 'title') + field('KPI metric', 'kpiMetric', '', 'text', false) +
        field('Target value', 'targetValue', '', 'text', false) + field('Due date', 'dueDate', today(), 'date'),
        (d) => submitAndRefresh('performance', '/api/performance', { action: 'create-goal', ...d }), 'Save goal', true);
    } else if (kind === 'submit-resignation') {
      form('Submit resignation request',
        field('Proposed last working date', 'lastWorkingDate', date(30), 'date') +
        field('Notice days', 'noticeDays', '30', 'number') +
        area('Reason', 'reason'),
        (d) => submitAndRefresh('offboarding', '/api/offboarding', { action: 'submit', ...d, noticeDays: Number(d.noticeDays) }), 'Submit request', true);
    } else if (kind === 'compose-mail') {
      const senders = (entState.data.mail?.allowedSenders) || [];
      form('Compose corporate email',
        opt('Sender identity', 'senderAddress', senders) +
        field('To (comma-separated)', 'to') +
        field('Subject', 'subject') +
        area('Message body', 'bodyText'),
        (d) => submitAndRefresh('mail', '/api/mail', { action: 'save-draft', senderAddress: d.senderAddress, to: d.to.split(',').map((s) => s.trim()).filter(Boolean), subject: d.subject, bodyText: d.bodyText }), 'Save draft', true);
    } else if (kind === 'notif-prefs') {
      const p = entState.data['notifications-center']?.preferences || {};
      form('Notification preferences',
        opt('In-app notifications', 'inAppEnabled', [['true', 'Enabled'], ['false', 'Disabled']], String(p.in_app_enabled !== false)) +
        opt('Email alerts', 'emailEnabled', [['false', 'Disabled'], ['true', 'Enabled']], String(p.email_enabled === true)),
        (d) => submitAndRefresh('notifications-center', '/api/notifications', { action: 'update-preferences', inAppEnabled: d.inAppEnabled === 'true', emailEnabled: d.emailEnabled === 'true' }), 'Save preferences', true);
    }
  }

  // Wire delegated events safely
  document.addEventListener('click', async (e) => {
    const tabBtn = e.target.closest('[data-ent-tab]');
    if (tabBtn) { const [k, t] = tabBtn.dataset.entTab.split(':'); entState.activeTab[k] = t; render(k); return; }
    const retry = e.target.closest('[data-ent-retry]');
    if (retry) { const k = retry.dataset.entRetry; delete entState.data[k]; delete entState.error[k]; render(k); return; }
    const modal = e.target.closest('[data-ent-modal]');
    if (modal) { openEntModal(modal.dataset.entModal); return; }
    const conv = e.target.closest('[data-ent-conv]');
    if (conv) {
      entState.selectedConvId = conv.dataset.entConv;
      try { const res = await entFetch('/api/messages?conversationId=' + encodeURIComponent(entState.selectedConvId)); entState.convMessages = res.messages || []; } catch (err) { toast(err.message); }
      render('messages'); return;
    }
    const rsvp = e.target.closest('[data-ent-rsvp]');
    if (rsvp) {
      const [meetingId, val] = rsvp.dataset.entRsvp.split(':');
      try { await entFetch('/api/meetings', { action: 'rsvp', meetingId, rsvp: val }); toast('RSVP updated'); } catch (err) { toast(err.message); }
      return;
    }
    const corrDec = e.target.closest('[data-ent-corr-decide]');
    if (corrDec) {
      const [id, decision] = corrDec.dataset.entCorrDecide.split(':');
      try { await entFetch('/api/attendance', { action: 'review-correction', id, decision }); delete entState.data['attendance-ops']; toast('Decision saved'); render('attendance-ops'); } catch (err) { toast(err.message); }
      return;
    }
    const nr = e.target.closest('[data-ent-notif-read]');
    if (nr) {
      try { await entFetch('/api/notifications', { action: 'mark-read', id: nr.dataset.entNotifRead }); delete entState.data['notifications-center']; render('notifications-center'); } catch (err) { toast(err.message); }
      return;
    }
    if (e.target.closest('[data-ent-notif-all]')) {
      try { await entFetch('/api/notifications', { action: 'mark-all-read' }); delete entState.data['notifications-center']; toast('All marked read'); render('notifications-center'); } catch (err) { toast(err.message); }
      return;
    }
    const noteExp = e.target.closest('[data-ent-note-export]');
    if (noteExp) {
      const n = (entState.data.notes?.notes || []).find((x) => x.id === noteExp.dataset.entNoteExport);
      if (n) download(String(n.title).replace(/[^a-zA-Z0-9_-]/g, '_') + '.md', '# ' + n.title + '\n\n' + n.content, 'text/markdown');
      return;
    }
    const noteDel = e.target.closest('[data-ent-note-del]');
    if (noteDel) {
      try { await entFetch('/api/notes', { action: 'delete', id: noteDel.dataset.entNoteDel }); delete entState.data.notes; toast('Note deleted'); render('notes'); } catch (err) { toast(err.message); }
      return;
    }
    const fileDl = e.target.closest('[data-ent-file-dl]');
    if (fileDl) {
      try { const res = await entFetch('/api/files?download=' + encodeURIComponent(fileDl.dataset.entFileDl)); if (res.signedURL) window.open(res.signedURL, '_blank', 'noopener'); else toast('Signed URL unavailable'); } catch (err) { toast(err.message); }
    }
  });

  document.addEventListener('change', async (e) => {
    if (e.target.id === 'ent-cal-month') { entState.calMonth = e.target.value; render('meetings'); return; }
    if (e.target.dataset.entBugStatus) {
      try { await entFetch('/api/bugs', { action: 'transition', id: e.target.dataset.entBugStatus, status: e.target.value }); toast('Bug status updated'); delete entState.data.bugs; render('bugs'); } catch (err) { toast(err.message); }
    }
  });

  document.addEventListener('submit', async (e) => {
    if (e.target.id === 'ent-msg-form') {
      e.preventDefault();
      const input = $('#ent-msg-input');
      const text = input?.value.trim();
      if (!text || !entState.selectedConvId) return;
      input.value = '';
      try {
        await entFetch('/api/messages', { action: 'send', conversationId: entState.selectedConvId, body: text });
        const res = await entFetch('/api/messages?conversationId=' + encodeURIComponent(entState.selectedConvId));
        entState.convMessages = res.messages || [];
        render('messages');
      } catch (err) { toast(err.message); }
    }
  });

  // Re-render nav once loaded if user session is already active
  if (typeof ready !== 'undefined' && ready) renderNav();
})();
