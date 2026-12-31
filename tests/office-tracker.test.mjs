import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import { BoardConflict, changeBoard, cleaningRoster, columnSignature, columnWidth, deadlineColumnId, emptyBoard, moveRowOrder, officeDayKey, pastOfficeDeadline, previewExcelPaste, rowLabel } from '../apps/office-tracker/model.mjs';
import { issueSession } from '../server/toolbox-auth.mjs';
import { handleOfficeTracker, OFFICE_PATH } from '../server/office-tracker.mjs';
import { officeUndoRecord, undoOfficeEdit } from '../server/office-history.mjs';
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

test('Excel paste supports column headers, quotes, multiline notes, and one-column lists after reordering',()=>{
  const columns=[...emptyBoard().columns.reverse(),{id:'extra',name:'分店'}], roster=cleaningRoster(names);
  const excel='\uFEFF分店\t處理事項\t備註\t是否完成\t負責人\r\n內湖\t工作一\t"第一行\r\n第二行\t含有""引號"""\t已完成\tTEST CREW\r\n瑞光\t工作二\t\t\t\r\n';
  const paste=previewExcelPaste(excel,columns,roster);
  assert.deepEqual(paste.rows,[
    {extra:'內湖',title:'工作一',notes:'第一行\n第二行\t含有"引號"',status:'done',assignee:'測試同仁'},
    {extra:'瑞光',title:'工作二',notes:'',status:'pending',assignee:''},
  ]);
  assert.equal(previewExcelPaste('備註文本\t待處理\tSecond\t事項\t內湖',columns,roster).rows[0].title,'事項');
  assert.deepEqual(previewExcelPaste('事項一\n\n事項二',columns,roster).rows,[{title:'事項一',status:'pending'},{title:'事項二',status:'pending'}]);
  assert.throws(()=>previewExcelPaste('處理事項\t負責人\n工作\tInactive',columns,roster),/第 2 列.*負責人/);
  assert.throws(()=>previewExcelPaste('處理事項\t未知\n工作\t資料',columns,roster),/找不到欄名/);
  assert.throws(()=>previewExcelPaste('處理事項\t是否完成\n工作\t不明',columns,roster),/完成狀態/);
  assert.throws(()=>previewExcelPaste('處理事項\n"未閉合',columns,roster),/引號/);
});

test('the student and full-name owner format works as Excel TSV or a Markdown table',()=>{
  const work=[['Luke   Chen','Luke'],['Oscar   Yeh','Oscar'],['Brian   Huang','Brian'],['A-Lin Lin','A-Lin'],['Andrew Wang','Andrew'],['Otton Zheng','Otton'],['Jazzy Lin','Jazzy'],['CL Kang','阿康'],['CL Kang','阿康'],['Brian Huang','Brian']];
  const roster=[...new Set(work.map(([,name])=>name))].map((name,i)=>({id:'test-'+i,name}));
  const rows=work.map(([name],i)=>[`學生 ${i+1}${i===5?'\u00a0':''}`,name]);
  const tsv=[['學生名稱','負責人'],...rows].map(cells=>cells.join('\t')).join('\r\n');
  const markdown=[['學生名稱','負責人'],[':---','---:'],...rows].map(cells=>'| '+cells.join(' | ')+' |').join('\n');
  const columns=emptyBoard().columns.reverse();
  for(const source of [tsv,markdown]){
    const paste=previewExcelPaste(source,columns,roster);
    assert.deepEqual(paste.labels,['學生名稱','負責人']);
    assert.deepEqual(paste.mapping,['title','assignee']);
    assert.deepEqual(paste.rows.map(row=>row.title),work.map((_,i)=>'學生 '+(i+1)));
    assert.deepEqual(paste.rows.map(row=>roster.find(person=>person.id===row.assignee).name),work.map(([,name])=>name));
    assert.ok(paste.rows.every(row=>row.status==='pending'&&!Object.hasOwn(row,'notes')));
  }
  const exact=previewExcelPaste(tsv,columns,[...roster,{id:'exact-cl',name:'CL Kang'}]);
  assert.equal(exact.rows[7].assignee,'exact-cl');
  assert.throws(()=>previewExcelPaste(tsv,columns,[...roster,{id:'also-luke',name:'Luke'}]),/第 2 列.*多個符合/);
  assert.throws(()=>previewExcelPaste(tsv,columns,roster.filter(person=>person.name!=='阿康')),/第 9 列.*找不到負責人/);
});

