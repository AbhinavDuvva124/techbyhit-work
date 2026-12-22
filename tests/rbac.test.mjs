import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { registerHooks } from 'node:module';
registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith('.') && !/\.[a-z]+$/i.test(spec)) return next(spec + '.ts', ctx);
    return next(spec, ctx);
  },
});

const {
  ALL_PERMISSIONS,
  ALL_SCOPES,
  ALL_ROLES,
  LEADERSHIP_DIRECTORY,
  PROTECTED_RECORD_TYPES,
  evaluatePermission,
  checkSeparationOfDuties,
  resolveApprovalChain,
  isProtectedRecordType,
  isSelfApprovalBlocked,
} = await import('../lib/rbac.ts');

test('complete RBAC taxonomy defines 14 roles, 22 permissions, 8 scopes and 13 protected types', () => {
  assert.equal(ALL_ROLES.length, 14);
  assert.equal(ALL_PERMISSIONS.length, 22);
  assert.equal(ALL_SCOPES.length, 8);
  assert.equal(PROTECTED_RECORD_TYPES.length, 13);
  const financeAlias = LEADERSHIP_DIRECTORY.find((l) => l.alias === 'finance@techbyhit.com');
  assert.equal(financeAlias.name, 'Raju');
  assert.equal(financeAlias.aliasVerified, false);
});

test('explicit deny override always beats role grants and temporary allow grants', () => {
  const res = evaluatePermission({
    roles: ['ceo', 'general_manager'],
    module: 'projects',
    permission: 'export',
    overrides: [{ module: 'projects', permission: 'export', scope: 'company', effect: 'deny' }],
    temporaryGrants: [{ module: 'projects', permission: 'export', scope: 'company', effect: 'allow', expiresAt: '2099-01-01T00:00:00Z' }],
  });
  assert.equal(res.allowed, false);
  assert.equal(res.scope, 'none');
  assert.match(res.reason, /explicit restriction/i);
});

test('expired temporary grants and overrides are automatically ignored', () => {
  const res = evaluatePermission({
    roles: ['intern'],
    module: 'reports',
    permission: 'export',
    temporaryGrants: [{ module: 'reports', permission: 'export', scope: 'department', effect: 'allow', expiresAt: '2020-01-01T00:00:00Z' }],
    nowMs: Date.parse('2026-12-22T00:00:00Z'),
  });
  assert.equal(res.allowed, false);

  const active = evaluatePermission({
    roles: ['intern'],
    module: 'reports',
    permission: 'export',
    temporaryGrants: [{ module: 'reports', permission: 'export', scope: 'department', effect: 'allow', expiresAt: '2030-01-01T00:00:00Z' }],
    nowMs: Date.parse('2026-12-22T00:00:00Z'),
  });
  assert.equal(active.allowed, true);
  assert.equal(active.scope, 'department');
});

test('executives never inherit System Admin privileges, private messages, or auth secrets', () => {
  for (const role of ['ceo', 'coo', 'cto', 'general_manager']) {
    assert.equal(evaluatePermission({ roles: [role], module: 'access_control', permission: 'suspend' }).allowed, false);
    assert.equal(evaluatePermission({ roles: [role], module: 'access_control', permission: 'permanent_delete' }).allowed, false);
    assert.equal(evaluatePermission({ roles: [role], module: 'private_messages', permission: 'view' }).allowed, false);
    assert.equal(evaluatePermission({ roles: [role], module: 'auth_secrets', permission: 'view' }).allowed, false);
  }
  assert.equal(evaluatePermission({ roles: ['system_admin'], module: 'private_messages', permission: 'view' }).allowed, false);
  assert.equal(evaluatePermission({ roles: ['system_admin'], module: 'auth_secrets', permission: 'view' }).allowed, false);
  assert.equal(evaluatePermission({ roles: ['system_admin'], module: 'access_control', permission: 'manage' }).allowed, true);
});

