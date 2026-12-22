export type Role = "Admin" | "HR" | "Manager" | "Employee";
export type RecordRow = Record<string, any>;
export type State = Record<string, any>;
export type Member = { role: Role; employee_id: string; email: string; user_id: string };
export const keys = ["employees","attendance","leaves","projects","tasks","expenses","docs","announcements","holidays","clients","salaries","assets","onboarding","letters","employeeChanges"] as const;
export function initial():State {
  return {company:"TechbyHIT Private Limited", ...Object.fromEntries(keys.map(k=>[k,[]]))};
}
const config:Record<string,{required:string[],numbers?:string[],status?:string[]}> = {
  employees:{required:["id","name","email","role","department","joined","status"], status:["Active","Inactive"]},
  attendance:{required:["id","employee","date","in","status"],status:["Present"]},
  leaves:{required:["id","employee","from","to","type","reason","status"],status:["Pending","Approved","Rejected"]},
  projects:{required:["id","name","description","owner"]},
  tasks:{required:["id","title","project","owner","due","priority","status"],status:["To do","In progress","Done"]},
  expenses:{required:["id","employee","title","category","amount","date","status"],numbers:["amount"],status:["Pending","Approved","Rejected"]},
  docs:{required:["id","title","category","body","updated"]},
  announcements:{required:["id","title","body","date"]},
  holidays:{required:["id","name","date"]},
  clients:{required:["id","name","contact","email","status"],status:["Lead","Active","Completed","On hold"]},
  salaries:{required:["id","employee","month","basic","allowance","deduction","status"],numbers:["basic","allowance","deduction"],status:["Draft","Paid"]},
  letters:{required:["id","reference","employee","employeeName","designation","kind","title","body","date","status"],status:["Draft","Pending approval","Issued","Revoked"]},
  employeeChanges:{required:["id","employee","before","proposal","requestedBy","date","status"],status:["Pending","Approved","Rejected"]},
  onboarding:{required:["id","employee","title","assignee","due","status"],status:["Pending","Completed"]},
  assets:{required:["id","name","category","status"],status:["Available","Assigned","Maintenance","Retired"]},
};
const isIdentifier=(v:unknown)=>typeof v==="string"?/^[A-Za-z0-9_-]{1,128}$/.test(v):typeof v==="number"&&Number.isSafeInteger(v)&&v>=0;
const isDate=(v:unknown)=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const extras:Record<string,string[]>={employees:["manager"],attendance:["out"],docs:[],holidays:["notes"],clients:["notes"],assets:["employee","serial"],letters:["company","signer","signerRole"]};
const dateFields:Record<string,string[]>={employees:["joined"],attendance:["date"],leaves:["from","to"],tasks:["due"],expenses:["date"],docs:["updated"],announcements:["date"],holidays:["date"],onboarding:["due"],letters:["date"],employeeChanges:["date"]};
export function validate(s:unknown):s is State {
  if (!s || typeof s!=="object" || Array.isArray(s)) return false;
  const x=s as State;
  if(Object.keys(x).some(k=>k!=="company"&&!keys.includes(k as typeof keys[number])))return false;
  if(typeof x.company!=="string"||!x.company.trim()||x.company.length>160)return false;
  for (const k of keys) {
    if(!Array.isArray(x[k])||x[k].length>2500)return false;
    const ids=new Set<string>(), unique=new Set<string>();
    for(const r of x[k]){
      if(!r||typeof r!=="object"||Array.isArray(r)||Object.keys(r).length>24)return false;
      const fields=[...config[k].required,...(extras[k]||[])];
      if(Object.keys(r).some(f=>!fields.includes(f)))return false;
      if(config[k].required.some(f=>r[f]===undefined||r[f]===null||String(r[f]).trim()===""))return false;
      for(const [f,v] of Object.entries(r)){
        if(config[k].numbers?.includes(f))continue;
        if(f==="id"||f==="project"){if(!isIdentifier(v))return false;}
        else if(typeof v!=="string")return false;
      }
      if(k==="employees"&&typeof r.id!=="string")return false;
      if(k==="employeeChanges"){
        try{const before=JSON.parse(r.before),proposal=JSON.parse(r.proposal);
          if(before.id!==r.employee||proposal.id!==r.employee||!validate({...initial(),employees:[before]})||!validate({...initial(),employees:[proposal]})||eq(before,proposal))return false;
        }catch{return false}
      }
      if(dateFields[k]?.some(f=>!isDate(r[f])))return false;
      if(k==="leaves"&&r.to<r.from)return false;
      if(k==="expenses"&&r.amount<=0)return false;
      if(k==="salaries"&&(!/^\d{4}-(0[1-9]|1[0-2])$/.test(r.month)||r.deduction>r.basic+r.allowance))return false;
      if(k==="tasks"&&!["Low","Medium","High"].includes(r.priority))return false;
      if(k==="docs"&&!["Company policy","HR","Finance","General"].includes(r.category))return false;
      if(k==="employees"||k==="clients"){if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r.email))return false;}
      const uniqueKey=k==="employees"?r.email.trim().toLowerCase():k==="attendance"?r.employee+"|"+r.date:k==="salaries"?r.employee+"|"+r.month:k==="letters"?r.reference:null;
      if(uniqueKey!==null){if(unique.has(uniqueKey))return false;unique.add(uniqueKey);}

      if(ids.has(String(r.id)))return false;
      ids.add(String(r.id));
      if(config[k].status&&!config[k].status!.includes(r.status))return false;
      if(k==="onboarding"&&!["Employee","HR"].includes(r.assignee))return false;
      if(config[k].numbers?.some(f=>typeof r[f]!=="number"||!Number.isFinite(r[f])||r[f]<0||r[f]>1e9))return false;
      if(Object.values(r).some(v=>!(typeof v==="string"&&v.length<=20000||typeof v==="number"&&Number.isFinite(v)||typeof v==="boolean"||v===null)))return false;
    }
  }
  return true;
}
const clone=(s:State)=>JSON.parse(JSON.stringify(s));
const canonical=(v:unknown)=>JSON.stringify(v,(_k,x)=>x&&typeof x==="object"&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x);
export const eq=(a:unknown,b:unknown)=>canonical(a)===canonical(b);
function integrity(before:State,next:State){
  const employees=new Set(next.employees.map((r:RecordRow)=>r.id));
  const projects=new Set(next.projects.map((r:RecordRow)=>String(r.id)));
  if(before.employees.some((r:RecordRow)=>!employees.has(r.id)))throw Error("Employee records cannot be deleted; mark them inactive instead.");
  for(const k of ["attendance","leaves","expenses","salaries","onboarding","letters","employeeChanges"])
    if(next[k].some((r:RecordRow)=>!employees.has(r.employee)))throw Error("Select an existing employee for "+k+".");
  for(const k of ["projects","tasks"])if(next[k].some((r:RecordRow)=>!employees.has(r.owner)))throw Error("Select an existing owner for "+k+".");
  if(next.tasks.some((r:RecordRow)=>!projects.has(String(r.project))))throw Error("Select an existing project for every task.");
  for(const r of next.assets)if((r.employee&&r.employee!=="Unassigned"&&!employees.has(r.employee))||(r.status==="Assigned"&&!employees.has(r.employee)))throw Error("Assigned assets require an existing employee.");
  const managers=new Map(next.employees.map((r:RecordRow)=>[r.id,r.manager]));
  for(const e of next.employees){
    let m=e.manager;const seen=new Set([e.id]);
    while(m&&m!=="Unassigned"){if(!employees.has(m)||seen.has(m))throw Error("Reporting managers must exist and cannot form a reporting cycle.");seen.add(m);m=managers.get(m);}
  }
  return next;
}
export const ADMIN_ATTENDANCE_ID="TBH-EMP-003";
export function attendanceEmployeeId(s:State,m:Member):string{
  const configured=process.env.EMS_OWNER_ATTENDANCE_ID?.trim();
  const id=m.role==="Admin"?(configured||ADMIN_ATTENDANCE_ID):m.employee_id;
  return s.employees.some((e:RecordRow)=>e.id===id&&e.status==="Active")?id:"";
}
export function recordAttendance(s:State,m:Member,operation:unknown,now:Date,id:string):State{
  const employee=attendanceEmployeeId(s,m);
  if(!employee)throw Error("No active employee is linked to your attendance.");
  if(operation!=="checkin"&&operation!=="checkout")throw Error("Invalid attendance operation.");
  const date=now.toLocaleDateString("en-CA",{timeZone:"Asia/Kolkata"});
  const time=now.toLocaleTimeString("en-IN",{hour:"2-digit",minute:"2-digit",timeZone:"Asia/Kolkata"});
  const updated=clone(s),row=updated.attendance.find((r:RecordRow)=>r.employee===employee&&r.date===date);
  if(operation==="checkin"){
    if(row)throw Error("You have already checked in today.");
    updated.attendance.push({id,employee,date,in:time,out:"",status:"Present"});
  }else{
    if(!row)throw Error("Check in before checking out today.");
    if(row.out)throw Error("You have already checked out today.");
    row.out=time;
  }
  if(!validate(updated))throw Error("Attendance record is invalid.");
  return integrity(s,updated);
}
const own=(rows:RecordRow[],employee:string)=>rows.filter(r=>r.employee===employee);
export function visible(s:State,m:Member):State {
  const a=initial();a.company=s.company;
  if(m.role==="Admin")return clone(s);
  for(const k of ["announcements","holidays"])a[k]=clone(s[k]);
  a.docs=s.docs.filter((d:RecordRow)=>m.role==="HR"?d.category!=="Finance":["Company policy","General"].includes(d.category));
  if(m.role==="HR"){
    for(const k of ["employees","attendance","leaves","onboarding","letters","employeeChanges"])a[k]=clone(s[k]);
  }else if(m.role==="Manager"){
    for(const k of ["employees","projects","tasks","clients"])a[k]=clone(s[k]);
    a.attendance=own(s.attendance,m.employee_id);
    a.onboarding=own(s.onboarding,m.employee_id);
    a.letters=own(s.letters,m.employee_id).filter((r:RecordRow)=>r.status==="Issued");
  }else{
    a.employees=s.employees.filter((r:RecordRow)=>r.id===m.employee_id);
    a.tasks=s.tasks.filter((r:RecordRow)=>r.owner===m.employee_id);
    a.projects=s.projects.filter((p:RecordRow)=>a.tasks.some((t:RecordRow)=>String(t.project)===String(p.id)));
    a.attendance=own(s.attendance,m.employee_id);
    a.leaves=own(s.leaves,m.employee_id);
    a.onboarding=own(s.onboarding,m.employee_id);
    a.letters=own(s.letters,m.employee_id).filter((r:RecordRow)=>r.status==="Issued");
    a.expenses=own(s.expenses,m.employee_id);
    a.salaries=own(s.salaries,m.employee_id).filter((r:RecordRow)=>r.status==="Paid");
    a.assets=s.assets.filter((r:RecordRow)=>r.employee===m.employee_id);
  }
  return clone(a);
}
function validateLetterTransitions(oldRows:RecordRow[],next:RecordRow[],role:Role){
  const references=new Set<string>();
  for(const row of next){
    if(references.has(row.reference))throw Error("Duplicate document reference.");
    references.add(row.reference);
    const old=oldRows.find(o=>String(o.id)===String(row.id));
    if(!old&&row.status!=="Draft")throw Error("Prepare a draft before issuing it.");
    if(old&&old.reference!==row.reference)throw Error("Document references cannot be changed.");
    if(role==="HR"){
      if(old&&!eq(old,row)&&old.status!=="Draft")throw Error("Only the administrator can review, issue or revoke submitted documents.");
      if(old?.status==="Draft"&&!["Draft","Pending approval"].includes(row.status))throw Error("Administrator approval is required to issue or revoke a document.");
      if(old?.status==="Draft"&&row.status==="Pending approval"&&!eq({...old,status:"Pending approval"},row))throw Error("Save the revised draft before submitting it for approval.");
    }
    if(old?.status==="Pending approval"&&(!["Pending approval","Draft","Issued"].includes(row.status)||!eq({...old,status:row.status},row)))throw Error("Submitted documents cannot be edited; return the document to draft first.");
    if(old&&["Draft","Pending approval"].includes(old.status)&&["Issued","Pending approval"].includes(row.status)&&(!String(row.signer||"").trim()||!String(row.signerRole||"").trim()||/\[[^\]]+\]/.test(row.body)))throw Error("Complete the signatory details and placeholders before issuing.");
    if(old&&old.status==="Draft"&&row.status==="Revoked")throw Error("Only issued documents can be revoked.");
    if(old&&old.status==="Issued"&&!eq(old,row)&&!(row.status==="Revoked"&&eq({...old,status:"Revoked"},row)))throw Error("Issued documents are immutable; revoke and prepare a new draft.");
    if(old&&old.status==="Revoked"&&!eq(old,row))throw Error("Revoked documents cannot be modified.");
  }
  for(const row of oldRows)if(row.status!=="Draft"&&!next.some(r=>String(r.id)===String(row.id)))throw Error("Issued or revoked records cannot be deleted.");
}
function byId(rows:RecordRow[],id:unknown){return rows.find(r=>String(r.id)===String(id))}
function appendOwn(before:RecordRow[],after:RecordRow[],all:RecordRow[],m:Member):RecordRow[]{
  for(const r of before)if(!eq(r,byId(after,r.id)))throw Error("Existing requests cannot be changed.");
  const additions=after.filter(r=>!byId(before,r.id));
  for(const r of additions)if(r.employee!==m.employee_id||r.status!=="Pending"||byId(all,r.id))throw Error("Request not permitted.");
  return [...all,...additions];
}
function executive(e:RecordRow){return /executive management/i.test(e.department)||/\b(CEO|COO|CTO|CFO|CMO|CHRO|CIO|founder|director|chief)\b/i.test(e.role);}
function validateEmployeeChanges(before:State,next:State,m:Member){
  const pending=new Set<string>();
  for(const old of before.employeeChanges){
    const r=byId(next.employeeChanges,old.id);
    if(!r)throw Error("Employee change requests cannot be deleted.");
    if(!eq(old,r)){
      if(m.role!=="Admin"||old.status!=="Pending"||!["Approved","Rejected"].includes(r.status)||!eq({...old,status:r.status},r))throw Error("Only the administrator may decide a pending employee change.");
      if(r.status==="Approved"){
        if(!eq(byId(before.employees,r.employee),JSON.parse(r.before)))throw Error("Employee profile changed after submission; reject and request an updated proposal.");
        if(!eq(byId(next.employees,r.employee),JSON.parse(r.proposal)))throw Error("Approval must apply the exact proposed employee changes.");
      }
    }
  }
  for(const r of next.employeeChanges){
    if(r.status==="Pending"){if(pending.has(r.employee))throw Error("Only one pending change request per employee is allowed.");pending.add(r.employee);}
    if(!byId(before.employeeChanges,r.id)){
      if(m.role!=="HR"||r.status!=="Pending"||r.requestedBy!==m.email||!eq(byId(before.employees,r.employee),JSON.parse(r.before)))throw Error("Invalid employee change request.");
      const proposed=next.employees.map((e:RecordRow)=>e.id===r.employee?JSON.parse(r.proposal):e);
      if(!validate({...next,employees:proposed}))throw Error("Invalid proposed employee details.");
      integrity(before,{...next,employees:proposed});
    }
  }
  if(m.role==="HR"){
    for(const old of before.employees)if(!eq(old,byId(next.employees,old.id)))throw Error("Employee profile changes require administrator approval.");
    for(const e of next.employees)if(!byId(before.employees,e.id)&&executive(e))throw Error("Only administrators may add executive employees.");
  }
}
export function merge(before:State,submitted:State,m:Member):State{
  if(!validate(submitted))throw Error("Invalid record data.");
  if(!eq(visible(before,m).attendance,submitted.attendance))throw Error("Use personal attendance check-in and check-out controls.");
  if(m.role==="Admin"){validateLetterTransitions(before.letters,submitted.letters,m.role);validateEmployeeChanges(before,submitted,m);return integrity(before,submitted);}
  const view=visible(before,m),result=clone(before);
  const editable=m.role==="HR"?["employees","leaves","docs","announcements","holidays","onboarding","letters","employeeChanges"]:m.role==="Manager"?["projects","tasks","clients","onboarding"]:["leaves","expenses","tasks","onboarding"];
  if(submitted.company!==view.company)throw Error("Company settings are restricted.");
  for(const k of keys){
    if(!editable.includes(k)){if(!eq(view[k],submitted[k]))throw Error("This module is read-only.");continue}
    if(k==="onboarding"&&["Manager","Employee"].includes(m.role)){
      if(view.onboarding.length!==submitted.onboarding.length)throw Error("Only assigned employee checklist items can be updated.");
      for(const old of view.onboarding){const update=byId(submitted.onboarding,old.id);if(!update||(!eq(old,update)&&!(old.assignee==="Employee"&&old.employee===m.employee_id&&eq({...old,status:update.status},update))))throw Error("This checklist item is restricted.");}
      result.onboarding=before.onboarding.map((r:RecordRow)=>r.employee===m.employee_id?byId(submitted.onboarding,r.id):r);continue;
    }
    if(m.role!=="Employee"){if(k==="letters")validateLetterTransitions(before.letters,submitted.letters,m.role);if(k==="docs"&&m.role==="HR"){if(submitted.docs.some((d:RecordRow)=>d.category==="Finance"||before.docs.some((a:RecordRow)=>String(a.id)===String(d.id)&&a.category==="Finance")))throw Error("Finance documents are restricted.");result.docs=[...before.docs.filter((r:RecordRow)=>r.category==="Finance"),...submitted.docs];}else result[k]=submitted[k];continue}
    if(k==="leaves"||k==="expenses"){result[k]=appendOwn(view[k],submitted[k],before[k],m);continue}
    if(k==="tasks"){
      if(view.tasks.length!==submitted.tasks.length)throw Error("Employees can only update assigned task status.");
      for(const old of view.tasks){const update=byId(submitted.tasks,old.id);if(!update||!eq({...old,status:update.status},update))throw Error("Only task status can be changed.");}
      result.tasks=before.tasks.map((r:RecordRow)=>r.owner===m.employee_id?byId(submitted.tasks,r.id):r);continue;
    }

  }
  if(m.role==="HR")validateEmployeeChanges(before,result,m);
  return integrity(before,result);
}
