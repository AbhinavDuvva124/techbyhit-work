/** Server-only transport. The gateway accepts exactly the declared EMS operations. */
import { SUPABASE_URL } from "./supabase-config";
export const BRIDGE_URL=SUPABASE_URL+"/functions/v1/techbyhit-ems-backend";
export type BridgeOperation="db_batch"|"create_user"|"password_link"|"complete_initial_member"|"health"|"backup_put"|"backup_get"|"backup_relational"|"password_rotated"|"storage_sign_upload"|"storage_sign_download"|"storage_remove";
export function validBridgeToken(token:unknown):token is string{
  return typeof token==="string"&&/^[a-f0-9]{64}$/.test(token);
}
export async function bridgeRequest(token:string,operation:BridgeOperation,body:unknown,transport:typeof fetch=fetch){
  if(!validBridgeToken(token))throw Error("EMS backend credential is not configured.");
  return transport(BRIDGE_URL,{
    method:"POST",headers:{"Content-Type":"application/json","x-ems-backend-token":token},
    body:JSON.stringify({operation,body}),signal:AbortSignal.timeout(25000),cache:"no-store",redirect:"error"
  });
}
