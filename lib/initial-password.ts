import {bridgeRequest,validBridgeToken} from "./ems-bridge";
import { createHash, timingSafeEqual } from "node:crypto";
import { authCall } from "./employee-auth";
import { SUPABASE_URL } from "./database";
type InitialGrant={hash:string;expiresAt:string;role:"Admin"|"HR"|"Manager"|"Employee";employeeId:string};
type Member={email:string;role:string;employee_id:string;user_id:string|null;active:number};
export function initialGrant(config:string|undefined,email:string,password:string,now=Date.now()):InitialGrant|null{
  try{
    if(!config||!password||password.length>256)return null;
    const grants=JSON.parse(config),grant=Object.hasOwn(grants,email)?grants[email]:null;
    if(!grant||!(/^[a-f0-9]{64}$/.test(grant.hash))||!Number.isFinite(Date.parse(grant.expiresAt))||Date.parse(grant.expiresAt)<=now||!["Admin","HR","Manager","Employee"].includes(grant.role)||typeof grant.employeeId!=="string")return null;
    const digest=createHash("sha256").update(password).digest();
    return timingSafeEqual(digest,Buffer.from(grant.hash,"hex"))?grant:null;
  }catch{return null}
}
export async function eligibleInitialGrant(db:D1Database,env:Cloudflare.Env,email:string,grant:InitialGrant){
  if(grant.role==="Admin")return !!env.WORKSPACE_OWNER_EMAIL&&email===env.WORKSPACE_OWNER_EMAIL.trim().toLowerCase()&&!grant.employeeId;
  if(email===env.WORKSPACE_OWNER_EMAIL?.trim().toLowerCase())return false;
  const rows=(await db.prepare("SELECT email,user_id,role,employee_id,active FROM workspace_members ORDER BY email").all<Member>()).results;
  const m=rows.find(m=>m.email===email);
  if(!m||m.user_id||m.role!==grant.role||m.employee_id!==grant.employeeId||rows.some(other=>other.email!==email&&other.employee_id===grant.employeeId&&other.active))return false;
  const state=await db.prepare("SELECT payload FROM workspace_state WHERE id=1").first<{payload:string}>();
  return !!state&&JSON.parse(state.payload).employees?.some((e:any)=>e.id===m.employee_id&&e.status==="Active"&&String(e.email).trim().toLowerCase()===email)===true;
}
export function newPasswordValid(password:string,initial:string){return password.length>=12&&password.length<=128&&password!==initial;}
export async function provisionInitialAccount(env:Cloudflare.Env,email:string,password:string,grant:InitialGrant){
  const key=env.SUPABASE_SECRET_KEY, token=env.EMS_BRIDGE_TOKEN;
  if(!key&&!validBridgeToken(token))return false;
  // Only the admin-approved, expiring bootstrap credential reaches this endpoint.
  // The temporary password is never a Supabase password, so it cannot open any
  // authenticated workspace. An existing Auth user is NEVER overwritten.
  let u:any;
  if(validBridgeToken(token)){
    const res=await bridgeRequest(token,"create_user",{email,password});
    if(!res.ok)return false;
    u=await res.json();
  }else u=await authCall(env,"/admin/users","POST",{email,password,email_confirm:true},undefined,key);
  if(!u||typeof u.id!=="string"||String(u.email).trim().toLowerCase()!==email)return false;
  if(grant.role==="Admin")return true;
  const payload={p_email:email,p_auth_id:u.id,p_role:grant.role,p_employee_id:grant.employeeId};
  const response=validBridgeToken(token)?await bridgeRequest(token,"complete_initial_member",payload):await fetch(SUPABASE_URL+"/rest/v1/rpc/ems_complete_initial_member",{
    method:"POST",headers:{"Content-Type":"application/json",apikey:key!},
    body:JSON.stringify(payload),
    signal:AbortSignal.timeout(15000),cache:"no-store"
  });
  return response.ok&&await response.json()===true;
}
