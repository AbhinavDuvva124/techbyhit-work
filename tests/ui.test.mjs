import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {initial,visible,attendanceEmployeeId} from '../lib/workspace-policy.ts';
const source=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const program=source.slice(0,source.indexOf("document.addEventListener('click',e=>{const b=e.target.closest('[data-page]"));
const state=initial();
state.employees=[{id:'TBH-EMP-003',name:'CTO',status:'Active',department:'Executive Management',email:'cto@example.test',role:'Chief Technology Officer',joined:'2026-12-22'},{id:'E2',name:'HR',status:'Active',department:'HR',email:'hr@example.test',role:'HR Manager',joined:'2026-12-22'}];
state.docs=[{id:'doc',title:'Test policy',category:'Company policy',body:'Test',updated:'2026-12-22'},{id:'finance',title:'Sensitive finance',category:'Finance',body:'Private',updated:'2026-12-22'}];
state.onboarding=[{id:'checklist',employee:'E2',title:'Test checklist',status:'Pending',assignee:'Employee',due:'2026-12-22'}];
state.announcements=[{id:'a',date:'2026-12-22',title:'Announcement',body:'Test'}];
state.projects=[{id:'p',name:'Project',owner:'TBH-EMP-003',description:'Test'}];state.tasks=[{id:'t',title:'Task',project:'p',owner:'TBH-EMP-003',status:'To do',priority:'Low',due:'2026-12-22'}];
const context=vm.createContext({document:{querySelectorAll:()=>[],querySelector:()=>({innerHTML:''})},structuredClone,console});
vm.runInContext(program,context);
function load(role){
 const m={role,employee_id:role==='Admin'?'':role==='HR'?'E2':'TBH-EMP-003',email:'test@example.test',user_id:'test'};
 context.payload={state:visible(state,m),revision:0,user:{role,employeeId:m.employee_id,attendanceEmployeeId:attendanceEmployeeId(state,m),name:role,email:m.email}};
 vm.runInContext('applyRemote(payload)',context);
}
test('Every permitted page renders with representative data and no JavaScript exceptions',()=>{
 for(const role of ['Admin','HR','Manager','Employee']){
  load(role);
  const pages=vm.runInContext('permissions[user.role]',context);
  for(const p of pages){const html=vm.runInContext('renderers['+JSON.stringify(p)+']()',context);assert.match(html,/<h1>/,role+' '+p);assert.ok(html.length>200);assert.equal((html.match(/<section\b/g)||[]).length,(html.match(/<\/section>/g)||[]).length,role+' '+p+' sections balanced')}
 }
});
test('All dashboards expose personal attendance and HR never exposes restricted projects, finance or tasks',()=>{
 for(const role of ['Admin','HR','Manager','Employee']){
  load(role);const html=vm.runInContext('dashboard()',context);assert.match(html,/My attendance/);assert.match(html,/data-action="clockin"/);assert.match(html,/data-action="clockout"/);assert.match(html,/IST/);
  if(role==='HR'){assert.doesNotMatch(html,/data-page="projects"|data-page="expenses"|data-page="salaries"/);}
 }
});
test('Attendance shows only authorized history and no editable employee selector',()=>{
 for(const role of ['Admin','HR','Manager','Employee']){
  load(role);const html=vm.runInContext('attendance()',context);
  assert.match(html,/My attendance history/);assert.doesNotMatch(html,/attendance-person/);assert.equal(html.includes('Team attendance'),['Admin','HR'].includes(role));
 }
});
test('Document filters respect role-visible categories; existing approval sections remain',()=>{
 load('HR');const html=vm.runInContext('documents()',context);assert.match(html,/data-category="HR"/);assert.doesNotMatch(html,/data-category="Finance"|Sensitive finance/);
 assert.match(vm.runInContext('employees()',context),/Employee profile change approvals/);
 assert.match(vm.runInContext('letters()',context),/Pending approval/);
 load('Admin');assert.match(vm.runInContext('documents()',context),/data-category="Finance"/);
});

