import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { issueSession, protectToolbox } from '../server/toolbox-auth.mjs';
import { handleStaffParking } from '../server/staff-parking.mjs';

const origin = 'https://example.test';
const secrets = {
  TOOLBOX_PASSWORD: 'test-password',
  TOOLBOX_SESSION_SECRET: 'fixture secret with at least 32 characters',
};
const schema = readFileSync(new URL('../server/staff-parking.sql', import.meta.url), 'utf8');
function fixture() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(schema);
  const env = { ...secrets, STAFF_PARKING_DB: { prepare(sql) {
    const statement = sqlite.prepare(sql);
    return { first: () => statement.get(), bind: (...values) => ({ first: () => statement.get(...values) }) };
  } } };
  return { sqlite, env };
}
const endpoint = origin + '/api/staff-parking';
const state = {
  version: 5,
  events: [{ month:'2026-12', person:{
    id:'person-1', name:'Test', english:'', dept:'Lab',
    start:'2026-12', stop:'', discount:false, special:false,
    plates:[{value:'TEST-01'}], pauses:[],
  } }],
  singles:{}, closed:{}, meta:{},
};

test('parking API requires login and same-origin writes; no response is cached', async () => {
  const { sqlite, env } = fixture();
  try {
    const request = new Request(endpoint);
    const unauthed = await protectToolbox({ request, env, next: () => { throw Error('unauthorized handler reached'); } });
    assert.equal(unauthed.status, 401);
    assert.equal((await handleStaffParking(request, env)).status, 401);
    const cookie = '__Host-toolbox-session=' + await issueSession(env, origin);
    const read = await handleStaffParking(new Request(endpoint, {headers:{cookie}}), env);
    assert.match(read.headers.get('Cache-Control'), /no-store/);
    assert.deepEqual(await read.json(), {revision:0,state:null});
    const crossSite = new Request(endpoint,{method:'PUT',headers:{cookie,origin:'https://other.test'}});
    assert.equal((await handleStaffParking(crossSite, env)).status, 403);
    const configuredRequest = new Request(endpoint, {headers:{cookie}});
    assert.equal((await handleStaffParking(configuredRequest, secrets)).status, 503);
  } finally { sqlite.close(); }
});

test('parking storage allows one first upload and rejects stale concurrent saves atomically', async () => {
  const { sqlite, env } = fixture();
  try {
    const cookie = '__Host-toolbox-session=' + await issueSession(env, origin);
    const headers = {cookie, origin, 'Content-Type':'application/json'};
    const write = (revision,value) => handleStaffParking(new Request(endpoint,{method:'PUT',headers,body:JSON.stringify({revision,state:value})}),env);
    assert.equal((await write(0, { ...state, version: 4 })).status, 400);
    const created = await write(0,state);
    assert.deepEqual(await created.json(),{revision:1});
    assert.equal((await write(0,state)).status,409);
    const outcomes = await Promise.all([
      write(1,{...state,settings:{signature:'Device A'}}),
      write(1,{...state,settings:{signature:'Device B'}}),
    ]);
    assert.deepEqual(outcomes.map(r=>r.status).sort(),[200,409]);
    const read = await handleStaffParking(new Request(endpoint,{headers}),env);
    const latest = await read.json();
    assert.equal(latest.revision,2);
    assert.deepEqual(latest.state.events,state.events);
    assert.match(latest.state.settings.signature,/^Device [AB]$/);
    const overLimit = new Request(endpoint,{method:'PUT',headers,body:'x'.repeat(900_001)});
    assert.equal((await handleStaffParking(overLimit,env)).status,413);
  } finally { sqlite.close(); }
});
