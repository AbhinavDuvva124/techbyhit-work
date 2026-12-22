import {test} from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
let header=new Headers(),providerOk=true,confirmed=true,rotated=true,verifiedFactor=true;
globalThis.__vercelTestHeaders=()=>header;
globalThis.__vercelTestEnv={EMS_SUPABASE_PUBLISHABLE_KEY:'sb_publishable_test',WORKSPACE_OWNER_EMAIL:'owner@example.test'};
registerHooks({resolve(spec,ctx,next){
 if(spec==='next/headers')return{url:'data:text/javascript,export const headers=async()=>globalThis.__vercelTestHeaders()',shortCircuit:true};
 if(spec.endsWith('/runtime-env'))return{url:'data:text/javascript,export const env=globalThis.__vercelTestEnv',shortCircuit:true};
 if(spec.startsWith('.')&&!/\.[a-z]+$/i.test(spec))return next(spec+'.ts',ctx);
 return next(spec,ctx);
}});
const {getChatGPTUser}=await import('../app/chatgpt-auth.ts');
const {sessionResponse,ACCESS}=await import('../lib/employee-auth.ts');
globalThis.fetch=async()=>Response.json(providerOk?{id:'qa',email:'owner@example.test',email_confirmed_at:confirmed?'2026-12-22':null,app_metadata:{ems_password_rotation_v1:rotated},factors:verifiedFactor?[{id:'12345678-1234-1234-1234-123456789012',factor_type:'totp',status:'verified'}]:[]}:{error:'invalid'},{status:providerOk?200:401});
test('Vercel ignores attacker-controlled ChatGPT identity headers, even for owner',async()=>{
 header=new Headers({'oai-authenticated-user-id':'fake','oai-authenticated-user-email':'owner@example.test'});
 assert.equal(await getChatGPTUser(),null);
});
test('Only verified Supabase identities can enter; forged token is rejected',async()=>{
 header=new Headers({cookie:ACCESS+'=header.'+Buffer.from(JSON.stringify({sub:'qa',aal:'aal2'})).toString('base64url')+'.mock'});
 providerOk=false;assert.equal(await getChatGPTUser(),null);
 providerOk=true;confirmed=false;assert.equal(await getChatGPTUser(),null);
 confirmed=true;assert.equal((await getChatGPTUser()).userId,'supabase:qa');
});
test('Auth sessions contain secure HttpOnly cookies, no token in response',async()=>{
 const response=sessionResponse({ok:true},{access_token:'test-token',refresh_token:'test-refresh',expires_in:3600});
 assert.deepEqual(await response.json(),{ok:true});
 for(const c of response.headers.getSetCookie())assert.match(c,/Secure; HttpOnly; SameSite=Lax/);
});

test('Privileged accounts fail closed until verified MFA and password rotation when enabled',async()=>{
 process.env.EMS_REQUIRE_MFA='true';
 providerOk=true;confirmed=true;rotated=true;verifiedFactor=true;
 header=new Headers({cookie:ACCESS+'=header.'+Buffer.from(JSON.stringify({sub:'qa',aal:'aal1'})).toString('base64url')+'.mock'});
 assert.equal(await getChatGPTUser(),null);
 header=new Headers({cookie:ACCESS+'=header.'+Buffer.from(JSON.stringify({sub:'qa',aal:'aal2'})).toString('base64url')+'.mock'});
 rotated=false;assert.equal(await getChatGPTUser(),null);
 rotated=true;verifiedFactor=false;assert.equal(await getChatGPTUser(),null);
 verifiedFactor=true;assert.equal((await getChatGPTUser()).userId,'supabase:qa');
 delete process.env.EMS_REQUIRE_MFA;
});

test('Password-only mode permits verified AAL1 sessions but still requires old password rotation',async()=>{
 delete process.env.EMS_REQUIRE_MFA;providerOk=true;confirmed=true;rotated=true;verifiedFactor=true;
 header=new Headers({cookie:ACCESS+'=header.'+Buffer.from(JSON.stringify({sub:'qa',aal:'aal1'})).toString('base64url')+'.mock'});
 assert.equal((await getChatGPTUser()).userId,'supabase:qa');
 rotated=false;assert.equal(await getChatGPTUser(),null);rotated=true;
});
