import { env } from "../../../lib/runtime-env";
import { workspaceDatabase } from "../../../lib/database";
import { bridgeRequest, validBridgeToken } from "../../../lib/ems-bridge";
import { checkRateLimit, clientIp } from "../../../lib/rate-limit";
import { isSameOrigin } from "../../../lib/validation";
import { ACCESS, cookieValue, verifiedIdentity, activeRole, securityRequirements, authCall, sessionValid, sessionResponse } from "../../../lib/employee-auth";
export const dynamic="force-dynamic";
const out=(data:unknown,status=200)=>sessionResponse(data,undefined,false,status);
async function context(req:Request){
  const access=cookieValue(req.headers.get("cookie"),ACCESS);
  const u=await verifiedIdentity(env,access);
  if(!u)return null;
  const db=await workspaceDatabase(env);if(!db)return null;
  const role=await activeRole(env,db,u);if(!role)return null;
  return {access,u,role,security:securityRequirements(u,role,env.WORKSPACE_OWNER_EMAIL)};
}
export async function GET(req:Request){
  try{const c=await context(req);return c?out({email:c.u.email,role:c.role,...c.security}):out({error:"Sign in again."},401)}
  catch{return out({error:"Account security unavailable."},503)}
}
const uuid=(v:unknown):v is string=>typeof v==="string"&&/^[0-9a-f-]{36}$/i.test(v);
export async function POST(req:Request){
  try{
    if(!isSameOrigin(req))return out({error:"Cross-origin request prohibited."},403);
    if(!req.headers.get("content-type")?.includes("application/json"))return out({error:"JSON required."},415);
    const raw=await req.text();if(raw.length>4000)return out({error:"Request too large."},413);
    let b:Record<string,unknown>;
    try{const parsed=JSON.parse(raw);if(!parsed||typeof parsed!=="object"||Array.isArray(parsed))return out({error:"Invalid request."},400);b=parsed as Record<string,unknown>;}catch{return out({error:"Invalid JSON request."},400);}
    const c=await context(req);if(!c)return out({error:"Sign in again."},401);
    const rl=checkRateLimit({key:`security:${clientIp(req)}:${c.u.userId}`,limit:15,windowMs:10*60_000,blockMs:5*60_000});
    if(!rl.allowed)return out({error:`Too many security requests. Try again in ${rl.retryAfterSeconds} seconds.`},429);
    const {u,access,security}=c;
    if(["enroll","verify"].includes(String(b.action))&&!security.mfaEnabled)return out({error:"Authenticator verification is temporarily paused."},403);
    if(b.action==="enroll"){
      if(u.factors.some(f=>f.status==="verified")&&u.aal!=="aal2")return out({error:"Verify your existing authenticator first."},403);
      if(u.factors.some(f=>f.status==="verified"))return out({error:"An authenticator is already enrolled."},409);
      // Clear only unverified setup attempts belonging to this same user.
      for(const f of u.factors.filter(f=>f.status==="unverified"&&f.factor_type==="totp"))await authCall(env,"/factors/"+f.id,"DELETE",undefined,access);
      const r=await authCall(env,"/factors","POST",{factor_type:"totp",issuer:"TechbyHIT One",friendly_name:"TechbyHIT authenticator"},access);
      if(!r||!uuid(r.id)||typeof r.totp?.uri!=="string"||!r.totp.uri.startsWith("otpauth://totp/")||typeof r.totp.secret!=="string")return out({error:"Authenticator enrollment unavailable."},503);
      return out({factorId:r.id,uri:r.totp.uri,secret:r.totp.secret});
    }
    if(b.action==="verify"){
      if(!uuid(b.factorId)||typeof b.code!=="string"||!/^\d{6}$/.test(b.code))return out({error:"Enter a six-digit authenticator code."},400);
      // Supabase itself enforces factor ownership for both calls.
      const challenge=await authCall(env,"/factors/"+b.factorId+"/challenge","POST",{},access);
      if(!challenge||!uuid(challenge.id))return out({error:"Authenticator challenge unavailable."},400);
      const s=await authCall(env,"/factors/"+b.factorId+"/verify","POST",{challenge_id:challenge.id,code:b.code},access);
      if(!sessionValid(s))return out({error:"Code not accepted. Try the current code."},400);
      const checked=await verifiedIdentity(env,s.access_token);
      if(!checked||checked.userId!==u.userId||checked.aal!=="aal2")return out({error:"Authenticator verification was not completed."},403);
      return sessionResponse({ok:true},s);
    }
    if(b.action==="change-password"){
      if(security.needsMfa)return out({error:"Complete authenticator verification first."},403);
      const current=b.currentPassword,password=b.password;
      if(typeof current!=="string"||current.length>256||typeof password!=="string"||password.length<12||password.length>128||password===current)return out({error:"Use a different password of at least 12 characters."},400);
      const checked=await authCall(env,"/token?grant_type=password","POST",{email:u.email,password:current});
      if(!sessionValid(checked))return out({error:"The current password is incorrect."},400);
      try {
        const proof=await verifiedIdentity(env,checked.access_token);
        if(!proof||proof.userId!==u.userId)return out({error:"Current password verification failed."},403);
        if(security.requiredRotation||(!security.mfaEnabled&&u.factors.some(f=>f.status==="verified"))){
          const bridge=env.EMS_BRIDGE_TOKEN;
          if(!validBridgeToken(bridge)||!(await bridgeRequest(bridge,"password_rotated",{access_token:access,password_proof:checked.access_token,password})).ok)return out({error:"Password change could not be completed. Choose a stronger password or try again."},503);
        }else if(!await authCall(env,"/user","PUT",{password},access))return out({error:"Password change rejected. Choose a stronger password or contact the administrator."},400);
      }finally{try{await authCall(env,"/logout?scope=local","POST",undefined,checked.access_token)}catch{}}
      // End all refresh sessions; client must sign in with the newly selected password.
      try{await authCall(env,"/logout?scope=global","POST",undefined,access)}catch{}
      return sessionResponse({ok:true,signedOut:true},undefined,true);
    }
    if(b.action==="signout-all"){
      try{await authCall(env,"/logout?scope=global","POST",undefined,access)}catch{}
      return sessionResponse({ok:true,signedOut:true},undefined,true);
    }
    return out({error:"Unknown security action."},400);
  }catch{return out({error:"Account security service unavailable."},503)}
}