test('Employee directory exposes card and table views with exact department options',()=>{
 load('Admin');
 vm.runInContext("directoryView='cards'",context);
 let html=vm.runInContext('employees()',context);
 assert.match(html,/employee-card/);assert.match(html,/data-department-filter/);assert.match(html,/Executive Management/);assert.match(html,/data-action="employee-profile"/);
 vm.runInContext("directoryView='table'",context);html=vm.runInContext('employees()',context);assert.match(html,/data-sort-column/);assert.match(html,/data-page-size/);assert.match(html,/data-department="HR"/);
 vm.runInContext("directoryView='cards'",context);
 load('Employee');html=vm.runInContext('employees()',context);assert.doesNotMatch(html,/hr@example.test/);assert.doesNotMatch(html,/data-action="employee"/);
});
test('Profile detail tabs expose authorized related records only',()=>{
 load('Manager');
 const tabs=vm.runInContext("profileTabs(state.employees.find(e=>e.id==='E2')).map(t=>t[0]).join(',')",context);assert.equal(tabs,'overview');
 assert.match(vm.runInContext("profileTabs(state.employees.find(e=>e.id==='TBH-EMP-003')).map(t=>t[0]).join(',')",context),/attendance/);
 load('HR');assert.match(vm.runInContext("profileTabs(state.employees.find(e=>e.id==='TBH-EMP-003')).map(t=>t[0]).join(',')",context),/attendance,leave,onboarding,letters/);
 load('Employee');assert.equal(vm.runInContext("state.employees.some(e=>e.id==='E2')",context),false);
});
test('Attendance duration correctly handles 12-hour, 24-hour, IST live time and incomplete historical records',()=>{
 assert.equal(vm.runInContext("workingDuration({in:'09:15 am',out:'05:45 pm',date:'2026-12-22'})",context),'8h 30m');
 assert.equal(vm.runInContext("workingDuration({in:'09:15',out:'17:45',date:'2026-12-22'})",context),'8h 30m');
 assert.equal(vm.runInContext("workingDuration({in:'12:00 am',out:'12:00 pm',date:'2026-12-22'})",context),'12h 00m');
 assert.equal(vm.runInContext("workingDuration({in:'09:00 AM',out:'',date:'2026-12-22'},new Date('2026-12-22T06:00:00Z'))",context),'2h 30m');
 assert.equal(vm.runInContext("workingDuration({in:'09:00',out:'',date:'2026-12-21'},new Date('2026-12-22T06:00:00Z'))",context),'—');
 assert.equal(vm.runInContext("workingDuration({in:'17:00',out:'09:00',date:'2026-12-22'})",context),'—');
 assert.equal(vm.runInContext("attendanceMinutes('25:70')",context),null);
});
test('Dashboard quick actions are role-specific, and the sidebar marks active pages',()=>{
 for(const role of ['Admin','HR','Manager','Employee']){
  load(role);
  const html=vm.runInContext('dashboard()',context);assert.match(html,/Quick actions/);assert.match(html,/Working time/);
  if(role==='HR')assert.doesNotMatch(html,/data-action="project"|data-action="expense"/);
  if(role==='Manager'){assert.match(html,/Team open tasks/);assert.doesNotMatch(html,/data-action="employee"|data-action="expense"/)}
  if(role==='Employee'){assert.match(html,/My leave requests/);assert.doesNotMatch(html,/data-action="project"|data-action="employee"/)}
 }
});
test('Settings separate profile, password, workspace and Admin-only role/audit tools',()=>{
 load('Admin');for(const key of ['profile','password','workspace','access','audit']){
  context.section=key;const html=vm.runInContext('settingsSection=section;settings()',context);
  assert.match(html,new RegExp('data-settings-section="'+key+'" aria-pressed="true"'));
  if(key==='password')assert.match(html,/\/security.html/);
  if(key==='access')assert.match(html,/Add role/);
 }
 load('HR');const html=vm.runInContext("settingsSection='audit';settings()",context);assert.doesNotMatch(html,/data-settings-section="access"|data-settings-section="audit"|Owner password link|Manage database/);
 assert.match(html,/data-settings-section="profile" aria-pressed="true"/);
});
test('Notification feed is derived from role-scoped state, with separate account read keys',()=>{
 state.leaves=[{id:'leave1',employee:'E2',type:'Sick leave',from:'2026-12-22',to:'2026-12-22',reason:'private',status:'Pending'},{id:'leave2',employee:'TBH-EMP-003',type:'Casual leave',from:'2026-12-22',to:'2026-12-22',reason:'private',status:'Approved'}];
 state.expenses=[{id:'expense1',employee:'E2',title:'Confidential expense',category:'Travel',amount:10,date:'2026-12-22',status:'Pending'}];
 load('Admin');let feed=vm.runInContext('JSON.stringify(notificationItems())',context);assert.match(feed,/Leave request awaiting review/);assert.match(feed,/Confidential expense/);const adminKey=vm.runInContext('notificationStorageKey()',context);
 load('HR');feed=vm.runInContext('JSON.stringify(notificationItems())',context);assert.match(feed,/Leave request awaiting review/);assert.doesNotMatch(feed,/Confidential expense/);assert.notEqual(vm.runInContext('notificationStorageKey()',context),adminKey);
 load('Employee');feed=vm.runInContext('JSON.stringify(notificationItems())',context);assert.match(feed,/Leave request approved/);assert.doesNotMatch(feed,/Sick leave|Confidential expense|private/);
 assert.equal(vm.runInContext('notificationItems().every(n=>allowed(n.target))',context),true);
});
test('Table sort supports currency, dates and natural-order employee IDs; required fields retain constraints',()=>{
 assert.ok(vm.runInContext("compareTableCells('₹1,000','₹200')",context)>0);
 assert.ok(vm.runInContext("compareTableCells('22 Dec 2026','02 Jan 2027')",context)<0);
 assert.ok(vm.runInContext("compareTableCells('TBH-EMP-009','TBH-EMP-010')",context)<0);
 assert.ok(vm.runInContext("compareTableCells('09:10 am','05:20 pm')",context)<0);
 const html=vm.runInContext("field('Email','email','','email')+area('Reason','reason')+field('Notes','notes','','text',false)",context);
 assert.match(html,/type="email"[^>]*required[^>]*maxlength="254"/);assert.match(html,/textarea[^>]*required[^>]*maxlength="20000"/);assert.doesNotMatch(html,/name="notes"[^>]*required/);
});
// Exercise actual browser-control event callbacks against a small in-memory DOM double.
test('Table event wiring sorts, paginates, and combines the filter without mutating record values',()=>{
 const makeControl=(value='')=>({value,hidden:false,disabled:false,dataset:{},handlers:{},addEventListener(event,fn){this.handlers[event]=fn},click(){this.handlers.click?.()},change(){this.handlers.change?.()},setAttribute(){},removeAttribute(){}});
 const body={rows:[],append(row){this.rows=this.rows.filter(r=>r!==row);this.rows.push(row);row.parentNode=this},querySelector(){return this.rows.find(r=>r.dataset.emptyRow!==undefined)||null}};
 const row=n=>({cells:[{textContent:'Employee '+n,dataset:{}}],dataset:{},hidden:false,hasAttribute(k){return k==='data-empty-row'&&this.dataset.emptyRow!==undefined},querySelector(){return null},append(cell){this.cells.push(cell)}});
 body.rows=Array.from({length:23},(_,i)=>row(23-i));
 const header={textContent:'Name ↕',querySelector(){return {textContent:''}},setAttribute(){},removeAttribute(){}};
 const sorter=makeControl();sorter.dataset.sortColumn='0';const size=makeControl('10'),mobile=makeControl(),prev=makeControl(),next=makeControl(),count=makeControl(),pg=makeControl(),footer=makeControl(),mobileWrap=makeControl();
 const map={'tbody':body,'.table-footer':footer,'[data-page-size]':size,'[data-table-sort]':mobile,'.table-mobile-sort':mobileWrap,'[data-table-count]':count,'[data-page-number]':pg,'[data-prev-page]':prev,'[data-next-page]':next};
 const module={querySelector:k=>map[k],querySelectorAll:k=>k==='th'?[header]:[sorter]};
 context.tableRoot={querySelectorAll:()=>[module]};
 const prior=context.document.createElement;context.document.createElement=tag=>tag==='tr'?{...row(''),cells:[]}: {className:'',textContent:''};
 try{
  // empty rows built dynamically, append a cell to the new row.
  vm.runInContext('bindTables(tableRoot)',context);
  assert.equal(count.textContent,'Showing 1–10 of 23');
  sorter.click();assert.equal(body.rows.filter(r=>!r.hidden&&r.dataset.emptyRow===undefined)[0].cells[0].textContent,'Employee 1');
  next.click();assert.equal(count.textContent,'Showing 11–20 of 23');
  module.__setFilter(r=>r.cells[0].textContent.endsWith('3'));assert.equal(count.textContent,'Showing 1–3 of 3');assert.equal(next.disabled,true);
  module.__setFilter(()=>false);assert.equal(count.textContent,'0 records');assert.equal(body.rows.find(r=>r.dataset.emptyRow!==undefined).hidden,false);
 }finally{context.document.createElement=prior}
});

