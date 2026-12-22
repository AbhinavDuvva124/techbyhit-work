import { env } from "../../../lib/runtime-env";
import { getChatGPTUser } from "../../chatgpt-auth";
import { bridgeRequest, validBridgeToken } from "../../../lib/ems-bridge";
import { workspaceDatabase, SUPABASE_URL } from "../../../lib/database";
import { checkRateLimit, clientIp } from "../../../lib/rate-limit";
import { EMS_ENV } from "../../../lib/supabase-config";
import { isSameOrigin, publicOrigin } from "../../../lib/validation";
import { ACCESS, REFRESH, cookieValue, authCall, verifiedIdentity, sessionValid, sessionResponse, activeIdentity, activeRole, securityRequirements, pendingIdentity, passwordLink, canIssueActiveLink } from "../../../lib/employee-auth";
import { initialGrant, eligibleInitialGrant, provisionInitialAccount, newPasswordValid } from "../../../lib/initial-password";
export const dynamic="force-dynamic";
const error=(message:string,status=400,clear=false)=>sessionResponse({error:message},undefined,clear,status);
const denied=()=>error("Unable to sign in. Check your credentials or contact the company administrator.",401);
const str=(v:unknown,max:number)=>typeof v==="string"&&v.length<=max?v:"";
// Public readiness probe exposes no personal data or credentials.
export async function GET(){
  try{
    if(!env.EMS_SUPABASE_PUBLISHABLE_KEY)return sessionResponse({ready:false},undefined,false,503);
    if(validBridgeToken(env.EMS_BRIDGE_TOKEN)){
      const result=await bridgeRequest(env.EMS_BRIDGE_TOKEN,"health",{});
      if(!result.ok||!(await result.json() as {ready?:boolean}).ready)return sessionResponse({ready:false},undefined,false,503);
    }else{
      const db=await workspaceDatabase(env);
      if(!db||!await db.prepare("SELECT payload FROM workspace_state WHERE id=1").first())return sessionResponse({ready:false},undefined,false,503);
    }
    if(!await authCall(env,"/settings","GET"))return sessionResponse({ready:false},undefined,false,503);
    return sessionResponse({ready:true,environment:EMS_ENV});
  }catch{return sessionResponse({ready:false},undefined,false,503)}
}
export async function POST(req:Request){
  try{
    if(!isSameOrigin(req))return error("Cross-origin request prohibited.",403);
    if(!req.headers.get("content-type")?.includes("application/json"))return error("JSON required.",415);
    const raw=await req.text();if(raw.length>10000)return error("Request too large.",413);
    let b;try{b=JSON.parse(raw)}catch{return error("Invalid request.")}
    if(!b||typeof b!=="object"||Array.isArray(b))return error("Invalid request.");
    const cookie=req.headers.get("cookie");
    const ip=clientIp(req);
    if(b.action==="logout"){
      const access=cookieValue(cookie,ACCESS);
      if(access)try{await authCall(env,"/logout?scope=local","POST",undefined,access)}catch{}
      return sessionResponse({ok:true},undefined,true);
    }
    if(b.action==="activation-link"){
      const owner=env.WORKSPACE_OWNER_EMAIL?.trim().toLowerCase();
      const caller=await getChatGPTUser();
      if(!owner||!caller||caller.email.trim().toLowerCase()!==owner)return error("Administrator access required.",403);
      const db=await workspaceDatabase(env);
      const email=str(b.email,254).trim().toLowerCase();
      if(!db||!email||!await canIssueActiveLink(env,db,email))return error("Select an active, unlinked or company-authenticated account.",403);
      const link=await passwordLink(env,email,publicOrigin(req));
      return sessionResponse({link});
    }
    const db=await workspaceDatabase(env);
    if(!db||!env.EMS_SUPABASE_PUBLISHABLE_KEY)return error("Sign-in is temporarily unavailable.",503);
    if(b.action==="login"){
      const email=str(b.email,254).trim().toLowerCase(),password=str(b.password,256);
      const rl=checkRateLimit({key:`auth:login:${ip}:${email.slice(0,80)}`,limit:10,windowMs:15*60_000,blockMs:5*60_000});
      if(!rl.allowed)return error(`Too many sign-in attempts. Try again in ${rl.retryAfterSeconds} seconds.`,429);
      if(!email||!password)return denied();
      const s=await authCall(env,"/token?grant_type=password","POST",{email,password});
      if(!sessionValid(s)){
        const grant=initialGrant(process.env.EMS_INITIAL_PASSWORDS,email,password);
        if(!grant||!await eligibleInitialGrant(db,env,email,grant))return denied();
        return sessionResponse({passwordChangeRequired:true});
      }
      const u=await verifiedIdentity(env,s.access_token);
      const role=u&&await activeRole(env,db,u);
      if(!u||!role){
        try{await authCall(env,"/logout?scope=local","POST",undefined,s.access_token)}catch{}
        return denied();
      }
      const security=securityRequirements(u,role,env.WORKSPACE_OWNER_EMAIL);
      return sessionResponse({ok:true,securityRequired:security.needsMfa||security.requiredRotation},s);
    }
    if(b.action==="complete-initial-password"){
      const email=str(b.email,254).trim().toLowerCase(),initial=str(b.initialPassword,256),password=str(b.password,128);
      const rl=checkRateLimit({key:`auth:initpw:${ip}:${email.slice(0,80)}`,limit:6,windowMs:15*60_000,blockMs:10*60_000});
      if(!rl.allowed)return error(`Too many attempts. Try again in ${rl.retryAfterSeconds} seconds.`,429);
      const grant=initialGrant(process.env.EMS_INITIAL_PASSWORDS,email,initial);
      if(!grant||!await eligibleInitialGrant(db,env,email,grant))return denied();
      if(!newPasswordValid(password,initial))return error("Choose a different password of at least 12 characters.");
      if(!await provisionInitialAccount(env,email,password,grant))return error("Account could not be activated. Contact your administrator; existing accounts are never overwritten.",409);
      const session=await authCall(env,"/token?grant_type=password","POST",{email,password});
      if(!sessionValid(session))return error("Your password was set. Sign in again.",409);
      const u=await verifiedIdentity(env,session.access_token);
      const role=u&&await activeRole(env,db,u);
      if(!u||!role){
        try{await authCall(env,"/logout?scope=local","POST",undefined,session.access_token)}catch{}
        return denied();
      }
      const security=securityRequirements(u,role,env.WORKSPACE_OWNER_EMAIL);
      return sessionResponse({ok:true,securityRequired:security.needsMfa||security.requiredRotation},session);
    }
    if(b.action==="refresh"){
      const refresh=cookieValue(cookie,REFRESH);if(!refresh)return error("Sign in again.",401,true);
      const s=await authCall(env,"/token?grant_type=refresh_token","POST",{refresh_token:refresh});
      if(!sessionValid(s))return error("Sign in again.",401,true);
      const u=await verifiedIdentity(env,s.access_token);
      const role=u&&await activeRole(env,db,u);
      if(!u||!role){
        try{await authCall(env,"/logout?scope=local","POST",undefined,s.access_token)}catch{}
        return error("Sign in again.",401,true);
      }
      const security=securityRequirements(u,role,env.WORKSPACE_OWNER_EMAIL);
      return sessionResponse({ok:true,securityRequired:security.needsMfa||security.requiredRotation},s);
    }
    if(b.action==="forgot-password"){
      const email=str(b.email,254).trim().toLowerCase();
      const rl=checkRateLimit({key:`auth:forgot:${ip}:${email.slice(0,80)}`,limit:5,windowMs:15*60_000,blockMs:15*60_000});
      if(!rl.allowed)return error(`Too many password reset requests. Try again in ${rl.retryAfterSeconds} seconds.`,429);
      if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return error("Enter a valid company email address.",400);
      // Always return a generic response to prevent account enumeration.
      try{
        const origin=publicOrigin(req);
        await fetch(
          SUPABASE_URL+"/auth/v1/recover?redirect_to="+encodeURIComponent(origin+"/login.html?reset=1"),
          {method:"POST",headers:{"apikey":env.EMS_SUPABASE_PUBLISHABLE_KEY,"Content-Type":"application/json"},body:JSON.stringify({email}),signal:AbortSignal.timeout(15000),cache:"no-store"}
        );
      }catch{}
      return sessionResponse({ok:true,message:"If an active company account exists for this email, a password reset link has been sent."});
    }
    if(b.action==="reset-password"){
      const rl=checkRateLimit({key:`auth:reset:${ip}`,limit:10,windowMs:15*60_000,blockMs:10*60_000});
      if(!rl.allowed)return error(`Too many attempts. Try again in ${rl.retryAfterSeconds} seconds.`,429);
      const tokenHash=str(b.tokenHash,256),accessToken=str(b.accessToken,8192),password=str(b.password,128);
      if(password.length<12||password.length>128)return error("Password must be between 12 and 128 characters.");
      let sessionToken=accessToken;
      if(tokenHash){
        if(!/^[A-Za-z0-9_-]{16,256}$/.test(tokenHash))return error("Invalid or expired password reset link.",403);
        const s=await authCall(env,"/verify","POST",{token_hash:tokenHash,type:"recovery"});
        if(!sessionValid(s))return error("This password reset link is invalid or expired. Request a new link.",403);
        sessionToken=s.access_token;
      }else if(!sessionToken||!/^[A-Za-z0-9._~-]{1,8192}$/.test(sessionToken)){
        return error("A valid password reset link is required.",400);
      }
      const u=await verifiedIdentity(env,sessionToken);
      const role=u&&await activeRole(env,db,u);
      if(!u||!role){
        try{await authCall(env,"/logout?scope=local","POST",undefined,sessionToken)}catch{}
        return error("This account is not authorised for password reset.",403);
      }
      const updated=await authCall(env,"/user","PUT",{password},sessionToken);
      if(!updated)return error("Password could not be updated. Choose a stronger password and request a new reset link.",400);
      // Invalidate all prior refresh sessions so old credentials cannot remain active.
      try{await authCall(env,"/logout?scope=global","POST",undefined,sessionToken)}catch{}
      return sessionResponse({ok:true,signedOut:true,message:"Your password has been updated. Sign in with your new password."},undefined,true);
    }
    if(b.action==="activate"){
      const rl=checkRateLimit({key:`auth:activate:${ip}`,limit:10,windowMs:15*60_000,blockMs:5*60_000});
      if(!rl.allowed)return error(`Too many attempts. Try again in ${rl.retryAfterSeconds} seconds.`,429);
      const token_hash=str(b.tokenHash,256),password=str(b.password,128),invite=str(b.invitationToken,64);
      const reqType=b.linkType==="recovery"?"recovery":b.linkType==="email"?"email":"magiclink";
      if(!/^[A-Za-z0-9_-]{16,256}$/.test(token_hash)||password.length<12)return error("A valid setup link and a password of at least 12 characters are required.");
      let s=await authCall(env,"/verify","POST",{token_hash,type:reqType});
      if(!sessionValid(s)&&reqType==="magiclink"){
        s=await authCall(env,"/verify","POST",{token_hash,type:"email"});
      }
      if(!sessionValid(s))return error("This setup link is invalid or expired. Ask your administrator for a new link.",403);
      const u=await verifiedIdentity(env,s.access_token);
      if(!u||!(invite?await pendingIdentity(db,u,invite):await activeIdentity(env,db,u))){
        try{await authCall(env,"/logout?scope=local","POST",undefined,s.access_token)}catch{}
        return error("This account is not authorised. Ask your administrator for a new link.",403);
      }
      const updated=await authCall(env,"/user","PUT",{password},s.access_token);
      if(!updated)return error("Password could not be set. Ask your administrator for a replacement link.",400);
      const role=await activeRole(env,db,u);
      const security=role?securityRequirements(u,role,env.WORKSPACE_OWNER_EMAIL):null;
      return sessionResponse({ok:true,securityRequired:!!security&&(security.needsMfa||security.requiredRotation)},s);
    }
    return error("Unknown action.");
  }catch{return error("Authentication service is temporarily unavailable. Please try again.",503)}
}
