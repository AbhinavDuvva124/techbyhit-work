import test from 'node:test';
import assert from 'node:assert/strict';
import {initial,visible,merge,validate,recordAttendance,attendanceEmployeeId} from '../lib/workspace-policy.ts';
const member={role:'Employee',employee_id:'e1',email:'worker@example.test',user_id:'u1'};
const manager={...member,role:'Manager'},hr={...member,role:'HR'},admin={...member,role:'Admin'};
const sample=()=>{const x=initial();x.employees=[{id:'e1',name:'Test A',email:'a@example.test',role:'Developer',department:'Engineering',joined:'2026-01-01',status:'Active'},{id:'e2',name:'Test B',email:'b@example.test',role:'Manager',department:'Engineering',joined:'2026-01-01',status:'Active'}];x.salaries=[{id:1,employee:'e1',month:'2026-12',basic:10,allowance:0,deduction:0,status:'Paid'},{id:2,employee:'e2',month:'2026-12',basic:20,allowance:0,deduction:0,status:'Paid'}];x.docs=[{id:1,title:'Finance',category:'Finance',body:'Private',updated:'2026-01-01'}];x.projects=[{id:1,name:"Project",description:"Test",owner:"e2"}];x.tasks=[{id:1,title:'Task',project:1,owner:'e1',due:'2026-12-31',priority:'Low',status:'To do'}];return x};
test('empty and populated data validate',()=>{assert(validate(initial()));assert(validate(sample()))});
test('employee views only own salary and no finance docs',()=>{const v=visible(sample(),member);assert.equal(v.employees.length,1);assert.equal(v.salaries.length,1);assert.equal(v.salaries[0].employee,'e1');assert.equal(v.docs.length,0)});
test('HR and manager cannot access salary data',()=>{for(const m of [hr,manager])assert.equal(visible(sample(),m).salaries.length,0);assert.equal(visible(sample(),admin).salaries.length,2)});
test('employee cannot change existing salary or another person',()=>{const x=sample(),v=visible(x,member);v.salaries[0].basic=1000;assert.throws(()=>merge(x,v,member),/read-only/);});
test('employee may update assigned task status only',()=>{const x=sample(),v=visible(x,member);v.tasks[0].status='Done';assert.equal(merge(x,v,member).tasks[0].status,'Done');v.tasks[0].title='Altered';assert.throws(()=>merge(x,v,member),/Only task status/)});
test('employee own pending leave allowed but forged approval blocked',()=>{const x=sample(),v=visible(x,member);v.leaves.push({id:1,employee:'e1',type:'Casual leave',from:'2026-12-25',to:'2026-12-25',reason:'Personal',status:'Pending'});assert.equal(merge(x,v,member).leaves.length,1);v.leaves[0].status='Approved';assert.throws(()=>merge(x,v,member),/not permitted/)});
test('HR changes preserve restricted finance docs',()=>{const x=sample(),v=visible(x,hr);v.docs.push({id:2,title:'Policy',category:'HR',body:'Policy',updated:'2026-01-01'});assert.equal(merge(x,v,hr).docs.length,2)});
test('onboarding shows only the employee checklist and permits only employee-owned status changes',()=>{
 const x=sample();x.onboarding=[{id:'a',employee:'e1',title:'Read policies',assignee:'Employee',due:'2026-12-25',status:'Pending'},{id:'b',employee:'e1',title:'Create account',assignee:'HR',due:'2026-12-25',status:'Pending'},{id:'c',employee:'e2',title:'Read policies',assignee:'Employee',due:'2026-12-25',status:'Pending'}];
 const v=visible(x,member);assert.equal(v.onboarding.length,2);
 v.onboarding[0].status='Completed';assert.equal(merge(x,v,member).onboarding[0].status,'Completed');
 v.onboarding[1].status='Completed';assert.throws(()=>merge(x,v,member),/restricted/);
});
test('letter draft issuance requires completed details and locks issued contents',()=>{
 const s=sample();s.letters=[{id:'l1',reference:'TBH-LTR-001',employee:'e1',employeeName:'Test A',designation:'Developer',kind:'Offer letter',title:'Offer letter',body:'Dear Test A',date:'2026-12-21',status:'Draft',signer:'',signerRole:''}];
 const next=structuredClone(s);next.letters[0].status='Issued';assert.throws(()=>merge(s,next,admin),/signatory/);
 next.letters[0].signer='Authorized test signer';next.letters[0].signerRole='HR';const issued=merge(s,next,admin);
 const modified=structuredClone(issued);modified.letters[0].body='Forged content';assert.throws(()=>merge(issued,modified,admin),/immutable/);
 assert.equal(visible(s,member).letters.length,0);assert.equal(visible(issued,member).letters.length,1);
 const revoked=structuredClone(issued);revoked.letters[0].status='Revoked';assert.equal(visible(merge(issued,revoked,admin),member).letters.length,0);
});
test('validate rejects unsafe identifiers, non-string labels, invalid calendar dates and unknown fields',()=>{
 for(const change of [
  x=>x.tasks[0].id='x" onclick="alert(1)',
  x=>x.employees[0].name=123,
  x=>x.tasks[0].due='2026-02-31',
  x=>x.tasks[0].extra='unexpected',
  x=>x.unexpected='value',
  x=>x.salaries[0].deduction=100,
  x=>x.salaries.push({...x.salaries[0],id:4}),
  x=>x.employees[1].email=x.employees[0].email,
 ]){const x=sample();change(x);assert.equal(validate(x),false)}
});

