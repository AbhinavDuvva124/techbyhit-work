import {bridgeRequest,validBridgeToken} from "./ems-bridge";
type Result={results:Record<string,unknown>[];meta:{changes:number};success:boolean};
type Operation={query:string;args:unknown[]};
const normalize=(row:Record<string,unknown>)=>Object.fromEntries(Object.entries(row).map(([key,value])=>[key,key==="payload"&&typeof value==="object"&&value!==null?JSON.stringify(value):["created_at","updated_at","expires_at","accepted_at","revoked_at","time"].includes(key)&&typeof value==="string"?new Date(value).toISOString():value]));
import { SUPABASE_URL } from "./supabase-config";
export { SUPABASE_URL };
export class SupabaseRequestError extends Error {
  readonly status:number;
  constructor(status:number){super("Supabase database request failed ("+status+").");this.name="SupabaseRequestError";this.status=status;}
}
export function supabaseDatabase(key:string,transport:typeof fetch=fetch,bridgeToken?:string):D1Database{
  if(!validBridgeToken(bridgeToken)&&!/^sb_secret_[A-Za-z0-9_-]{20,200}$/.test(key))throw Error("A Supabase secret API key is required.");
  async function batch(ops:Operation[]):Promise<Result[]>{
    const response=validBridgeToken(bridgeToken)?await bridgeRequest(bridgeToken,"db_batch",{operations:ops},transport):await transport(SUPABASE_URL+"/rest/v1/rpc/ems_batch",{method:"POST",headers:{"Content-Type":"application/json","apikey":key},body:JSON.stringify({operations:ops}),signal:AbortSignal.timeout(20000),cache:"no-store"});
    if(!response.ok)throw new SupabaseRequestError(response.status);
    const results=await response.json() as Result[];
    if(!Array.isArray(results)||results.length!==ops.length||results.some(r=>!r.success||!Array.isArray(r.results)||!Number.isInteger(r.meta?.changes)))throw Error("Unexpected Supabase database response.");
    return results.map(r=>({...r,results:r.results.map(normalize)}));
  }
  const prepare=(query:string,args:unknown[]=[]):any=>{
    const op={query,args};
    return {op,bind:(...values:unknown[])=>prepare(query,values),
      all:async()=> (await batch([op]))[0],run:async()=> (await batch([op]))[0],
      first:async()=> (await batch([op]))[0].results[0]??null};
  };
  return {prepare,batch:(statements:any[])=>batch(statements.map(s=>s.op))} as unknown as D1Database;
}
const bytes=(hex:string)=>{if(!/^[a-f0-9]+$/.test(hex)||hex.length%2)throw Error("Malformed encrypted setting");return Uint8Array.from(hex.match(/../g)!,x=>parseInt(x,16))};
const hex=(b:Uint8Array)=>Array.from(b,x=>x.toString(16).padStart(2,"0")).join("");
async function encryptionKey(secret:string|undefined){
  if(!secret||!/^[a-f0-9]{64}$/.test(secret))throw Error("Database setup encryption is not configured.");
  return crypto.subtle.importKey("raw",bytes(secret),"AES-GCM",false,["encrypt","decrypt"]);
}
export async function encryptDatabaseKey(key:string,secret:string|undefined){
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const cipher=await crypto.subtle.encrypt({name:"AES-GCM",iv},await encryptionKey(secret),new TextEncoder().encode(key));
  return {iv:hex(iv),ciphertext:hex(new Uint8Array(cipher))};
}
export async function decryptDatabaseKey(ciphertext:string,iv:string,secret:string|undefined){
  const plain=await crypto.subtle.decrypt({name:"AES-GCM",iv:bytes(iv)},await encryptionKey(secret),bytes(ciphertext));
  return new TextDecoder().decode(plain);
}
export async function databaseConfig(env:Cloudflare.Env){
  return (validBridgeToken(env.EMS_BRIDGE_TOKEN)||env.SUPABASE_SECRET_KEY)?{configured:true}:null;
}
export async function workspaceDatabase(env:Cloudflare.Env):Promise<D1Database|undefined>{
  if(validBridgeToken(env.EMS_BRIDGE_TOKEN))return supabaseDatabase("",fetch,env.EMS_BRIDGE_TOKEN);
  if(!env.SUPABASE_SECRET_KEY)return undefined;
  return supabaseDatabase(env.SUPABASE_SECRET_KEY);
}
