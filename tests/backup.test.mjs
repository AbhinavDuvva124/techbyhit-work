import test from 'node:test';
import assert from 'node:assert/strict';
import {backupPayload,createBackup,verifiedBackup,checksum} from '../lib/backup.ts';
const result=[{results:[{revision:5,payload:JSON.stringify({company:'Test',employees:[]})}]},{results:[{email:'qa@example.test',role:'Employee'}]},{results:[{id:'inv1',email:'qa@example.test',role:'Employee'}]},{results:[{action:'Updated records'}]}];
test('backup contains records and metadata, not token hashes',()=>{const p=backupPayload(result,'2026-12-21T00:00:00Z','test');assert.equal(p.revision,5);assert.equal(p.workspace.company,'Test');assert(!JSON.stringify(p).includes('token_hash'));assert.equal(p.members.length,1);});
test('automatic backup creates a private storage object and records success',async()=>{let object,log;const db={prepare:q=>({bind:(...v)=>({run:async()=>{log=v}}),q}),batch:async()=>result};const bucket={put:async(key,text,options)=>{object={key,text,options}},get:async()=>({text:async()=>object.text,customMetadata:object.options.customMetadata})};const res=await createBackup(db,bucket,'Workspace records updated');assert(res.ok);assert(object.key.startsWith('workspace-backups/'));assert.equal(JSON.parse(object.text).revision,5);assert.equal(log.at(-1),'Completed');});
test('backup failure recorded without deleting the primary data',async()=>{let log;const db={prepare:q=>({bind:(...v)=>({run:async()=>{log=v}}),q}),batch:async()=>result};const bucket={put:async()=>{throw Error('Storage unavailable')}};const res=await createBackup(db,bucket,'Workspace records updated');assert(!res.ok);assert.equal(log.at(-1),'Failed');});

test('backup checksum detects tampering and older snapshots remain readable',async()=>{
 const text=JSON.stringify(backupPayload(result,'2026-12-21T00:00:00Z','test'));const digest=await checksum(text);
 assert.equal((await verifiedBackup({text:async()=>text,customMetadata:{sha256:digest}})).verified,true);
 await assert.rejects(verifiedBackup({text:async()=>text+' ',customMetadata:{sha256:digest}}),/checksum/);
 assert.equal((await verifiedBackup({text:async()=>text,customMetadata:{}})).verified,false);
});
