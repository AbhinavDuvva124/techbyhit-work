export type Invite = { id:string; email:string; employee_id:string; role:string; token_hash?:string; created_at:string; expires_at:string; accepted_at:string|null; accepted_user_id?:string|null; revoked_at:string|null };
export const inviteRoles=["HR","Manager","Employee"] as const;
export const normalEmail=(email:string)=>email.trim().toLowerCase();
export function invitationStatus(i:Invite,now=new Date().toISOString()){
  if(i.accepted_at)return "Accepted";
  if(i.revoked_at)return "Revoked";
  return i.expires_at<=now?"Expired":"Pending";
}
export function canAccept(i:Invite,email:string,now=new Date().toISOString()){
  return invitationStatus(i,now)==="Pending"&&normalEmail(i.email)===normalEmail(email)&&inviteRoles.includes(i.role as any);
}
export async function hashToken(token:string){
  const b=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token));
  return Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,"0")).join("");
}
export function generateToken(){
  const bytes=crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes,x=>x.toString(16).padStart(2,"0")).join("");
}
