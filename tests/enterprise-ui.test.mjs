import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { initial, visible, attendanceEmployeeId } from '../lib/workspace-policy.ts';

const baseSource = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const entSource = readFileSync(new URL('../public/ems-enterprise.js', import.meta.url), 'utf8');
const program = baseSource.slice(0, baseSource.indexOf("document.addEventListener('click',e=>{const b=e.target.closest('[data-page]"));

const state = initial();
state.employees = [
  { id: 'TBH-EMP-003', name: 'CTO', status: 'Active', department: 'Executive Management', email: 'cto@example.test', role: 'Chief Technology Officer', joined: '2026-12-22' },
  { id: 'E2', name: 'HR', status: 'Active', department: 'HR', email: 'hr@example.test', role: 'HR Manager', joined: '2026-12-22' },
];

const listeners = [];
const context = vm.createContext({
  document: {
    querySelectorAll: () => [],
    querySelector: () => ({ innerHTML: '' }),
    addEventListener: (ev, fn) => listeners.push({ ev, fn }),
  },
  structuredClone,
  console,
  setTimeout,
  clearTimeout,
  Promise,
});

vm.runInContext(program, context);
vm.runInContext(entSource, context);

function load(role) {
  const m = { role, employee_id: role === 'Admin' ? '' : role === 'HR' ? 'E2' : 'TBH-EMP-003', email: 'test@example.test', user_id: 'test' };
  context.payload = { state: visible(state, m), revision: 0, user: { role, employeeId: m.employee_id, attendanceEmployeeId: attendanceEmployeeId(state, m), name: role, email: m.email } };
  vm.runInContext('applyRemote(payload)', context);
}

test('Enterprise module extension enforces role visibility for Mail, Marketing, and Recruitment', () => {
  load('Employee');
  assert.equal(vm.runInContext("allowed('mail')", context), false);
  assert.equal(vm.runInContext("allowed('marketing')", context), false);
  assert.equal(vm.runInContext("allowed('recruitment')", context), false);
  assert.equal(vm.runInContext("allowed('messages')", context), true);
  assert.equal(vm.runInContext("allowed('notes')", context), true);

  load('HR');
  assert.equal(vm.runInContext("allowed('mail')", context), true);
  assert.equal(vm.runInContext("allowed('marketing')", context), false);
  assert.equal(vm.runInContext("allowed('recruitment')", context), true);

  load('Admin');
  assert.equal(vm.runInContext("allowed('marketing')", context), true);
});

test('All enterprise pages render initial loading states without runtime errors and register event hooks', () => {
  assert.ok(listeners.length >= 3);
  const entIds = ['attendance-ops', 'meetings', 'notifications-center', 'bugs', 'messages', 'notes', 'recruitment', 'performance', 'offboarding', 'mail', 'marketing', 'files'];
  load('Admin');
  for (const id of entIds) {
    const html = vm.runInContext(`renderers[${JSON.stringify(id)}]()`, context);
    assert.match(html, /<h1>/, `Missing heading on ${id}`);
    assert.ok(html.length > 100, `Empty output on ${id}`);
  }
});
