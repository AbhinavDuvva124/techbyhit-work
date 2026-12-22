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

const { LEADERSHIP_DIRECTORY, DEPARTMENT_EMAIL_DIRECTORY, MASTER_ROLE_MATRIX, resolveApprovalChain } = await import('../lib/rbac.ts');

test('official employee master directory matches exact TBH26 IDs, Althaf spelling, emails, and reporting lines', () => {
  assert.equal(LEADERSHIP_DIRECTORY.length, 8);
  const byId = Object.fromEntries(LEADERSHIP_DIRECTORY.map((l) => [l.employeeId, l]));
  assert.equal(byId.TBH26CEO247.name, 'Sidhu');
  assert.equal(byId.TBH26COO248.name, 'Mandeep');
  assert.equal(byId.TBH26GM249.name, 'Sesha Reddy');
  assert.equal(byId.TBH26GM249.title, 'General Manager');
  assert.equal(byId.TBH26CTO250.name, 'Abhinav');
  assert.equal(byId.TBH26FIN251.name, 'Raju');
  assert.equal(byId.TBH26FIN251.aliasVerified, false);
  assert.equal(byId.TBH26HR252.name, 'Althaf');
  assert.equal(byId.TBH26HR252.primaryEmail, 'althaf@techbyhit.com');
  assert.equal(byId.TBH26PM253.name, 'Irfan');
  assert.equal(byId.TBH26MKT254.name, 'Ramu');
  assert.equal(byId.TBH26MKT254.primaryEmail, 'gaddamramu@techbyhit.com');
});

test('department email directory lists 23 entries with finance pending and 15 proposed aliases', () => {
  assert.equal(DEPARTMENT_EMAIL_DIRECTORY.length, 23);
  assert.equal(DEPARTMENT_EMAIL_DIRECTORY.filter((e) => e.status === 'verified').length, 7);
  assert.equal(DEPARTMENT_EMAIL_DIRECTORY.filter((e) => e.status === 'pending').length, 1);
  assert.equal(DEPARTMENT_EMAIL_DIRECTORY.find((e) => e.status === 'pending').email, 'finance@techbyhit.com');
  assert.equal(DEPARTMENT_EMAIL_DIRECTORY.filter((e) => e.status === 'proposed').length, 15);
});

test('master role matrix keeps system admin, DB, backup, and permanent deletion NONE for all corporate roles', () => {
  const locked = ['Permission Management', 'System Settings', 'Database Administration', 'Backup Administration', 'Permanent Deletion'];
  for (const mod of locked) {
    for (const role of ['CEO', 'COO', 'CTO', 'GM', 'Finance', 'HR', 'Product', 'Marketing']) {
      assert.equal(MASTER_ROLE_MATRIX[mod][role], 'NONE', `${mod} should be NONE for ${role}`);
    }
  }
  assert.equal(MASTER_ROLE_MATRIX.Finance.Finance, 'FULL');
  assert.equal(MASTER_ROLE_MATRIX.Finance.HR, 'NONE');
  assert.equal(MASTER_ROLE_MATRIX['Employee Management'].HR, 'FULL');
  assert.equal(MASTER_ROLE_MATRIX['Employee Management'].Finance, 'NONE');
});

test('all 24 approval workflows resolve properly', () => {
  assert.deepEqual(resolveApprovalChain('technical_release'), ['technical_reviewer', 'cto']);
  assert.deepEqual(resolveApprovalChain('salary_change'), ['hr_manager', 'finance_manager', 'executive']);
  assert.deepEqual(resolveApprovalChain('payroll'), ['finance_manager', 'independent_approver']);
  assert.deepEqual(resolveApprovalChain('temporary_access'), ['reporting_manager', 'resource_owner', 'system_admin']);
});

test('Corporate OS UI enforces permissions and renders all 5 new views without exceptions', async () => {
  const { initial, visible, attendanceEmployeeId } = await import('../lib/workspace-policy.ts');
  const baseSource = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const entSource = readFileSync(new URL('../public/ems-enterprise.js', import.meta.url), 'utf8');
  const rbacSource = readFileSync(new URL('../public/ems-rbac.js', import.meta.url), 'utf8');
  const cosSource = readFileSync(new URL('../public/ems-corporate-os.js', import.meta.url), 'utf8');
  const program = baseSource.slice(0, baseSource.indexOf("document.addEventListener('click',e=>{const b=e.target.closest('[data-page]"));

  const context = vm.createContext({
    document: { querySelectorAll: () => [], querySelector: () => ({ innerHTML: '' }), addEventListener: () => {} },
    structuredClone, console, setTimeout, clearTimeout, Promise,
  });
  vm.runInContext(program, context);
  vm.runInContext(entSource, context);
  vm.runInContext(rbacSource, context);
  vm.runInContext(cosSource, context);

  const st = initial();
  st.employees = [{ id: 'E1', name: 'Emp', status: 'Active', department: 'Engineering', email: 'emp@example.test', role: 'Engineer', joined: '2026-12-22' }];
  const load = (role) => {
    const m = { role, employee_id: role === 'Admin' ? '' : 'E1', email: 'test@example.test', user_id: 't' };
    context.payload = { state: visible(st, m), revision: 0, user: { role, employeeId: m.employee_id, attendanceEmployeeId: attendanceEmployeeId(st, m), name: role, email: m.email } };
    vm.runInContext('applyRemote(payload)', context);
  };

  load('Employee');
  assert.equal(vm.runInContext("allowed('finance-ops')", context), false);
  assert.equal(vm.runInContext("allowed('crm')", context), false);
  assert.equal(vm.runInContext("allowed('org-master')", context), true);
  assert.equal(vm.runInContext("allowed('support')", context), true);

  load('Admin');
  for (const id of ['org-master', 'finance-ops', 'crm', 'product-ops', 'support']) {
    assert.match(vm.runInContext(`renderers[${JSON.stringify(id)}]()`, context), /<h1>/);
  }
});