test('a matching custom student column takes precedence, and student-only rows remain editable',()=>{
  const roster=cleaningRoster(names);
  const board=changeBoard(emptyBoard(),{type:'add-column',name:'學生名稱'},{newId:'student'});
  const source='負責人\t學生名稱\nSecond\t測試學生';
  const {rows,mapping}=previewExcelPaste(source,board.columns,roster);
  assert.deepEqual(mapping,['assignee','student']);
  assert.deepEqual(rows,[{assignee:'crew-2',student:'測試學生',status:'pending'}]);
  const saved=changeBoard(board,{type:'paste-rows',expected:columnSignature(board.columns),rows},{roster,newId:'paste'});
  assert.equal(saved.rows[0].values.title,undefined);
  assert.equal(rowLabel(saved.rows[0],saved.columns),'測試學生');
  const command={type:'cell',row:saved.rows[0].id,column:'status',expected:'pending',value:'done'};
  assert.equal(changeBoard(saved,command).rows[0].values.status,'done');
  assert.throws(()=>changeBoard(saved,{...command,column:'student',expected:'測試學生',value:''}),/至少填一欄/);
});

test('column width and rename keep the same ID and existing row data',()=>{
  let board=changeBoard(emptyBoard(),{type:'add-column',name:'學生名稱'},{newId:'student'});
  board=changeBoard(board,{type:'add-column',name:'分店'},{newId:'store'});
  board=changeBoard(board,{type:'add-column',name:'日期'},{newId:'date'});
  board=changeBoard(board,{type:'paste-rows',expected:columnSignature(board.columns),rows:[{student:'測試',store:'內湖',date:'1/20',status:'pending'}]},{newId:'row'});
  const expected=columnWidth(board.columns[0]);
  const resized=changeBoard(board,{type:'resize-column',column:'title',width:320,expected});
  assert.equal(columnWidth(resized.columns[0]),320);
  assert.throws(()=>changeBoard(resized,{type:'resize-column',column:'title',width:321,expected}),BoardConflict);
  assert.throws(()=>changeBoard(resized,{type:'resize-column',column:'title',width:641,expected:320}),/超出/);
  const renamed=changeBoard(resized,{type:'rename-column',column:'store',expected:'分店',name:'門市'});
  assert.equal(renamed.columns.find(col=>col.id==='store').name,'門市');
  assert.deepEqual(renamed.rows,resized.rows);
  assert.equal(renamed.columns[0].width,320);
  assert.throws(()=>changeBoard(renamed,{type:'delete-column',column:'title'}),/固定欄位/);
  const trimmed=changeBoard(renamed,{type:'delete-column',column:'store'});
  assert.deepEqual(trimmed.rows[0].values,{student:'測試',date:'1/20',status:'pending'});
  assert.equal(trimmed.columns.length,6);
});

test('batch row removal leaves every column unchanged and never deletes only part of a stale selection',()=>{
  const start=changeBoard(emptyBoard(),{type:'add-column',name:'附件'},{newId:'attachment'});
  const board=changeBoard(start,{type:'paste-rows',expected:columnSignature(start.columns),rows:[
    {title:'One',status:'pending'}, {title:'Two',status:'done'}, {title:'Keep',status:'pending',attachment:'A'},
  ]},{newId:'row'});
  assert.throws(()=>changeBoard(board,{type:'delete-rows',rows:['row-0','stale']}),BoardConflict);
  assert.throws(()=>changeBoard(board,{type:'delete-rows',rows:['row-0','row-0']}),/選擇/);
  const trimmed=changeBoard(board,{type:'delete-rows',rows:['row-0','row-1']});
  assert.deepEqual(trimmed.columns,board.columns);
  assert.deepEqual(trimmed.rows,[board.rows[2]]);
  assert.equal(board.rows.length,3);
});

