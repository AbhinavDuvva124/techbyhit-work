import {bridgeRequest,validBridgeToken} from "./ems-bridge";
import { SUPABASE_URL } from "./database";
import { canAccept, hashToken, normalEmail, type Invite } from "./invitations";

export const ACCESS="__Host-tbh-access", REFRESH="__Host-tbh-refresh";
export type Identity={userId:string;email:string;displayName:string;fullName:string|null;aal:"aal1"|"aal2";rotationDone:boolean;forceRotation:boolean;factors:{id:string;factor_type:string;status:string;friendly_name?:string}[]};
type Session={access_token:string;refresh_token:string;expires_in:number};
type AuthEnv=Cloudflare.Env;
type Member={email:string;user_id:string|null;role:string;employee_id:string;active:number};
export function cookieValue(cookie:string|null,name:string){
  const values=(cookie||"").split(";").map(s=>s.trim()).filter(s=>s.startsWith(name+"="));
  if(values.length!==1)return "";
  const value=values[0].slice(name.length+1);
  return /^[A-Za-z0-9._~-]{1,8192}$/.test(value)?value:"";
}
function publishable(env:AuthEnv){
  const key=env.EMS_SUPABASE_PUBLISHABLE_KEY;
  if(!key||!key.startsWith("sb_publishable_"))throw Error("Employee authentication is not configured.");
  return key;
}
export async function authCall(env:AuthEnv,path:string,method:string,body?:unknown,token?:string,key?:string):Promise<any>{
  const apiKey=key||publishable(env);
  const r=await fetch(SUPABASE_URL+"/auth/v1"+path,{method,headers:{"apikey":apiKey,"Content-Type":"application/json",...(token?{"Authorization":"Bearer "+token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(15000),cache:"no-store"});
  if(!r.ok)return null;
  if(r.status===204)return {};
  return r.json();
}
export async function verifiedIdentity(env:AuthEnv,access:string):Promise<Identity|null>{
  if(!access)return null;
  try{
    const u=await authCall(env,"/user","GET",undefined,access);
    if(!u||typeof u.id!=="string"||typeof u.email!=="string"||!u.email_confirmed_at)return null;
    const email=normalEmail(u.email);
    // Only inspect claims after Supabase has validated the very same bearer token.
    let claims:any={};try{claims=JSON.parse(Buffer.from(access.split(".")[1],"base64url").toString("utf8"))}catch{}
    return {userId:"supabase:"+u.id,email,displayName:email,fullName:null,aal:claims.sub===u.id&&claims.aal==="aal2"?"aal2":"aal1",rotationDone:u.app_metadata?.ems_password_rotation_v1===true,forceRotation:u.app_metadata?.ems_force_password_rotation===true,
      factors:Array.isArray(u.factors)?u.factors.filter((f:any)=>typeof f.id==="string"&&/^[0-9a-f-]{36}$/i.test(f.id)&&typeof f.factor_type==="string"&&typeof f.status==="string").map((f:any)=>({id:f.id,factor_type:f.factor_type,status:f.status,friendly_name:f.friendly_name})):[]};
  }catch{return null}
}
export function sessionValid(s:any):s is Session{
  return !!s&&typeof s.access_token==="string"&&/^[A-Za-z0-9._~-]{1,8192}$/.test(s.access_token)&&typeof s.refresh_token==="string"&&/^[A-Za-z0-9._~-]{1,8192}$/.test(s.refresh_token)&&Number.isFinite(s.expires_in)&&s.expires_in>0;
}
export function sessionResponse(data:unknown,s?:Session,clear=false,status=200){
  const r=Response.json(data,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"}});
  const add=(name:string,value:string,age:number)=>r.headers.append("Set-Cookie",name+"="+value+"; Max-Age="+age+"; Path=/; Secure; HttpOnly; SameSite=Lax");
  if(s){add(ACCESS,s.access_token,Math.min(3600,Math.floor(s.expires_in)));add(REFRESH,s.refresh_token,7*86400)}
  else if(clear){add(ACCESS,"",0);add(REFRESH,"",0)}
  return r;
}
async function employeeActive(db:D1Database,id:string,email:string){
  const row=await db.prepare("SELECT payload FROM workspace_state WHERE id=1").first<{payload:string}>();
  if(!row)return false;
  return JSON.parse(row.payload).employees?.some((e:any)=>e.id===id&&e.status==="Active"&&normalEmail(String(e.email||""))===email)===true;
}
export async function activeRole(env:AuthEnv,db:D1Database,u:Identity):Promise<string|null>{
  const email=normalEmail(u.email);
  if(email===env.WORKSPACE_OWNER_EMAIL?.trim().toLowerCase())return "Admin";
  const m=await db.prepare("SELECT email, user_id, role, employee_id, active FROM workspace_members WHERE email=? AND active=1").bind(email).first<Member>();
  return m&&["HR","Manager","Employee"].includes(m.role)&&(!m.user_id||m.user_id===u.userId)&&await employeeActive(db,m.employee_id,email)?m.role:null;
}
export async function activeIdentity(env:AuthEnv,db:D1Database,u:Identity){return !!await activeRole(env,db,u);}
export function securityRequirements(u:Identity,role:string,ownerEmail?:string){
  const requiredRotation=(u.email===ownerEmail?.trim().toLowerCase()||u.forceRotation)&&!u.rotationDone;
  const verified=u.factors.filter(f=>f.status==="verified");
  const mfaEnabled=process.env.EMS_REQUIRE_MFA==="true";
  const requiredMfa=mfaEnabled&&(["Admin","HR","Manager"].includes(role)||verified.length>0);
  return {mfaEnabled,requiredRotation,requiredMfa,needsMfa:requiredMfa&&(u.aal!=="aal2"||verified.length===0),factors:(mfaEnabled?verified:[]).filter(f=>f.factor_type==="totp").map(f=>({id:f.id,label:f.friendly_name||"Authenticator"}))};
}
export async function pendingIdentity(db:D1Database,u:Identity,token:string){
  if(!/^[a-f0-9]{64}$/.test(token))return false;
  const i=await db.prepare("SELECT * FROM workspace_invitations WHERE token_hash=?").bind(await hashToken(token)).first<Invite>();
  if(!i||!canAccept(i,u.email)||!await employeeActive(db,i.employee_id,u.email))return false;
  const prior=await db.prepare("SELECT active,user_id FROM workspace_members WHERE email=?").bind(u.email).first<{active:number;user_id:string|null}>();
  const other=await db.prepare("SELECT email FROM workspace_members WHERE employee_id=? AND active=1 AND email!=?").bind(i.employee_id,u.email).first();
  return !other&&(!prior||(!prior.active&&(!prior.user_id||prior.user_id===u.userId)));
}
export async function passwordLink(env:AuthEnv,email:string,origin:string,invite?:string){
  const key=env.SUPABASE_SECRET_KEY;
  let result:any;
  if(validBridgeToken(env.EMS_BRIDGE_TOKEN)){
    const res=await bridgeRequest(env.EMS_BRIDGE_TOKEN,"password_link",{email});
    if(!res.ok)throw Error("Supabase authentication is unavailable.");
    result=await res.json();
  }else{
    if(!key||!/^sb_secret_[A-Za-z0-9_-]{20,200}$/.test(key))throw Error("Supabase authentication is unavailable.");
    result=await authCall(env,"/admin/generate_link","POST",{type:"magiclink",email},undefined,key);
  }
  const hash=result?.hashed_token||result?.properties?.hashed_token;
  if(typeof hash!=="string"||!(/^[A-Za-z0-9_-]{16,256}$/.test(hash)))throw Error("Password setup link could not be generated.");
  return origin+"/login.html#"+new URLSearchParams({activate:hash,...(invite?{invite}:{})}).toString();
}
export async function canIssueActiveLink(env:AuthEnv,db:D1Database,email:string){
  if(email===env.WORKSPACE_OWNER_EMAIL?.trim().toLowerCase())return true;
  const m=await db.prepare("SELECT email, user_id, role, employee_id, active FROM workspace_members WHERE email=? AND active=1").bind(email).first<Member>();
  return !!m&&["HR","Manager","Employee"].includes(m.role)&&(!m.user_id||m.user_id.startsWith("supabase:"))&&await employeeActive(db,m.employee_id,email);
}
