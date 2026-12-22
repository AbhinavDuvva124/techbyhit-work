import {test} from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
registerHooks({resolve(spec,ctx,next){if(spec.startsWith('.')&&!/\.[a-z]+$/i.test(spec))return next(spec+'.ts',ctx);return next(spec,ctx);}});
const {supabaseDatabase,encryptDatabaseKey,decryptDatabaseKey,workspaceDatabase,databaseConfig}=await import('../lib/database.ts');
test('Supabase adapter sends bound parameters and converts PostgreSQL JSON and dates',async()=>{
 const key='sb_secret_test_only_placeholder1234567890';
 const mock=async(url,options)=>{
  assert.equal(url,'https://fbjbieargezrbcndqgym.supabase.co/rest/v1/rpc/ems_batch');
  assert.equal(options.headers.apikey,key);assert(!options.body.includes(key));
  assert.equal(JSON.parse(options.body).operations[0].query,'SELECT payload, revision FROM workspace_state WHERE id=1');
  return Response.json([{results:[{payload:{company:'QA'},revision:0,created_at:'2026-12-21T12:00:00+00:00'}],meta:{changes:0},success:true}])
 };
 const db=supabaseDatabase(key,mock);
 const row=await db.prepare('SELECT payload, revision FROM workspace_state WHERE id=1').first();
 assert.equal(row.payload,'{"company":"QA"}');assert.equal(row.created_at,'2026-12-21T12:00:00.000Z');
});
test('connection fails closed for unsuccessful HTTP request and rejects publishable keys',async()=>{
 assert.throws(()=>supabaseDatabase('sb_publishable_test'),/secret API key/);
 const db=supabaseDatabase('sb_secret_test_only_placeholder1234567890',async()=>new Response('no',{status:401}));
 await assert.rejects(db.prepare('SELECT payload FROM workspace_state WHERE id=1').first(),/401/);
});
test('AES-GCM protects the saved key using a fresh nonce; wrong secret rejected',async()=>{
 const master='ab'.repeat(32),secret='sb_secret_test_only_placeholder1234567890';
 const a=await encryptDatabaseKey(secret,master),b=await encryptDatabaseKey(secret,master);
 assert.notEqual(a.iv,b.iv);assert(!a.ciphertext.includes(secret));
 assert.equal(await decryptDatabaseKey(a.ciphertext,a.iv,master),secret);
 await assert.rejects(decryptDatabaseKey(a.ciphertext,a.iv,'cd'.repeat(32)));
});
test('Vercel cannot fall back to a local or unconfigured database',async()=>{
 assert.equal(await workspaceDatabase({}),undefined);
 assert.equal(await workspaceDatabase({DB:{}}),undefined);
 assert.equal(await databaseConfig({}),null);
 assert.ok(await databaseConfig({SUPABASE_SECRET_KEY:'sb_secret_test_only_placeholder1234567890'}));
});
