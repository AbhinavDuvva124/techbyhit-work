import { env } from "../../../lib/runtime-env";
import { workspaceDatabase } from "../../../lib/database";
import { passwordLink } from "../../../lib/employee-auth";
import { createBackup } from "../../../lib/backup";
import { getChatGPTUser, getInvitationIdentity } from "../../chatgpt-auth";
import { invitationStatus, canAccept, hashToken, generateToken, normalEmail, inviteRoles, type Invite } from "../../../lib/invitations";
import { initial } from "../../../lib/workspace-policy";
import { isSameOrigin, publicOrigin } from "../../../lib/validation";
export const dynamic="force-dynamic";
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"}});
async function auth(){const user=await getChatGPTUser();const db=await workspaceDatabase(env);const owner=env.WORKSPACE_OWNER_EMAIL?.trim().toLowerCase();return {user,db,owner,isOwner:!!(user&&owner&&normalEmail(user.email)===owner)}}
async function list(db:D1Database){const r=await db.prepare("SELECT id,email,employee_id,role,created_at,expires_at,accepted_at,revoked_at FROM workspace_invitations ORDER BY created_at DESC LIMIT 500").all<Invite>();return r.results.map(i=>({...i,status:invitationStatus(i)}))}
async function employee(db:D1Database,id:string){const r=await db.prepare("SELECT payload FROM workspace_state WHERE id=1").first<{payload:string}>();const state=r?{...initial(),...JSON.parse(r.payload)}:initial();return state.employees.find((e:any)=>e.id===id&&e.status==="Active")}
export async function GET(){try{const c=await auth();if(!c.user)return json({error:"Sign in to view invitations."},401);if(!c.isOwner||!c.db)return json({error:"Administrator access is required."},403);return json({invitations:await list(c.db)})}catch{return json({error:"Invitations could not be loaded."},500)}}
export async function POST(req:Request){
  try{
    if(!isSameOrigin(req))return json({error:"Cross-origin writes are prohibited."},403);
    if(!req.headers.get("content-type")?.includes("application/json"))return json({error:"JSON required."},415);
    const raw=await req.text();if(raw.length>10000)return json({error:"Request too large."},413);
    let body:Record<string,unknown>;try{const parsed=JSON.parse(raw);if(!parsed||typeof parsed!=="object"||Array.isArray(parsed))return json({error:"Invalid request."},400);body=parsed as Record<string,unknown>;}catch{return json({error:"Invalid JSON request."},400);}
    const c=await auth();const {db,owner,isOwner}=c;const user=body.action==="accept"?await getInvitationIdentity():c.user;
    if(!user)return json({error:"Sign in with the invited company account."},401);
    if(!db||!owner)return json({error:"Workspace is not configured."},503);
    const now=new Date().toISOString();
    if(body.action==="accept"){
      const token=String(body.token||"");if(!/^[a-f0-9]{64}$/.test(token))return json({error:"Invalid invitation."},400);
      const i=await db.prepare("SELECT * FROM workspace_invitations WHERE token_hash=?").bind(await hashToken(token)).first<Invite>();
      if(!i||!canAccept(i,user.email,now)||normalEmail(user.email)===owner)return json({error:"Invitation is invalid, expired, already used, or assigned to a different account."},403);
      if(!await employee(db,i.employee_id))return json({error:"The employee record is inactive. Contact an administrator."},403);
      const email=normalEmail(user.email);
      const prior=await db.prepare("SELECT active,user_id FROM workspace_members WHERE email=?").bind(email).first<{active:number;user_id:string|null}>();
      const otherActive=await db.prepare("SELECT email FROM workspace_members WHERE employee_id=? AND active=1 AND email!=?").bind(i.employee_id,email).first();
      if(otherActive)return json({error:"This employee already has an active account."},409);
      if(prior&&(prior.active||prior.user_id&&prior.user_id!==user.userId))return json({error:"This account already has access or is linked to another identity. Contact an administrator."},409);
      const result=await db.batch([
        db.prepare("UPDATE workspace_invitations SET accepted_at=?,accepted_user_id=? WHERE id=? AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at>? AND NOT EXISTS(SELECT 1 FROM workspace_members WHERE (employee_id=? AND active=1) OR (email=? AND (active=1 OR (user_id IS NOT NULL AND user_id!=?))))").bind(now,user.userId,i.id,now,i.employee_id,email,user.userId),
        db.prepare("INSERT INTO workspace_members(email,user_id,role,employee_id,active) SELECT email,accepted_user_id,role,employee_id,1 FROM workspace_invitations WHERE id=? AND accepted_at=? AND accepted_user_id=? ON CONFLICT(email) DO UPDATE SET user_id=excluded.user_id,role=excluded.role,employee_id=excluded.employee_id,active=1 WHERE workspace_members.active=0 AND (workspace_members.user_id IS NULL OR workspace_members.user_id=excluded.user_id)").bind(i.id,now,user.userId),
        db.prepare("INSERT INTO workspace_audit(id,actor,action,time) SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM workspace_invitations WHERE id=? AND accepted_at=? AND accepted_user_id=?)").bind(crypto.randomUUID(),email,"Accepted employee invitation",now,i.id,now,user.userId)
      ]);
      if(!result[0]?.meta?.changes||!result[1]?.meta?.changes)return json({error:"Invitation is no longer available."},409);
      const backup=await createBackup(db,env.BUCKET,"Invitation accepted");
      return json({accepted:true,backupWarning:backup.ok?undefined:"Access saved, but backup failed."});
    }
    if(!isOwner)return json({error:"Only the workspace administrator can manage invitations."},403);
    if(body.action==="create"){
      const email=normalEmail(String(body.email||"")),employeeId=String(body.employeeId||""),role=String(body.role||"");
      const days=Number(body.days||7);
      if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254||email===owner||!inviteRoles.includes(role as any)||![1,3,7,14].includes(days)||!await employee(db,employeeId))return json({error:"Enter a valid email, active employee, role and expiration."},400);
      const prior=await db.prepare("SELECT active FROM workspace_members WHERE (email=? OR employee_id=?) AND active=1").bind(email,employeeId).first<{active:number}>();
      if(prior?.active)return json({error:"This account already has active portal access. Edit it in Settings."},409);
      const token=generateToken(),id=crypto.randomUUID(),expires=new Date(Date.now()+days*86400000).toISOString();
      const profile=await employee(db,employeeId);
      if(env.EMS_SUPABASE_PUBLISHABLE_KEY&&normalEmail(String(profile.email||""))!==email)return json({error:"Use the official email in the employee record."},400);
      const activationUrl=env.EMS_SUPABASE_PUBLISHABLE_KEY?await passwordLink(env,email,publicOrigin(req),token):undefined;
      await db.batch([
        db.prepare("UPDATE workspace_invitations SET revoked_at=? WHERE (email=? OR employee_id=?) AND accepted_at IS NULL AND revoked_at IS NULL").bind(now,email,employeeId),
        db.prepare("INSERT INTO workspace_invitations(id,email,employee_id,role,token_hash,created_at,expires_at) VALUES(?,?,?,?,?,?,?)").bind(id,email,employeeId,role,await hashToken(token),now,expires),
        db.prepare("INSERT INTO workspace_audit(id,actor,action,time) VALUES(?,?,?,?)").bind(crypto.randomUUID(),user.email,"Prepared invitation for "+email,now)
      ]);
      const backup=await createBackup(db,env.BUCKET,"Invitation created");
      return json({token,activationUrl,expiresAt:expires,invitations:await list(db),backupWarning:backup.ok?undefined:"Invitation saved, but backup failed."});
    }
    if(body.action==="revoke"){
      const id=String(body.id||"");const result=await db.batch([
        db.prepare("UPDATE workspace_invitations SET revoked_at=? WHERE id=? AND accepted_at IS NULL AND revoked_at IS NULL").bind(now,id),
        db.prepare("INSERT INTO workspace_audit(id,actor,action,time) SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM workspace_invitations WHERE id=? AND revoked_at=?)").bind(crypto.randomUUID(),user.email,"Revoked pending invitation",now,id,now)
      ]);
      if(!result[0]?.meta?.changes)return json({error:"Only a pending or expired invitation can be revoked."},409);
      const backup=await createBackup(db,env.BUCKET,"Invitation revoked");
      return json({invitations:await list(db),backupWarning:backup.ok?undefined:"Invitation revoked, but backup failed."})
    }
    return json({error:"Unknown invitation action."},400)
  }catch(e){console.error("Invitation handler",String(e));return json({error:"Invitation request could not be completed."},500)}
}
