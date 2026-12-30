import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import { BoardConflict, changeBoard, cleaningRoster, emptyBoard } from '../apps/office-tracker/model.mjs';
import { issueSession } from '../server/toolbox-auth.mjs';
import { handleOfficeTracker, OFFICE_PATH } from '../server/office-tracker.mjs';
import { onRequest } from '../functions/_middleware.js';

const origin='https://example.test';
const names={active:{id:'測試同仁',name:'Test Crew',order:1},inactive:{id:'old',name:'Inactive',active:false},extra:{id:'crew-2',name:'Second',order:0}};

test('office rows keep values by stable column ID when any column moves, and reject stale cell edits',()=>{
  const initial=emptyBoard();
  const withRow=changeBoard(initial,{type:'add-row',title:'New work'},{newId:'row-1'});
  const custom=changeBoard(withRow,{type:'add-column',name:'Extra'},{newId:'col-1'});
  const filled=changeBoard(custom,{type:'cell',row:'row-1',column:'col-1',expected:'',value:'Test text'});
  const reordered=changeBoard(filled,{type:'order-columns',expected:['title','assignee','status','notes','col-1'],order:['notes','col-1','title','status','assignee']});
  assert.equal(reordered.rows[0].values['col-1'],'Test text');
  assert.deepEqual(reordered.columns.map(col=>col.id),['notes','col-1','title','status','assignee']);
  assert.throws(()=>changeBoard(reordered,{type:'cell',row:'row-1',column:'col-1',expected:'',value:'Wrong'}),BoardConflict);
  assert.throws(()=>changeBoard(reordered,{type:'delete-column',column:'title'}));
  assert.deepEqual(initial,emptyBoard());
});

async function fixture(t) {
  const db=new DatabaseSync(':memory:');t.after(()=>db.close());
  const env={TOOLBOX_PASSWORD:'test password',TOOLBOX_SESSION_SECRET:'secret only used in office tracker test',MEMBER_TRACKING_DB:{prepare(sql){
    const statement=db.prepare(sql);
    return {first:()=>statement.get(),run:()=>statement.run(),bind:(...args)=>({first:()=>statement.get(...args),run:()=>statement.run(...args)})};
  }}};
  const owner='__Host-toolbox-session='+await issueSession(env,origin);
  let rosterRequests=0;
  const fetcher=async url=>{
    assert.match(url,/\/cleaningSchedule\/staff\.json$/);
    rosterRequests++;
    return Response.json(names);
  };
  const request=(cookie='',body,query='',source=origin)=>handleOfficeTracker(new Request(origin+OFFICE_PATH+'api'+query,{
    method:body?'POST':'GET',headers:{cookie,origin:source,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined,
  }),env,fetcher);
  return {request,owner,env,rosterRequests:()=>rosterRequests};
}

test('sharing links have access only to the office tracker and revocation blocks former guests',async t=>{
  const {request,owner,env,rosterRequests}=await fixture(t);
  assert.equal((await request()).status,401);
  assert.equal((await request('',undefined,'?view=roster')).status,401);
  assert.equal(rosterRequests(),0);
  assert.equal((await request(owner,{action:'share'},'','https://other.test')).status,403);
  const created=await (await request(owner,{action:'share'})).json(), token=new URLSearchParams(new URL(created.url).hash.slice(1)).get('access');
  const joined=await request('',{action:'join',token});
  assert.equal(joined.status,200);
  const cookie=joined.headers.get('Set-Cookie');
  assert.match(cookie,/Path=\/apps\/office-tracker\/; HttpOnly; Secure/);
  assert.match(joined.headers.get('Cache-Control'),/no-store/);
  const guest=cookie.split(';')[0];
  assert.equal((await request(guest,{action:'share'})).status,403);
  assert.equal((await (await request(guest)).json()).role,'guest');
  const roster=await (await request(guest,undefined,'?view=roster')).json();
  assert.deepEqual(roster.people,cleaningRoster(names));
  assert.equal(roster.people[1].id,'測試同仁');
  const restricted=await onRequest({request:new Request(origin+'/apps/member-tracking/',{headers:{cookie:guest}}),env,next:()=>assert.fail('guest cannot pass toolbox auth')});
  assert.match(restricted.headers.get('Location'),/^\/login/);
  const app=await onRequest({request:new Request(origin+OFFICE_PATH,{headers:{cookie:guest}}),env,next:()=>new Response('office')});
  assert.equal(await app.text(),'office');
  assert.equal((await request(owner,{action:'revoke'})).status,200);
  assert.equal((await request(guest)).status,401);
  assert.equal((await request('',{action:'join',token})).status,401);
});

test('two devices edit different cells without replacing each other, and assignees use the live roster',async t=>{
  const {request,owner}=await fixture(t);
  const created=await (await request(owner,{action:'share'})).json();
  const token=new URLSearchParams(new URL(created.url).hash.slice(1)).get('access');
  const guest=(await request('',{action:'join',token})).headers.get('Set-Cookie').split(';')[0];
  const edit=(cookie,command)=>request(cookie,{action:'change',command});
  const row=(await (await edit(guest,{type:'add-row',title:'Shared work'})).json()).board.rows[0].id;
  const results=await Promise.all([
    edit(owner,{type:'cell',row,column:'assignee',expected:'',value:'測試同仁'}),
    edit(guest,{type:'cell',row,column:'status',expected:'pending',value:'done'}),
  ]);
  assert.deepEqual(results.map(result=>result.status),[200,200]);
  assert.equal((await edit(guest,{type:'cell',row,column:'assignee',expected:'測試同仁',value:'old'})).status,400);
  assert.equal((await edit(guest,{type:'cell',row,column:'status',expected:'pending',value:'pending'})).status,409);
  const shared=(await (await request(guest)).json()).board.rows[0];
  assert.deepEqual(shared.values,{title:'Shared work',status:'done',assignee:'測試同仁'});
  assert.equal(shared.assigneeName,'Test Crew');
});
