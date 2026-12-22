import test from 'node:test';
import assert from 'node:assert/strict';
import {canAccept,invitationStatus,generateToken,hashToken} from '../lib/invitations.ts';
const now='2026-12-21T12:00:00.000Z';
const invite={id:'t',email:'employee@example.test',employee_id:'e1',role:'Employee',created_at:now,expires_at:'2026-12-28T12:00:00.000Z',accepted_at:null,revoked_at:null};
test('invite is scoped to exact normalized email',()=>{assert(canAccept(invite,' Employee@Example.Test ',now));assert(!canAccept(invite,'someone@example.test',now))});
test('used, revoked and expired invitations fail',()=>{for(const i of [{...invite,accepted_at:now},{...invite,revoked_at:now},{...invite,expires_at:now}])assert(!canAccept(i,invite.email,now));assert.equal(invitationStatus({...invite,expires_at:now},now),'Expired')});
test('never invite an administrator role',()=>assert(!canAccept({...invite,role:'Admin'},invite.email,now)));
test('token has 256 random bits and hash is deterministic',async()=>{const token=generateToken(),second=generateToken();assert.match(token,/^[a-f0-9]{64}$/);assert.notEqual(token,second);const hash=await hashToken(token);assert.equal(hash,await hashToken(token));assert.notEqual(hash,token)});
