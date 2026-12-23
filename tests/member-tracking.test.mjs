import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { issueSession } from "../server/toolbox-auth.mjs";
import { handleMemberTracking } from "../server/member-tracking.mjs";
import { normalizeRecords,mergeBackup,localDate,periodOf,setTaskPending } from "../apps/member-tracking/model.mjs";

const example = {
  id:"record-a",names:["Test Member"],date:"2026-12-22",time:"10:30",deposit:false,
  pending:["deposit","contract"],customTasks:[{text:"Test task",pending:true}],
  notes:"Fixture only",completed:false,createdAt:"2026-12-21T00:00:00.000Z",updatedAt:"2026-12-21T00:00:00.000Z",
};
test("original-format backups preserve multiple names, pending tasks, and completion; merges keep newer records",()=>{
  assert.deepEqual(normalizeRecords([example]),[example]);
  const other={...example,id:"other",names:["A","B"],completed:true};
  const newer={...example,deposit:true,pending:["contract"],updatedAt:"2026-12-22T00:00:00.000Z"};
  assert.deepEqual(mergeBackup([newer],[example,other]),[newer,other]);
  assert.throws(()=>normalizeRecords([example,example]));
  assert.throws(()=>normalizeRecords([{...example,date:"2026-02-30"}]));
  assert.equal(localDate(new Date("2026-12-21T17:00:00Z")),"2026-12-22");
  assert.equal(periodOf(example,new Date("2026-12-22T03:00:00Z")),"overdue");
  assert.equal(periodOf(example,new Date("2026-12-22T01:00:00Z")),"today");
});

test("private member API persists synced records, rejects unauthorized or stale writes, and keeps data separate",async()=>{
  const sql = new DatabaseSync(":memory:");
  sql.exec(readFileSync(new URL("../server/member-tracking.sql",import.meta.url),"utf8"));
  const env = {TOOLBOX_PASSWORD:"test-password",TOOLBOX_SESSION_SECRET:"fixture secret with at least 32 characters",
    MEMBER_TRACKING_DB:{prepare(query){
      const statement=sql.prepare(query);
      return {first:()=>statement.get(),bind:(...args)=>({first:()=>statement.get(...args)})};
    }}};
  const origin="https://example.test",url=origin+"/api/member-tracking";
  try{
    assert.equal((await handleMemberTracking(new Request(url),env)).status,401);
    const cookie="__Host-toolbox-session="+await issueSession(env,origin);
    const read=()=>handleMemberTracking(new Request(url,{headers:{cookie}}),env);
    const write=(revision,records,source=origin)=>handleMemberTracking(new Request(url,{
      method:"PUT",headers:{cookie,origin:source,"Content-Type":"application/json"},body:JSON.stringify({revision,records}),
    }),env);
    assert.deepEqual(await (await read()).json(),{revision:0,records:[]});
    assert.equal((await write(0,[example],"https://other.test")).status,403);
    assert.equal((await write(0,[example,example])).status,400);
    assert.deepEqual(await (await write(0,[example])).json(),{revision:1});
    assert.equal((await write(0,[])).status,409);
    const changed={...example,completed:true};
    assert.deepEqual(await (await write(1,[changed])).json(),{revision:2});
    assert.equal((await write(1,[example])).status,409);
    const response=await read();
    assert.match(response.headers.get("Cache-Control"),/no-store/);
    assert.deepEqual(await response.json(),{revision:2,records:[changed]});
    assert.equal((await handleMemberTracking(new Request(url,{headers:{cookie}}),{...env,MEMBER_TRACKING_DB:undefined})).status,503);
    assert.deepEqual(await (await write(2,[])).json(),{revision:3});
  }finally{sql.close();}
});

test("the integrated interface keeps backup actions, removes local-only persistence and old offline worker",()=>{
  const html=readFileSync(new URL("../apps/member-tracking/index.html",import.meta.url),"utf8");
  assert.match(html,/href="\/"[^>]*>工具箱/);
  assert.match(html,/fetch\('\/api\/member-tracking'/);
  assert.match(html,/mergeBackup\(records,imported\)/);
  assert.doesNotMatch(html,/localStorage|sessionStorage|register\('\.[/]sw\.js'/);
});

test("compact cards keep edit and full notes available without a separate footer",()=>{
  const html=readFileSync(new URL("../apps/member-tracking/index.html",import.meta.url),"utf8");
  const card=html.slice(html.indexOf("function renderCard("),html.indexOf("function render(){"));
  assert.doesNotMatch(card,/record-footer/);
  assert.match(html,/\.record-head\{display:grid;grid-template-columns:[^}]+grid-template-rows:auto auto/);
  assert.match(card,/head\.append\(name,make\('span','due-tag '\+g,dueLabel\(r,now\)\),when,edit\)/);
  assert.match(card,/edit\.addEventListener\('click',\(\)=>openEditor\(r\.id\)\)/);
  assert.match(card,/make\('p','record-note',r\.notes\)/);
  assert.match(html,/\$\('notes'\)\.value=r\?r\.notes:''/);
  assert.match(html,/\$\('filterNote'\)\.hidden=!query&&!filterPeriod/);
});

test("quick confirmation toggles preserve other tasks, payment state and record completion",()=>{
  const now=new Date("2026-12-22T02:00:00.000Z");
  const checked=setTaskPending(example,"standard","deposit",false,now);
  assert.deepEqual(checked,{...example,pending:["contract"],updatedAt:now.toISOString()});
  assert.equal(checked.deposit,false);
  assert.deepEqual(setTaskPending(checked,"standard","deposit",true,now).pending,["contract","deposit"]);
  const custom=setTaskPending(checked,"custom","Test task",false,now);
  assert.deepEqual(custom.customTasks,[{text:"Test task",pending:false}]);
  assert.deepEqual(custom.pending,checked.pending);
  assert.equal(setTaskPending(custom,"custom","Test task",true,now).customTasks[0].pending,true);
  const completed={...example,completed:true};
  assert.equal(setTaskPending(completed,"standard","contract",false,now).completed,true);
  assert.throws(()=>setTaskPending({...example,deposit:true},"standard","deposit",true,now));
  assert.throws(()=>setTaskPending(example,"custom","missing",false,now));
  assert.deepEqual(example.pending,["deposit","contract"]);
});
