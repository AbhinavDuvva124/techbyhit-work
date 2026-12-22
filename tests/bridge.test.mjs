import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {stripTypeScriptTypes,registerHooks} from 'node:module';
registerHooks({resolve(spec,ctx,next){if(spec.startsWith('.')&&!/\.[a-z]+$/i.test(spec))return next(spec+'.ts',ctx);return next(spec,ctx);}});
const {bridgeRequest}=await import('../lib/ems-bridge.ts');
const {supabaseDatabase}=await import('../lib/database.ts');
const token='ab'.repeat(32),digest=createHash('sha256').update(token).digest('hex');
let handler;
globalThis.Deno={env:{get(k){return k==='SUPABASE_SECRET_KEYS'?JSON.stringify({techbyhit_ems_vercel:'sb_secret_mock_only'}):undefined}},serve(fn){handler=fn}};
const source=(await readFile(new URL('../supabase/functions/techbyhit-ems-backend/index.ts',import.meta.url),'utf8')).replace('__BRIDGE_TOKEN_SHA256__',digest);
await import('data:text/javascript;base64,'+Buffer.from(stripTypeScriptTypes(source)).toString('base64'));
function invoke(operation,body,secret=token){return handler(new Request('https://example.test',{method:'POST',headers:{'x-ems-backend-token':secret},body:JSON.stringify({operation,body})}))}
test('bridge uses only dedicated server credential and a fixed endpoint',async()=>{
 await assert.rejects(bridgeRequest('abc','health',{}),/credential/);
 await bridgeRequest(token,'health',{},async(url,opts)=>{
   assert.match(url,/\/functions\/v1\/techbyhit-ems-backend$/);
   assert.equal(opts.headers['x-ems-backend-token'],token);
   assert.equal(opts.redirect,'error');
   assert(!opts.body.includes(token));
   return Response.json({ready:true});
 });
});
test('bridge database adapter preserves the restricted batch protocol',async()=>{
 const db=supabaseDatabase('',async(url,opts)=>{
   assert.match(url,/\/functions\/v1\/techbyhit-ems-backend$/);
   assert.equal(JSON.parse(opts.body).operation,'db_batch');
   assert.deepEqual(JSON.parse(opts.body).body.operations,[{query:'SELECT payload FROM workspace_state WHERE id=1',args:[]}]);
   return Response.json([{success:true,results:[{payload:{company:'QA'}}],meta:{changes:0}}]);
 },token);
 assert.deepEqual(await db.prepare('SELECT payload FROM workspace_state WHERE id=1').first(),{payload:'{"company":"QA"}'});
});
test('edge rejects invalid credentials before privileged requests and rejects unknown operations',async()=>{
 assert.equal((await invoke('health',{},'ff'.repeat(32))).status,401);
 assert.equal((await invoke('arbitrary_url',{url:'https://example.test'})).status,400);
 assert.equal((await invoke('db_batch',{operations:[]})).status,400);
});
test('readiness does not expose workspace or service secrets',async()=>{
 const prev=globalThis.fetch;
 globalThis.fetch=async(url,opts)=>{
  assert.match(url,/\/rest\/v1\/rpc\/ems_batch$/);
  assert.equal(opts.headers.apikey,'sb_secret_mock_only');
  return Response.json([{success:true,results:[{payload:{employees:[{name:'Sensitive'}]}}]}]);
 };
 try{const r=await invoke('health',{});assert.equal(r.status,200); assert.deepEqual(await r.json(),{ready:true})}finally{globalThis.fetch=prev}
});
test('gateway prevents provisioning a user outside existing EMS employee directory',async()=>{
 const prev=globalThis.fetch;let calls=0;
 globalThis.fetch=async(url)=>{calls++;assert.match(url,/\/rest\/v1\/rpc\/ems_batch$/);return Response.json([{success:true,results:[{payload:{employees:[{email:'allowed@example.test',status:'Active'}]}}]}])};
 try{assert.equal((await invoke('create_user',{email:'unknown@example.test',password:'a-long-password-1'})).status,403);assert.equal(calls,1)}finally{globalThis.fetch=prev}
});
test('gateway provisions only requested existing employee and strips auth metadata',async()=>{
 const prev=globalThis.fetch;
 globalThis.fetch=async(url,opts)=>{
  if(String(url).includes('/ems_batch'))return Response.json([{success:true,results:[{payload:{employees:[{email:'allowed@example.test',status:'Active'}]}}]}]);
  assert.match(url,/\/auth\/v1\/admin\/users$/);
  assert.deepEqual(JSON.parse(opts.body),{email:'allowed@example.test',password:'a-long-password-1',email_confirm:true});
  return Response.json({id:'mock-id',email:'allowed@example.test',app_metadata:{private:'hidden'}});
 };
 try{const r=await invoke('create_user',{email:'allowed@example.test',password:'a-long-password-1'});assert.equal(r.status,200);assert.deepEqual(await r.json(),{id:'mock-id',email:'allowed@example.test'})}finally{globalThis.fetch=prev}
});
test('Password-only gateway requires fresh same-account password proof before updating a password',async()=>{
 const previous=globalThis.fetch, id='12345678-1234-1234-1234-123456789012',other='12345678-1234-1234-1234-123456789013';
 const jwt=(sub,amr,aal='aal1')=>'header.'+Buffer.from(JSON.stringify({sub,amr,aal})).toString('base64url')+'.mock';
 const tokenA=jwt(id,[]), proof=jwt(id,[{method:'password',timestamp:Math.floor(Date.now()/1000)}]);
 let updates=0;
 globalThis.fetch=async(url,opts)=>{
  if(String(url).endsWith('/user')){
   const claims=JSON.parse(Buffer.from(opts.headers.Authorization.split('.')[1],'base64url').toString());
   return Response.json({id:claims.sub,email:'abhinavkumar89456@gmail.com'});
  }
  assert.match(url,/\/auth\/v1\/admin\/users\//);assert.equal(opts.method,'PUT');assert.ok(url.endsWith(id));updates++;return Response.json({ok:true});
 };
 try{
  const payload={access_token:tokenA,password:'a-new-unique-test-password'};
  assert.equal((await invoke('password_rotated',payload)).status,403);
  for(const bad of [jwt(other,[{method:'password',timestamp:Math.floor(Date.now()/1000)}]),jwt(id,[{method:'otp',timestamp:Math.floor(Date.now()/1000)}]),jwt(id,[{method:'password',timestamp:1}])])assert.equal((await invoke('password_rotated',{...payload,password_proof:bad})).status,403);
  assert.equal(updates,0);
  assert.equal((await invoke('password_rotated',{...payload,password_proof:proof})).status,200);assert.equal(updates,1);
 }finally{globalThis.fetch=previous}
});
