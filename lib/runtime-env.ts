import { SUPABASE_URL } from "./database";
import { bridgeRequest, validBridgeToken } from "./ems-bridge";
// Only environment variables provisioned on the server are trusted.
const key=process.env.SUPABASE_SECRET_KEY;
const bucket=process.env.EMS_BACKUP_BUCKET;
function privateBackupBucket(secret:string,name:string):R2Bucket {
  if(!/^[a-zA-Z0-9_-]{1,100}$/.test(name))throw Error("Invalid backup bucket configuration.");
  const url=(path:string)=>SUPABASE_URL+"/storage/v1/object/"+encodeURIComponent(name)+"/"+path.split("/").map(encodeURIComponent).join("/");
  const headers={"apikey":secret,"Authorization":"Bearer "+secret};
  return {
    async put(path:string,body:string,options:any){
      // Wrap metadata with the encrypted-at-rest object so checksum verification survives migration.
      const response=await fetch(url(path),{method:"POST",headers:{...headers,"Content-Type":"application/json","x-upsert":"false"},body:JSON.stringify({body,metadata:options?.customMetadata}),signal:AbortSignal.timeout(20000),cache:"no-store"});
      if(!response.ok)throw Error("Backup object upload failed.");
      return null;
    },
    async get(path:string){
      const response=await fetch(url(path),{method:"GET",headers,signal:AbortSignal.timeout(20000),cache:"no-store"});
      if(response.status===404||response.status===400)return null;
      if(!response.ok)throw Error("Backup object download failed.");
      const payload=await response.json() as {body:string;metadata?:Record<string,string>};
      if(typeof payload.body!=="string")throw Error("Invalid backup envelope.");
      return {text:async()=>payload.body,customMetadata:payload.metadata};
    }
  } as unknown as R2Bucket;
}
function bridgeBackupBucket(token:string):R2Bucket {
  return {
    async put(path:string,body:string,options:any){
      const r=await bridgeRequest(token,"backup_put",{path,body,metadata:options?.customMetadata});
      if(!r.ok)throw Error("Private backup upload failed.");
      return null;
    },
    async get(path:string){
      const r=await bridgeRequest(token,"backup_get",{path});
      if(r.status===404)return null;
      if(!r.ok)throw Error("Private backup download failed.");
      const envelope=await r.json() as {body:string;metadata?:Record<string,string>};
      if(typeof envelope.body!=="string")throw Error("Invalid backup envelope.");
      return {text:async()=>envelope.body,customMetadata:envelope.metadata};
    }
  } as unknown as R2Bucket;
}
const bridge=process.env.EMS_BRIDGE_TOKEN;
export const env:Cloudflare.Env={
  SUPABASE_SECRET_KEY:key,
  EMS_BRIDGE_TOKEN:process.env.EMS_BRIDGE_TOKEN,
  EMS_SUPABASE_PUBLISHABLE_KEY:process.env.EMS_SUPABASE_PUBLISHABLE_KEY,
  WORKSPACE_OWNER_EMAIL:process.env.WORKSPACE_OWNER_EMAIL,
  ...(validBridgeToken(bridge)?{BUCKET:bridgeBackupBucket(bridge)}:key&&bucket?{BUCKET:privateBackupBucket(key,bucket)}:{})
};