test('PostgreSQL JSONB field reordering is not a false unauthorized edit',()=>{const x=sample();const v=visible(x,member);v.salaries[0]=Object.fromEntries(Object.entries(v.salaries[0]).reverse());v.tasks[0]=Object.fromEntries(Object.entries(v.tasks[0]).reverse());assert.equal(merge(x,v,member).tasks.length,1)});
test('prevents orphan records, employee deletion and reporting cycles',()=>{for(const mutate of [v=>v.tasks[0].project=99,v=>v.employees.pop(),v=>{v.employees[0].manager='e2';v.employees[1].manager='e1'},v=>v.salaries[0].employee='ghost']){const x=sample(),v=structuredClone(x);mutate(v);assert.throws(()=>merge(x,v,admin))}});

test('HR can submit a complete draft but cannot issue, revoke, or alter pending documents',()=>{
 const s=sample();s.letters=[{id:'l1',reference:'TBH-LTR-001',employee:'e1',employeeName:'Test A',designation:'Developer',kind:'Offer letter',title:'Offer letter',body:'Dear Test A',date:'2026-12-21',status:'Draft',signer:'Authorized signatory',signerRole:'CEO'}];
 let v=visible(s,hr);v.letters[0].status='Issued';assert.throws(()=>merge(s,v,hr),/approval/);
 v=visible(s,hr);v.letters[0].status='Pending approval';const submitted=merge(s,v,hr);
 assert.equal(submitted.letters[0].status,'Pending approval');assert.equal(visible(submitted,member).letters.length,0);
 v=visible(submitted,hr);v.letters[0].body='Changed';assert.throws(()=>merge(submitted,v,hr),/administrator/);
 const issued=structuredClone(submitted);issued.letters[0].status='Issued';const approved=merge(submitted,issued,admin);assert.equal(visible(approved,member).letters.length,1);
 v=visible(approved,hr);v.letters[0].status='Revoked';assert.throws(()=>merge(approved,v,hr),/administrator/);
});
test('HR cannot edit existing employee records or create executive employees directly',()=>{
 const x=sample(),v=visible(x,hr);v.employees[1].email='changed@example.test';assert.throws(()=>merge(x,v,hr),/approval/);
 const add=visible(x,hr);add.employees.push({...x.employees[0],id:'e3',email:'new@example.test',department:'Executive Management'});assert.throws(()=>merge(x,add,hr),/executive/);
});
test('HR profile proposals require exact atomic administrator approval and cannot be forged',()=>{
 const x=sample(),v=visible(x,hr),old=v.employees[1],proposal={...old,role:'Chief Technical Officer'};
 v.employeeChanges.push({id:'change1',employee:old.id,before:JSON.stringify(old),proposal:JSON.stringify(proposal),requestedBy:hr.email,date:'2026-12-22',status:'Pending'});
 const requested=merge(x,v,hr);assert.equal(requested.employees[1].role,old.role);assert.equal(requested.employeeChanges[0].status,'Pending');assert.equal(visible(requested,member).employeeChanges.length,0);
 const forged=visible(requested,hr);forged.employeeChanges[0].status='Approved';assert.throws(()=>merge(requested,forged,hr),/administrator/);
 const approved=structuredClone(requested);approved.employeeChanges[0].status='Approved';assert.throws(()=>merge(requested,approved,admin),/exact proposed/);
 approved.employees[1]=proposal;assert.equal(merge(requested,approved,admin).employees[1].role,proposal.role);
 const stale=structuredClone(requested);stale.employees[1].name='Other';assert.throws(()=>merge(stale,approved,admin),/changed after/);
});

test('Every active role can record only their own server-timed attendance; manager sees only own',()=>{
 const x=sample();x.employees.push({...x.employees[0],id:'TBH-EMP-003',email:'cto@example.test',name:'CTO'});
 const owner={...admin,employee_id:''},cto={...manager,employee_id:'TBH-EMP-003'},other={...member,employee_id:'e2'};
 const t=new Date('2026-12-22T20:00:00Z');
 let y=recordAttendance(x,owner,'checkin',t,'att1');
 assert.equal(y.attendance[0].employee,'TBH-EMP-003');assert.equal(y.attendance[0].date,'2026-12-23');
 assert.equal(y.attendance[0].in,t.toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit',timeZone:'Asia/Kolkata'}));
 assert.throws(()=>recordAttendance(y,cto,'checkin',t,'att2'),/already checked in/);
 assert.equal(visible(y,other).attendance.length,0);
 assert.equal(visible(y,cto).attendance.length,1);
 y=recordAttendance(y,cto,'checkout',new Date('2026-12-22T21:00:00Z'),'att2');
 assert.ok(y.attendance[0].out);assert.throws(()=>recordAttendance(y,owner,'checkout',t,'att3'),/already checked out/);
 for(const m of [hr,member,other]){const fresh=recordAttendance(x,m,'checkin',t,'test');assert.equal(fresh.attendance[0].employee,m.employee_id)}
 assert.throws(()=>recordAttendance(x,other,'checkout',t,'test'),/Check in before/);
 assert.throws(()=>recordAttendance(x,{...other,employee_id:'missing'},'checkin',t,'test'),/No active/);
 assert.equal(attendanceEmployeeId(x,owner),'TBH-EMP-003');
});
test('Generic saves cannot edit attendance for any role, preserving original records',()=>{
 const x=sample();x.attendance=[{id:'existing',employee:'e1',date:'2026-12-22',in:'09:00',out:'',status:'Present'}];
 for(const m of [admin,hr,manager,member]){const v=visible(x,m);v.attendance[0].out='10:00';assert.throws(()=>merge(x,v,m),/personal attendance/);assert.equal(merge(x,visible(x,m),m).attendance[0].out,'')}
});
