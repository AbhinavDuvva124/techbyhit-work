import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {registerHooks} from 'node:module';
registerHooks({resolve(spec,ctx,next){if(spec.startsWith('.')&&!/\.[a-z]+$/i.test(spec))return next(spec+'.ts',ctx);return next(spec,ctx);}});
const {initialGrant,newPasswordValid,eligibleInitialGrant,provisionInitialAccount}=await import('../lib/initial-password.ts');
const email='manager@example.test',initial='Aa1B6-temp-test-password',grant={hash:createHash('sha256').update(initial).digest('hex'),expiresAt:'2030-01-01T00:00:00Z',role:'Manager',employeeId:'TBH-EMP-001'},config=JSON.stringify({[email]:grant});
test('initial password must match email, hash, and expiry',()=>{
 assert.deepEqual(initialGrant(config,email,initial,Date.parse('2029-01-01')),grant);
 assert.equal(initialGrant(config,email,'wrong'),null);
 assert.equal(initialGrant(config,'other@example.test',initial),null);
 assert.equal(initialGrant(config,email,initial,Date.parse('2030-01-01')),null);
 assert.equal(initialGrant('{',email,initial),null);
});
test('first account password must be different and at least twelve characters',()=>{
 assert.equal(newPasswordValid(initial,initial),false);
 assert.equal(newPasswordValid('short',initial),false);
 assert.equal(newPasswordValid('different-password-123',initial),true);
});
test('initial grant requires matching active employee profile and unlinked role',async()=>{
 const member={email,role:'Manager',employee_id:'TBH-EMP-001',user_id:null,active:0};
 const rows=[member],state={payload:JSON.stringify({employees:[{id:member.employee_id,email,status:'Active'}]})};
 const db={prepare:()=>({all:async()=>({results:rows}),first:async()=>state})};
 assert.equal(await eligibleInitialGrant(db,{},email,grant),true);
 member.user_id='supabase:existing';assert.equal(await eligibleInitialGrant(db,{},email,grant),false);
 member.user_id=null;member.role='HR';assert.equal(await eligibleInitialGrant(db,{},email,grant),false);
});
test('only configured owner can receive an Admin grant',async()=>{
 assert.equal(await eligibleInitialGrant({}, {WORKSPACE_OWNER_EMAIL:'owner@example.test'},'owner@example.test',{role:'Admin',employeeId:''}),true);
 assert.equal(await eligibleInitialGrant({}, {WORKSPACE_OWNER_EMAIL:'owner@example.test'},email,{role:'Admin',employeeId:''}),false);
});
test('duplicate provider account fails closed; no user update or activation',async()=>{
 const original=globalThis.fetch;let calls=0;
 globalThis.fetch=async(url,opts)=>{calls++;assert.match(String(url),/auth\/v1\/admin\/users$/);assert.equal(opts.method,'POST');return Response.json({error:'email already exists'},{status:422});};
 try{assert.equal(await provisionInitialAccount({SUPABASE_SECRET_KEY:'test'},email,'chosen-password',grant),false);assert.equal(calls,1)}finally{globalThis.fetch=original;}
});