test('Multi-session working time subtracts breaks and clips across the IST day boundary',()=>{
 const ms=vm.runInContext(`netSessionMs({started_at:'2026-12-21T17:00:00Z',ended_at:'2026-12-21T21:00:00Z',breaks:[{started_at:'2026-12-21T19:00:00Z',ended_at:'2026-12-21T19:30:00Z'}]},Date.parse('2026-12-21T21:00:00Z'),Date.parse('2026-12-21T18:30:00Z'),Date.parse('2026-12-22T18:30:00Z'))`,context);
 assert.equal(ms,7200000);
 assert.equal(vm.runInContext("durationLabel(7200000)",context),'2h 00m');
});
test('New attendance controls show meaningful loading and unlinked states',()=>{
 load('Admin');
 vm.runInContext("workplaceV2=true; sessionData=null; sessionError='';",context);
 assert.match(vm.runInContext('sessionAttendanceCard()',context),/Loading attendance/);
 vm.runInContext("sessionData={employeeId:null,sessions:[]}; serverClock=Date.parse('2026-12-22T12:00:00Z'); clockAt=0;",context);
 context.performance={now:()=>0};
 const html=vm.runInContext('sessionAttendanceCard()',context);
 assert.match(html,/data-session-action="checkin" disabled/);
 assert.match(html,/administrator must link/);
 vm.runInContext("workplaceV2=false; sessionData=null;",context);
});
