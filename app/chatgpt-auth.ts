import { headers } from "next/headers";
import { env } from "../lib/runtime-env";
import { ACCESS, cookieValue, verifiedIdentity, activeRole, securityRequirements } from "../lib/employee-auth";
import { workspaceDatabase } from "../lib/database";
export type ChatGPTUser={userId:string;displayName:string;email:string;fullName:string|null};
// Never accept platform identity headers. Pending invitation identity is only used by the accept handler.
export async function getInvitationIdentity(){const h=await headers();return verifiedIdentity(env,cookieValue(h.get("cookie"),ACCESS));}
export async function getChatGPTUser():Promise<ChatGPTUser|null>{
 const u=await getInvitationIdentity();
 if(!u)return null;
 const role=u.email===env.WORKSPACE_OWNER_EMAIL?.trim().toLowerCase()?"Admin":await (async()=>{const db=await workspaceDatabase(env);return db?activeRole(env,db,u):null})();
 if(!role)return null;
 const requirements=securityRequirements(u,role,env.WORKSPACE_OWNER_EMAIL);
 return requirements.needsMfa||requirements.requiredRotation?null:u;
}
