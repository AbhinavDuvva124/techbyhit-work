import { env } from "../../../lib/runtime-env";
import { workspaceDatabase } from "../../../lib/database";
import { bridgeRequest, validBridgeToken } from "../../../lib/ems-bridge";
import { getChatGPTUser } from "../../chatgpt-auth";
import { createBackup, verifiedBackup, validateRecoverySnapshot } from "../../../lib/backup";
import { isSameOrigin } from "../../../lib/validation";
export const dynamic="force-dynamic";
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
async function authorize(){
 const u=await getChatGPTUser(),owner=env.WORKSPACE_OWNER_EMAIL?.trim().toLowerCase();
 return !!(u&&owner&&u.email.trim().toLowerCase()===owner);
}
async function list(db:D1Database){return (await db.prepare("SELECT id,created_at,source,revision,size_bytes,status FROM workspace_backups ORDER BY created_at DESC LIMIT 100").all()).results}
async function fetchRelationalSnapshot():Promise<Record<string,unknown>|null>{
 if(process.env.EMS_WORKPLACE_V2!=="true"||!validBridgeToken(env.EMS_BRIDGE_TOKEN))return null;
 const r=await bridgeRequest(env.EMS_BRIDGE_TOKEN,"backup_relational",{});
 if(!r.ok)return null;
 return (await r.json()) as Record<string,unknown>;
}
export async function GET(req:Request){
 try{
  if(!await authorize())return json({error:"Only the workspace owner can access backups."},403);
  const db=await workspaceDatabase(env);if(!db||!env.BUCKET)return json({error:"Backup storage is not configured."},503);
  const url=new URL(req.url);
  const id=url.searchParams.get("id");
  const verify=url.searchParams.get("verify")==="1";
  if(id){
   if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))return json({error:"Invalid backup identifier."},400);
   const row=await db.prepare("SELECT object_key,created_at FROM workspace_backups WHERE id=? AND status='Completed'").bind(id).first<{object_key:string;created_at:string}>();
   if(!row)return json({error:"Backup not found."},404);
   const object=await env.BUCKET.get(row.object_key);if(!object)return json({error:"Backup file unavailable."},404);
   let verified;try{verified=await verifiedBackup(object)}catch{return json({error:"Backup failed integrity verification. Use a different completed snapshot."},502)}
   if(verify){
     const report=await validateRecoverySnapshot(verified.text,object.customMetadata?.sha256);
     return json({verified:true,formatVersion:verified.formatVersion,hasRelational:verified.hasRelational,report});
   }
   return new Response(verified.text,{headers:{"Content-Type":"application/json","Content-Disposition":'attachment; filename="techbyhit-backup-'+row.created_at.slice(0,10)+'.json"',"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
  }
  return json({backups:await list(db)});
 }catch{return json({error:"Backup records could not be loaded."},500)}
}
export async function POST(req:Request){
 try{
  if(!await authorize())return json({error:"Only the workspace owner can create manual backups."},403);
  if(!isSameOrigin(req))return json({error:"Cross-origin writes are prohibited."},403);
  if(!req.headers.get("content-type")?.includes("application/json"))return json({error:"JSON required."},415);
  const db=await workspaceDatabase(env);if(!db||!env.BUCKET)return json({error:"Backup storage is not configured."},503);
  const result=await createBackup(db,env.BUCKET,"Manual",fetchRelationalSnapshot);
  return json({backups:await list(db),created:result.ok,formatVersion:(result as {formatVersion?:number}).formatVersion,warning:result.ok?undefined:"Snapshot failed. Check backup history."},result.ok?200:503);
 }catch{return json({error:"Backup request failed."},500)}
}
