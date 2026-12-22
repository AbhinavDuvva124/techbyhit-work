import { env } from "../../../lib/runtime-env";
import { workspaceDatabase, databaseConfig } from "../../../lib/database";
import { createBackup } from "../../../lib/backup";
import { isSameOrigin } from "../../../lib/validation";
import { getChatGPTUser } from "../../chatgpt-auth";
import { initial, visible, merge, eq, attendanceEmployeeId, recordAttendance, type Member, type State } from "../../../lib/workspace-policy";
export const dynamic = "force-dynamic";
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
type WorkspaceRow={payload:string;revision:number};
async function context(){
  const user=await getChatGPTUser();
  if(!user)return {error:json({error:"Sign in to access your workspace."},401)};
  const db=await workspaceDatabase(env);if(!db)return {error:json({error:"Workspace database is not configured."},503)};
  const owner=env.WORKSPACE_OWNER_EMAIL?.trim().toLowerCase();
  if(!owner)return {error:json({error:"Workspace owner is not configured."},503)};
  const email=user.email.trim().toLowerCase();
  let member:Member;
  if(email===owner)member={role:"Admin",email,user_id:user.userId,employee_id:""};
  else{
    let m=await db.prepare("SELECT email, user_id, role, employee_id, active FROM workspace_members WHERE email=? AND active=1").bind(email).first<Member&{active:number}>();
    if(!m||!["HR","Manager","Employee"].includes(m.role))return {error:json({error:"An administrator must configure your company role before you can enter."},403)};
    if(!m.user_id){await db.prepare("UPDATE workspace_members SET user_id=? WHERE email=? AND user_id IS NULL AND active=1").bind(user.userId,email).run();m=await db.prepare("SELECT email, user_id, role, employee_id, active FROM workspace_members WHERE email=? AND active=1").bind(email).first<Member&{active:number}>();}
    if(!m||m.user_id!==user.userId)return {error:json({error:"This account is not authorized."},403)};
    member=m;
  }
  let row=await db.prepare("SELECT payload, revision FROM workspace_state WHERE id=1").first<WorkspaceRow>();
  if(!row&&member.role==="Admin"){
    const created=await db.prepare("INSERT OR IGNORE INTO workspace_state (id,revision,payload,updated_at) VALUES (1,0,?,?)").bind(JSON.stringify(initial()),new Date().toISOString()).run();
    if(created.meta.changes)await createBackup(db,env.BUCKET,"Workspace initialized");
    row=await db.prepare("SELECT payload,revision FROM workspace_state WHERE id=1").first<WorkspaceRow>();
  }
  if(!row)return {error:json({error:"Workspace is not initialized."},503)};
  if(member.role==="Admin"){const backupExists=await db.prepare("SELECT id FROM workspace_backups LIMIT 1").first();if(!backupExists)await createBackup(db,env.BUCKET,"Initial workspace snapshot");}
  const state={...initial(),...JSON.parse(row.payload)} as State;
  if(member.role!=="Admin"&&!state.employees.some((e:any)=>e.id===member.employee_id&&e.status==="Active"&&String(e.email||"").trim().toLowerCase()===email))return {error:json({error:"Your employee record is inactive or missing."},403)};
  return {db,member,state,row,user,owner};
}
async function response(c:Awaited<ReturnType<typeof context>>,backupWarning?:string){
  if(c.error)return c.error;
  const {db,member,state,row,user}=c;
  if(!db||!member||!state||!row||!user)return json({error:"Workspace unavailable."},503);
  const data:Record<string,unknown>={workplaceV2:process.env.EMS_WORKPLACE_V2==="true",databaseProvider:await databaseConfig(env)?"Supabase PostgreSQL":"Cloudflare D1",state:visible(state,member),revision:row.revision,user:{role:member.role,employeeId:member.employee_id,attendanceEmployeeId:attendanceEmployeeId(state,member),name:state.employees.find((e:any)=>e.id===member.employee_id)?.name||user.displayName,email:user.email,authProvider:user.userId.startsWith("supabase:")?"company":"platform"},backupWarning};
  if(member.role==="Admin"){
    data.members=(await db.prepare("SELECT email,role,employee_id,active FROM workspace_members ORDER BY email").all()).results;
    data.audit=(await db.prepare("SELECT actor,action,time FROM workspace_audit ORDER BY time DESC LIMIT 100").all()).results;
  }
  return json(data);
}
export async function GET(){try{return await response(await context())}catch(e){console.error("Workspace GET failed",String(e));return json({error:"Workspace could not be loaded."},500)}}
export async function POST(req:Request){
  try{
    if(!isSameOrigin(req))return json({error:"Cross-origin writes are prohibited."},403);
    if(!req.headers.get("content-type")?.includes("application/json"))return json({error:"JSON required."},415);
    const raw=await req.text();if(new TextEncoder().encode(raw).byteLength>750000)return json({error:"Workspace data exceeds the current size limit."},413);
    let body;try{body=JSON.parse(raw)}catch{return json({error:"Invalid JSON."},400)}
    if(!body||typeof body!=="object"||Array.isArray(body))return json({error:"Invalid request."},400);
    const c=await context();if(c.error)return c.error;
    const {db,member,state,row,owner}=c;if(!db||!member||!state||!row)return json({error:"Workspace unavailable."},503);
    const now=new Date().toISOString(),change=crypto.randomUUID();
    if(body.action==="member"){
      if(member.role!=="Admin")return json({error:"Administrator role required."},403);
      const email=String(body.email||"").trim().toLowerCase(),role=String(body.role||""),employeeId=String(body.employeeId||""),active=body.active===false?0:1;
      if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254||email===owner||!["HR","Manager","Employee"].includes(role)||!state.employees.some((e:any)=>e.id===employeeId&&String(e.email||"").trim().toLowerCase()===email&&(!active||e.status==="Active")))return json({error:"Select a valid employee and role."},400);
      const changes=await db.batch([
        db.prepare("INSERT INTO workspace_members(email,role,employee_id,active) SELECT ?,?,?,? WHERE ?=0 OR NOT EXISTS (SELECT 1 FROM workspace_members WHERE employee_id=? AND active=1 AND email!=?) ON CONFLICT(email) DO UPDATE SET role=excluded.role,employee_id=excluded.employee_id,active=excluded.active").bind(email,role,employeeId,active,active,employeeId,email),
        db.prepare("INSERT INTO workspace_audit(id,actor,action,time) SELECT ?,?,?,? WHERE changes()>0").bind(change,member.email,active?"Updated role for "+email:"Revoked role for "+email,now)
      ]);
      if(!changes[0]?.meta?.changes)return json({error:"This employee already has an active account. Revoke the existing access first."},409);
      const backup=await createBackup(db,env.BUCKET,"Access role updated");
      return response(await context(),backup.ok?undefined:"Saved, but automatic backup failed.");
    }
    if(body.action==="attendance"&&process.env.EMS_WORKPLACE_V2==="true")return json({error:"Use the new attendance controls."},409);
    if(!["save","attendance"].includes(body.action)||!Number.isInteger(body.revision)||body.revision!==row.revision)return json({error:"Workspace changed. Refresh and try again."},409);
    let updated:State;try{updated=body.action==="attendance"?recordAttendance(state,member,body.operation,new Date(now),change):merge(state,body.state,member)}catch(e){return json({error:e instanceof Error?e.message:"Not permitted."},403)}
    const changed=Object.keys(updated).filter(k=>!eq(state[k],updated[k]));
    if(!changed.length)return response(c);
    const results=await db.batch([
      (member.role==="Admin"?db.prepare("UPDATE workspace_state SET payload=?,revision=revision+1,change_id=?,updated_at=? WHERE id=1 AND revision=?").bind(JSON.stringify(updated),change,now,row.revision):db.prepare("UPDATE workspace_state SET payload=?,revision=revision+1,change_id=?,updated_at=? WHERE id=1 AND revision=? AND EXISTS(SELECT 1 FROM workspace_members WHERE user_id=? AND role=? AND employee_id=? AND active=1)").bind(JSON.stringify(updated),change,now,row.revision,member.user_id,member.role,member.employee_id)),
      db.prepare("INSERT INTO workspace_audit(id,actor,action,time) SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM workspace_state WHERE id=1 AND change_id=?)").bind(change,member.email,body.action==="attendance"?(body.operation==="checkin"?"Checked in":"Checked out")+" ("+attendanceEmployeeId(state,member)+")":"Updated "+changed.join(", "),now,change)
    ]);
    if(!results[0]?.meta?.changes)return json({error:"Workspace changed. Refresh and try again."},409);
    const backup=await createBackup(db,env.BUCKET,"Workspace records updated");
    return response(await context(),backup.ok?undefined:"Saved, but automatic backup failed.");
  }catch(e){console.error("Workspace POST failed",String(e));return json({error:"Could not save your changes."},500)}
}
