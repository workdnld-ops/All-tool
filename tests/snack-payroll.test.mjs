import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {issueSession} from '../server/toolbox-auth.mjs';
import {handleSnackPayroll} from '../server/snack-payroll.mjs';
import {payrollRepository} from '../apps/snack-ledger/payroll.mjs';

const origin='https://example.test';
const saved={account:'000123',holder:'Test'};
const other={account:'000456',holder:'Another'};
const device=payroll=>({localStorage:{getItem:()=>JSON.stringify(payroll)}});
async function fixture(t) {
  const sqlite=new DatabaseSync(':memory:');
  t.after(()=>sqlite.close());
  const env={TOOLBOX_PASSWORD:'fixture password',TOOLBOX_SESSION_SECRET:'a fixture secret used only for testing',MEMBER_TRACKING_DB:{prepare(query){
    const stmt=sqlite.prepare(query);
    return {first:()=>stmt.get(),run:()=>stmt.run(),bind:(...values)=>({first:()=>stmt.get(...values)})};
  }}};
  const makeClient=async()=>{
    const cookie='__Host-toolbox-session='+await issueSession(env,origin);
    return (url,options={})=>handleSnackPayroll(new Request(origin+url,{...options,headers:{cookie,origin,...options.headers}}),env);
  };
  return {env,makeClient};
}

test('snack payroll is only available to signed-in devices and is not cached',async t=>{
  const {env,makeClient}=await fixture(t), url='/api/snack-payroll';
  assert.equal((await handleSnackPayroll(new Request(origin+url),env)).status,401);
  const client=await makeClient();
  const put=(payroll,source=origin)=>client(url,{method:'PUT',headers:{origin:source,'Content-Type':'application/json'},body:JSON.stringify({revision:0,payroll})});
  assert.equal((await put(saved,'https://other.test')).status,403);
  assert.equal((await put({...saved,account:123})).status,400);
  assert.equal((await put({...saved,holder:'x'.repeat(4500)})).status,400);
  const empty=await client(url);
  assert.match(empty.headers.get('Cache-Control'),/no-store/);
  assert.deepEqual(await empty.json(),{revision:0,payroll:null});
  assert.deepEqual(await (await put(saved)).json(),{revision:1,payroll:saved});
  assert.equal((await put(other)).status,409);
});

test('legacy payroll migrates only once, keeps leading zeroes, and later changes appear on the other device',async t=>{
  const {makeClient}=await fixture(t);
  const a=payrollRepository(await makeClient()), b=payrollRepository(await makeClient());
  assert.deepEqual(await a.load(device(saved)),{revision:1,payroll:saved});
  assert.deepEqual(await b.load(device(other)),{revision:1,payroll:saved});
  assert.deepEqual(await b.save(1,other),{revision:2,payroll:other});
  await assert.rejects(a.save(1,saved),{conflict:true});
  assert.deepEqual(await a.load(device(saved)),{revision:2,payroll:other});
});

test('simultaneous first-device migration returns the winning account to both devices',async t=>{
  const {makeClient}=await fixture(t);
  const a=payrollRepository(await makeClient()), b=payrollRepository(await makeClient());
  const [first,second]=await Promise.all([a.load(device(saved)),b.load(device(other))]);
  assert.equal(first.revision,1);
  assert.deepEqual(second,first);
});
