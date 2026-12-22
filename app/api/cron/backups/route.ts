import { timingSafeEqual } from "node:crypto";
import { env } from "../../../../lib/runtime-env";
import { workspaceDatabase } from "../../../../lib/database";
import { createBackup } from "../../../../lib/backup";
export const dynamic="force-dynamic";
export async function GET(req:Request){
 const secret=process.env.CRON_SECRET;
 const provided=req.headers.get("authorization")||"";
 const expected=secret?"Bearer "+secret:"";
 if(!secret||secret.length<32||Buffer.byteLength(provided)!==Buffer.byteLength(expected)||!timingSafeEqual(Buffer.from(provided),Buffer.from(expected)))return Response.json({error:"Unauthorized"},{status:401});
 try {
  const db=await workspaceDatabase(env);
  if(!db||!env.BUCKET)return Response.json({error:"Backup storage not configured"},{status:503});
  const result=await createBackup(db,env.BUCKET,"Scheduled");
  return Response.json({ok:result.ok},{status:result.ok?200:503,headers:{"Cache-Control":"no-store"}});
 }catch{return Response.json({error:"Backup unavailable"},{status:503})}
}