test('Finance and HR confidentiality isolation and separation of duties are enforced', () => {
  assert.equal(evaluatePermission({ roles: ['finance_manager'], module: 'hr_confidential', permission: 'view' }).allowed, false);
  assert.equal(evaluatePermission({ roles: ['hr_manager'], module: 'finance_restricted', permission: 'view' }).allowed, false);
  assert.equal(evaluatePermission({ roles: ['hr_manager'], module: 'payroll', permission: 'view' }).allowed, false);

  assert.equal(checkSeparationOfDuties({ creatorEmail: 'a@techbyhit.com', reviewerEmail: 'a@techbyhit.com' }).ok, false);
  assert.equal(checkSeparationOfDuties({ creatorEmail: 'a@techbyhit.com', reviewerEmail: 'b@techbyhit.com', approverEmail: 'b@techbyhit.com' }).ok, false);
  assert.equal(checkSeparationOfDuties({ creatorEmail: 'a@techbyhit.com', reviewerEmail: 'b@techbyhit.com', approverEmail: 'c@techbyhit.com', executorEmail: 'c@techbyhit.com' }).ok, false);
  assert.equal(checkSeparationOfDuties({ creatorEmail: 'a@techbyhit.com', reviewerEmail: 'b@techbyhit.com', approverEmail: 'c@techbyhit.com', executorEmail: 'd@techbyhit.com' }).ok, true);
});

test('multi-level approval routing, self-approval block, and protected deletion guards work', () => {
  assert.deepEqual(resolveApprovalChain('leave'), ['reporting_manager', 'hr_manager']);
  assert.deepEqual(resolveApprovalChain('extended_leave'), ['reporting_manager', 'general_manager', 'hr_manager']);
  assert.deepEqual(resolveApprovalChain('technical_project'), ['product_manager', 'general_manager', 'cto']);
  assert.deepEqual(resolveApprovalChain('marketing_campaign'), ['marketing_manager', 'general_manager', 'coo']);
  assert.deepEqual(resolveApprovalChain('expense', 10000), ['reporting_manager', 'finance_manager', 'authorized_approver']);
  assert.deepEqual(resolveApprovalChain('expense', 75000), ['finance_manager', 'coo', 'ceo']);
  assert.deepEqual(resolveApprovalChain('permission_change'), ['reporting_manager', 'system_admin']);
  assert.equal(isSelfApprovalBlocked('user@techbyhit.com', 'USER@techbyhit.com'), true);
  assert.equal(isProtectedRecordType('security_log'), true);
  assert.equal(isProtectedRecordType('payroll_record'), true);
  assert.equal(isProtectedRecordType('temporary_draft'), false);
});

test('Access Control UI extension restricts dashboard strictly to Admin and renders all modules cleanly', async () => {
  const { initial, visible, attendanceEmployeeId } = await import('../lib/workspace-policy.ts');
  const baseSource = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const entSource = readFileSync(new URL('../public/ems-enterprise.js', import.meta.url), 'utf8');
  const rbacSource = readFileSync(new URL('../public/ems-rbac.js', import.meta.url), 'utf8');
  const program = baseSource.slice(0, baseSource.indexOf("document.addEventListener('click',e=>{const b=e.target.closest('[data-page]"));

  const context = vm.createContext({
    document: { querySelectorAll: () => [], querySelector: () => ({ innerHTML: '' }), addEventListener: () => {} },
    structuredClone,
    console,
    setTimeout,
    clearTimeout,
    Promise,
  });
  vm.runInContext(program, context);
  vm.runInContext(entSource, context);
  vm.runInContext(rbacSource, context);

  const st = initial();
  st.employees = [{ id: 'E1', name: 'Emp', status: 'Active', department: 'Engineering', email: 'emp@example.test', role: 'Engineer', joined: '2026-12-22' }];
  const load = (role) => {
    const m = { role, employee_id: role === 'Admin' ? '' : 'E1', email: 'test@example.test', user_id: 't' };
    context.payload = { state: visible(st, m), revision: 0, user: { role, employeeId: m.employee_id, attendanceEmployeeId: attendanceEmployeeId(st, m), name: role, email: m.email } };
    vm.runInContext('applyRemote(payload)', context);
  };

  load('Employee');
  assert.equal(vm.runInContext("allowed('access-control')", context), false);
  assert.equal(vm.runInContext("allowed('departments')", context), true);
  assert.equal(vm.runInContext("allowed('approvals')", context), true);

  load('HR');
  assert.equal(vm.runInContext("allowed('access-control')", context), false);

  load('Admin');
  assert.equal(vm.runInContext("allowed('access-control')", context), true);
  for (const id of ['access-control', 'departments', 'approvals', 'recycle-bin', 'email-permissions']) {
    const html = vm.runInContext(`renderers[${JSON.stringify(id)}]()`, context);
    assert.match(html, /<h1>/);
  }
});