async function fixture(t) {
  const db=new DatabaseSync(':memory:');t.after(()=>db.close());
  const env={TOOLBOX_PASSWORD:'test password',TOOLBOX_SESSION_SECRET:'secret only used in office tracker test',MEMBER_TRACKING_DB:{
    prepare(sql){
      const statement=db.prepare(sql);
      const bind=(...args)=>({first:()=>statement.get(...args),run:()=>statement.run(...args),all:()=>({results:statement.all(...args)})});
      return {...bind(),bind};
    },
    async batch(statements){
      db.exec('BEGIN');
      try { const results=statements.map(statement=>statement.all());db.exec('COMMIT');return results; }
      catch(error){db.exec('ROLLBACK');throw error;}
    },
  }};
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
  for (const type of ['add-row','delete-row','delete-rows','add-column','rename-column','delete-column','resize-column','order-columns','order-rows','paste-rows']) {
    assert.equal((await request(guest,{action:'change',command:{type}})).status,403,type);
  }
  const both=owner+'; '+guest;
  assert.equal(new URL(created.url).searchParams.get('share'),'1');
  assert.equal((await (await request(both,undefined,'?share=1')).json()).role,'guest');
  assert.equal((await (await request(both)).json()).role,'owner');
  assert.equal((await request(both,{action:'change',command:{type:'delete-rows',rows:['row']}},'?share=1')).status,403);
  assert.equal((await request(both,{action:'undo',expected:1},'?share=1')).status,403);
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

test('guests can edit only status and notes while owners can edit assignments and other cells',async t=>{
  const {request,owner,rosterRequests}=await fixture(t);
  const created=await (await request(owner,{action:'share'})).json();
  const token=new URLSearchParams(new URL(created.url).hash.slice(1)).get('access');
  const guest=(await request('',{action:'join',token})).headers.get('Set-Cookie').split(';')[0];
  const edit=(cookie,command)=>request(cookie,{action:'change',command});
  const row=(await (await edit(owner,{type:'add-row',title:'Shared work'})).json()).board.rows[0].id;
  const columns=(await (await edit(owner,{type:'add-column',name:'Extra'})).json()).board.columns;
  const extra=columns.at(-1).id;
  const results=await Promise.all([
    edit(owner,{type:'cell',row,column:'assignee',expected:'',value:'測試同仁'}),
    edit(guest,{type:'cell',row,column:'status',expected:'pending',value:'done'}),
  ]);
  assert.deepEqual(results.map(result=>result.status),[200,200]);
  const reads=rosterRequests();
  for(const [column,expected,value] of [['assignee','測試同仁','crew-2'],['title','Shared work','Changed'],[extra,'','Changed']]){
    const command={type:'cell',row,column,expected,value};
    assert.equal((await edit(guest,command)).status,403,column);
    assert.equal((await request(owner+'; '+guest,{action:'change',command},'?share=1')).status,403,column);
  }
  assert.equal(rosterRequests(),reads);
  assert.equal((await edit(owner,{type:'cell',row,column:'assignee',expected:'測試同仁',value:'old'})).status,400);
  assert.equal((await edit(owner,{type:'cell',row,column:extra,expected:'',value:'Owner value'})).status,200);
  assert.equal((await edit(guest,{type:'cell',row,column:'notes',expected:'',value:'Guest note'})).status,200);
  assert.equal((await edit(guest,{type:'cell',row,column:'status',expected:'pending',value:'pending'})).status,409);
  const shared=(await (await request(guest)).json()).board.rows[0];
  assert.deepEqual(shared.values,{title:'Shared work',status:'done',assignee:'測試同仁',[extra]:'Owner value',notes:'Guest note'});
  assert.equal(shared.assigneeName,'Test Crew');
});

test('deadline detection uses the full Taipei calendar day and ignores unrelated or invalid dates',()=>{
  const columns=[{id:'unrelated',name:'日期'},{id:'alias',name:'期限'},{id:'due',name:'截止日期'}];
  const id=deadlineColumnId(columns);
  assert.equal(id,'due');
  assert.equal(deadlineColumnId(columns.slice(0,1)),null);
  const justBefore=officeDayKey(new Date('2026-06-16T15:59:59Z'));
  const midnight=officeDayKey(new Date('2026-06-16T16:00:00Z'));
  assert.equal(justBefore,'2026-06-16');assert.equal(midnight,'2026-06-17');
  for(const due of ['2026-06-16','2026/6/16','２０２６年６月１６日']){
    const row={values:{due}};
    assert.equal(pastOfficeDeadline(row,id,justBefore),false);
    assert.equal(pastOfficeDeadline(row,id,midnight),true);
  }
  for(const due of ['2026/2/30','06/16','未知',''])assert.equal(pastOfficeDeadline({values:{due}},id,midnight),false);
});

test('a pending row past its deadline locks only its status on the share link',async t=>{
  const {request,owner}=await fixture(t);
  const created=await (await request(owner,{action:'share'})).json();
  const token=new URLSearchParams(new URL(created.url).hash.slice(1)).get('access');
  const guest=(await request('',{action:'join',token})).headers.get('Set-Cookie').split(';')[0];
  const edit=(cookie,command,query='')=>request(cookie,{action:'change',command},query);
  const {board}=await (await edit(owner,{type:'add-column',name:'截止日期'})).json();
  const id=board.columns.at(-1).id;
  const {board:saved}=await (await edit(owner,{type:'paste-rows',expected:columnSignature(board.columns),rows:[
    {title:'Past due',status:'pending',[id]:'2000/1/1'},{title:'Due today',status:'pending',[id]:officeDayKey()},
    {title:'Already done',status:'done',[id]:'2000/1/1'},
  ]})).json();
  const [late,today,done]=saved.rows;
  const complete=row=>({type:'cell',row:row.id,column:'status',expected:'pending',value:'done'});
  assert.equal((await edit(guest,complete(late))).status,403);
  assert.equal((await edit(owner+'; '+guest,complete(late),'?share=1')).status,403);
  assert.equal((await edit(guest,{type:'cell',row:late.id,column:'notes',expected:'',value:'Still editable'})).status,200);
  assert.equal((await edit(guest,complete(today))).status,200);
  assert.equal((await edit(owner,complete(late))).status,200);
  const current=(await (await request(guest)).json()).board.rows;
  assert.ok(current.every(row=>row.values.status==='done'));
  assert.equal(current.find(row=>row.id===done.id).values.title,'Already done');
  assert.equal(current.find(row=>row.id===late.id).values.notes,'Still editable');
});

test('an owner can import multiple rows atomically and preserve previous records',async t=>{
  const {request,owner,rosterRequests}=await fixture(t);
  const edit=command=>request(owner,{action:'change',command});
  await edit({type:'add-row',title:'Existing'});
  const expected=columnSignature(emptyBoard().columns), rows=[{title:'New 1',status:'done',assignee:'測試同仁'},{title:'New 2',status:'pending'}];
  const response=await edit({type:'paste-rows',expected,rows});
  assert.equal(response.status,200);
  const saved=(await response.json()).board.rows;
  assert.deepEqual(saved.map(row=>row.values.title),['New 1','New 2','Existing']);
  assert.equal(saved[0].assigneeName,'Test Crew');
  assert.equal(new Set(saved.map(row=>row.id)).size,3);
  assert.equal(await (await edit({type:'paste-rows',expected:'wrong',rows})).status,409);
  assert.equal(await (await edit({type:'paste-rows',expected,rows:[{title:'Bad',status:'done',assignee:'old'}]})).status,400);
  assert.deepEqual((await (await request(owner)).json()).board.rows,saved);
  const reads=rosterRequests();
  assert.equal((await edit({type:'paste-rows',expected,rows:[{title:'Only title',status:'pending'}]})).status,200);
  assert.equal(rosterRequests(),reads);
});

test('row reorder saves stable IDs and undo preserves rows added later',()=>{
  const initial=emptyBoard();
  const before=changeBoard(initial,{type:'paste-rows',expected:columnSignature(initial.columns),rows:[
    {title:'One',status:'pending'},{title:'Two',status:'pending'},{title:'Three',status:'pending'},
  ]},{newId:'row'});
  const expected=before.rows.map(row=>row.id), order=moveRowOrder(expected,'row-0','row-2');
  const command={type:'order-rows',expected,order};
  const after=changeBoard(before,command);
  assert.deepEqual(after.rows.map(row=>row.id),['row-1','row-2','row-0']);
  assert.throws(()=>changeBoard(after,command),BoardConflict);
  const added=changeBoard(after,{type:'add-row',title:'New'},{newId:'new'});
  const undo=officeUndoRecord(before,after,command);
  assert.deepEqual(undoOfficeEdit(added,undo).rows.map(row=>row.id),['new',...expected]);
  const deletion={type:'delete-rows',rows:['row-0','row-2']};
  const deleted=changeBoard(before,deletion);
  assert.deepEqual(undoOfficeEdit(deleted,officeUndoRecord(before,deleted,deletion)),before);
});

test('the owner browser remembers at most ten entries, each call consumes only the latest one',async t=>{
  const {request,owner}=await fixture(t);
  const loaded=await request(owner);
  const editor=loaded.headers.get('Set-Cookie').split(';')[0];
  const device=owner+'; '+editor;
  const load=async()=> (await request(device)).json();
  assert.deepEqual((await loaded.json()).history,{count:0,latest:null});
  for(let index=0;index<12;index++){
    assert.equal((await request(device,{action:'change',command:{type:'add-row',title:'Entry '+index}})).status,200);
  }
  let current=await load();assert.equal(current.history.count,10);
  const last=current.history.latest;
  const reverted=await request(device,{action:'undo',expected:last});assert.equal(reverted.status,200);
  current=await reverted.json();
  assert.equal(current.board.rows.length,11);
  assert.equal(current.history.count,9);
  assert.equal((await request(device,{action:'undo',expected:last})).status,409);
  for(let index=9;index>0;index--){
    current=await (await request(device,{action:'undo',expected:current.history.latest})).json();
    assert.equal(current.history.count,index-1);
  }
  assert.deepEqual(current.board.rows.map(row=>row.values.title),['Entry 1','Entry 0']);
  assert.deepEqual((await (await request(owner)).json()).history,{count:0,latest:null});
});

test('owner undo preserves unrelated guest edits and rejects a conflict on the edited cell',async t=>{
  const {request,owner}=await fixture(t);
  const editor=(await request(owner)).headers.get('Set-Cookie').split(';')[0];
  const device=owner+'; '+editor;
  const created=await (await request(device,{action:'share'})).json();
  const token=new URLSearchParams(new URL(created.url).hash.slice(1)).get('access');
  const guest=(await request('',{action:'join',token})).headers.get('Set-Cookie').split(';')[0];
  const edit=(cookie,command)=>request(cookie,{action:'change',command});
  const row=(await (await edit(device,{type:'add-row',title:'Work'})).json()).board.rows[0].id;
  const cell=(column,expected,value)=>({type:'cell',row,column,expected,value});
  let change=await (await edit(device,cell('notes','','My note'))).json();
  await edit(guest,cell('status','pending','done'));
  const reverted=await (await request(device,{action:'undo',expected:change.history.latest})).json();
  assert.equal(reverted.board.rows[0].values.status,'done');
  assert.equal(reverted.board.rows[0].values.notes,undefined);
  change=await (await edit(device,cell('notes','','Other note'))).json();
  await edit(guest,cell('notes','Other note','Colleague note'));
  assert.equal((await request(device,{action:'undo',expected:change.history.latest})).status,409);
  const unchanged=await (await request(device)).json();
  assert.equal(unchanged.board.rows[0].values.notes,'Colleague note');
  assert.deepEqual(unchanged.history,change.history);
});
