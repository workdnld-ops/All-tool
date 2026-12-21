import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {applyCommand, checkRatio, countRoster, decodeState, fromRoster, payrollCopyText, previewLegacy, PURCHASE_NUMBERS, purchaseAllowance, purchaseDetails, purchaseNumberAvailability, purchaseTitle, remainingPurchaseCounts, rosterCopyText, rosterTotal, roundBudgetDisplay, splitBudget, summarizePurchases, validDate} from '../apps/snack-ledger/model.mjs';
import {CLOUD_PATH, createRepository} from '../apps/snack-ledger/storage.mjs';
import {swipeAxis} from '../apps/snack-ledger/entry-swipe.mjs';

const row = {store:'neihu', month:'2026-12', date:'2026-12-02', amount:42000, number:3, buyer:'', note:''};
const example = {
  tags:{n:{name:'內湖'},r:{name:'瑞光'}},
  active:{
    dec:{name:'2026/12月',snackBudget:{employeeCount:21,neihu:1050,ruiguang:2100},cards:{
      first:{content:'零食：餅乾',tagId:'n',date:'12/02',amount:420},
      missingDate:{content:'零食：飲料',tagId:'r',date:'',amount:42.5},
      ignored:{content:'零食：贈品',tagId:'n',amount:20,status:'excluded'},
      unassigned:{content:'零食',tagId:'unknown',amount:10},
      invalid:{content:'零食',tagId:'n',amount:0},
      other:{content:'文具',tagId:'n',amount:25},
    }},
    custom:{name:'活動',cards:{a:{content:'零食',tagId:'r',amount:50}}},
  },
  archived:{
    dec:{name:'2026/12月',cards:{obsolete:{content:'零食',tagId:'r',amount:1}}},
    nov:{name:'2026/11月',snackBudget:{employeeCount:20,perPerson:150,neihu:1000,ruiguang:2000},cards:{
      other:{content:'零食：堅果',tagId:'r',date:'11/8',amount:99},
    }},
  },
};

test('new ledger is empty; integer cents preserve 1:2 allocation, snapshots and zero budgets',()=>{
  let state = decodeState(null);
  assert.deepEqual(state.entries,{});
  assert.equal(state.rate,15000);
  assert.equal(countRoster(' 甲\t乙\r\n甲\r丙\n\n'),3);
  assert.deepEqual(fromRoster(2,20000),{count:2,rate:20000,neihu:13300,ruiguang:26700});
  state = applyCommand(state,{type:'roster',month:'2026-12',count:3});
  state = applyCommand(state,{type:'rate',amount:19999});
  assert.equal(state.budgets['2026-12'].rate,15000);
  state = applyCommand(state,{type:'budget',month:'2026-12',store:'ruiguang',amount:0});
  assert.deepEqual(state.budgets['2026-12'],{count:3,rate:15000,neihu:15000,ruiguang:0});
  assert.equal(state.rate,19999);
});

test('monthly budget ratios preserve the existing total and apply to future rosters for the selected month only',()=>{
  let state=applyCommand(null,{type:'roster',month:'2026-12',count:9});
  state=applyCommand(state,{type:'roster',month:'2026-11',count:8});
  const other=structuredClone(state.budgets['2026-11']);
  state=applyCommand(state,{type:'ratio',month:'2026-12',ratio:checkRatio('1.5','1')});
  assert.deepEqual(state.budgets['2026-12'],{count:9,rate:15000,neihu:81000,ruiguang:54000});
  assert.deepEqual(state.budgets['2026-11'],other);
  state=applyCommand(state,{type:'ratio',month:'2027-01',ratio:checkRatio('0','1')});
  assert.equal(state.budgets['2027-01'],undefined);
  assert.deepEqual(decodeState(JSON.parse(JSON.stringify(state))).ratios,state.ratios);
  state=applyCommand(state,{type:'roster',month:'2027-01',count:9});
  assert.deepEqual(state.budgets['2027-01'],{count:9,rate:15000,neihu:0,ruiguang:135000});
  state=applyCommand(state,{type:'roster',month:'2026-12',count:2});
  assert.deepEqual(state.budgets['2026-12'],{count:2,rate:15000,neihu:18000,ruiguang:12000});
  assert.deepEqual(splitBudget(1,checkRatio('1','1')),{neihu:0,ruiguang:1});
  assert.deepEqual(splitBudget(40001,checkRatio('3','7')),{neihu:12000,ruiguang:28001});
  for (const [a,b] of [['0','0'],['-1','2'],['','1'],['1.001','2'],['10001','1']]) {
    assert.throws(()=>checkRatio(a,b),/比例/);
  }
  assert.throws(()=>applyCommand(state,{type:'ratio',month:'2026-12',ratio:{neihu:0,ruiguang:0}}),/比例/);
});

test('independent staff groups preserve legacy budgets until complete and copy only the selected month counts',()=>{
  const month='2026-12';
  let state=applyCommand(null,{type:'roster',month,count:26});
  state=applyCommand(state,{type:'ratio',month,ratio:checkRatio('1','1')});
  const original=structuredClone(state.budgets[month]);
  const group=(month,group,count)=>({type:'rosterGroup',month,group,count});
  state=applyCommand(state,group(month,'fullTime',10));
  assert.deepEqual(state.budgets[month],original);
  assert.equal(rosterTotal(state.rosters[month]),null);
  assert.equal(rosterCopyText(state.rosters[month]),'');
  state=applyCommand(state,group(month,'partTime',15));
  assert.deepEqual(state.budgets[month],{count:25,rate:15000,neihu:187500,ruiguang:187500});
  assert.equal(rosterCopyText(state.rosters[month]),'總人數：25人\n正職：10人\n兼職：15人');
  state=applyCommand(state,group(month,'fullTime',11));
  assert.equal(rosterCopyText(state.rosters[month]),'總人數：26人\n正職：11人\n兼職：15人');
  state=applyCommand(state,group('2027-01','partTime',0));
  assert.equal(state.budgets['2027-01'],undefined);
  state=applyCommand(state,group('2027-01','fullTime',0));
  assert.equal(rosterCopyText(state.rosters['2027-01']),'總人數：0人\n正職：0人\n兼職：0人');
  assert.deepEqual(state.budgets['2027-01'],{count:0,rate:15000,neihu:0,ruiguang:0});
  assert.equal(state.budgets[month].count,26);
  assert.deepEqual(decodeState(JSON.parse(JSON.stringify(state))).rosters,state.rosters);
  assert.throws(()=>applyCommand(state,group(month,'other',20)),/名單/);
});

test('payroll copy produces six numbered lines and does not convert account digits into a number',()=>{
  assert.equal(payrollCopyText({account:'0000123456789',holder:'測試戶名'}),
    '1.合庫銀行\n2.006\n3.新店分行\n4.0084\n5.0000123456789\n6.測試戶名');
  assert.equal(payrollCopyText({account:123456789,holder:'測試戶名'}),'');
  assert.equal(payrollCopyText({account:'1234',holder:' '}),'');
});

test('snack tax text is editable independently of budgets, entries and the per-person rate',()=>{
  const original=applyCommand(null,{type:'roster',month:'2026-12',count:26});
  const text='測試店別\r\n統編 00000000\n';
  const updated=applyCommand(original,{type:'taxText',text});
  assert.deepEqual(updated,{...original,snackTaxText:text});
  assert.equal(decodeState(JSON.parse(JSON.stringify(updated))).snackTaxText,text);
  assert.equal(applyCommand(updated,{type:'taxText',text:''}).snackTaxText,'');
  assert.equal(applyCommand(updated,{type:'rate',amount:20000}).snackTaxText,text);
  assert.throws(()=>applyCommand(original,{type:'taxText',text:undefined}),/統編/);
});

test('whole-dollar allocation rounds one store and preserves the exact total including any cents',()=>{
  assert.deepEqual(splitBudget(10100,checkRatio('1','1')),{neihu:5100,ruiguang:5000});
  assert.deepEqual(splitBudget(10001,checkRatio('1','2')),{neihu:3300,ruiguang:6701});
  assert.deepEqual(splitBudget(10075,checkRatio('1000','1')),{neihu:10000,ruiguang:75});
  assert.deepEqual(splitBudget(10075,checkRatio('1','0')),{neihu:10075,ruiguang:0});
  for (const total of [0,100,15000,9999900]) {
    const shares=splitBudget(total,checkRatio('1','7'));
    assert.equal(shares.neihu%100,0);
    assert.equal(shares.ruiguang%100,0);
    assert.equal(shares.neihu+shares.ruiguang,total);
  }
  const saved=decodeState({version:1,rate:15000,budgets:{'2026-12':{neihu:40001,ruiguang:80001}}});
  const adjusted=applyCommand(saved,{type:'ratio',month:'2026-12',ratio:checkRatio('1','1')});
  assert.deepEqual(adjusted.budgets['2026-12'],{neihu:60000,ruiguang:60002});
  assert.deepEqual(saved.budgets['2026-12'],{neihu:40001,ruiguang:80001});
});

test('monthly allowance divides each store balance by purchases left out of four',()=>{
  const neihuSecond={...row,date:'2026-12-09',number:4};
  const ruiguangFirst={...row,store:'ruiguang',number:1};
  assert.deepEqual(remainingPurchaseCounts([]),{neihu:4,ruiguang:4});
  const remaining=remainingPurchaseCounts([row,neihuSecond,ruiguangFirst]);
  assert.deepEqual(remaining,{neihu:2,ruiguang:3});
  assert.equal(purchaseAllowance(100100,remaining.neihu),50100);
  assert.equal(purchaseAllowance(100000,remaining.ruiguang),33300);
  assert.deepEqual(remainingPurchaseCounts([row,row,row,row,row]),{neihu:0,ruiguang:4});
  assert.equal(purchaseAllowance(-5075,2),-2500);
  assert.equal(purchaseAllowance(0,3),0);
  assert.equal(purchaseAllowance(-50,3),0);
  assert.equal(purchaseAllowance(100000,0),null);
});

test('suggestions choose the first unused number independently by store and month, then expand to 5–8',()=>{
  const entries={
    a:{...row,number:1},
    b:{...row,number:3},
    c:{...row,date:'',number:5},
    d:{...row,store:'ruiguang',number:1},
    e:{...row,month:'2026-11',date:'2026-11-01',number:4},
  };
  const options=(store,month,id)=>purchaseNumberAvailability(entries,store,month,id);
  assert.deepEqual(options('neihu','2026-12'),{numbers:[1,2,3,4],disabled:[1,3],suggested:2});
  assert.deepEqual(options('ruiguang','2026-12'),{numbers:[1,2,3,4],disabled:[1],suggested:2});
  assert.equal(options('neihu','2026-11').suggested,1);
  assert.equal(options('neihu','2027-01').suggested,1);
  assert.equal(options('neihu','2026-12','a').disabled.includes(1),false);
  entries.f={...row,number:2};
  entries.g={...row,number:4};
  assert.deepEqual(options('neihu','2026-12'),{numbers:[5,6,7,8],disabled:[5],suggested:6});
  entries.h={...row,number:6};
  entries.i={...row,number:7};
  entries.j={...row,number:8};
  assert.deepEqual(options('neihu','2026-12'),{numbers:[5,6,7,8],disabled:[5,6,7,8],suggested:null});
  delete entries.a;
  assert.equal(options('neihu','2026-12').suggested,1);
  assert.equal(options('neihu','').suggested,null);
  assert.equal(options('unknown','2026-12').suggested,null);
});

test('transactions reject duplicate numbers in the same store and month but preserve unchanged historical duplicates',()=>{
  let state=applyCommand(null,{type:'add',id:'a',row});
  assert.throws(()=>applyCommand(state,{type:'add',id:'b',row}),/已使用此編號/);
  state=applyCommand(state,{type:'add',id:'b',row:{...row,store:'ruiguang'}});
  const moved={...state.entries.b,store:'neihu'};
  assert.throws(()=>applyCommand(state,{type:'edit',id:'b',previous:state.entries.b,row:moved}),/已使用此編號/);
  const overflow={...row,number:6};
  state=applyCommand(state,{type:'add',id:'c',row:overflow});
  assert.equal(state.entries.c.number,6);
  const legacy=decodeState({...state,entries:{...state.entries,old:{store:'neihu',month:'2026-12',date:'',amount:3000,note:'零食3️⃣'}}});
  assert.equal(purchaseNumberAvailability(legacy.entries,'neihu','2026-12','a').disabled.includes(3),false);
  const retained=applyCommand(legacy,{type:'edit',id:'a',previous:row,row:{...row,amount:5000}});
  assert.equal(retained.entries.a.number,3);
  const deleted=applyCommand(retained,{type:'delete',id:'old',previous:retained.entries.old});
  assert.throws(()=>applyCommand(deleted,{type:'add',id:'d',row}),/已使用此編號/);
  const released=applyCommand(deleted,{type:'delete',id:'a',previous:deleted.entries.a});
  assert.equal(applyCommand(released,{type:'add',id:'d',row}).entries.d.number,3);
});

test('already-saved fractional budgets and balances display as whole dollars without changing their combined amount',()=>{
  const budget={neihu:177273,ruiguang:212727};
  assert.deepEqual(roundBudgetDisplay(budget.neihu,budget.ruiguang),{neihu:177300,ruiguang:212700});
  assert.deepEqual(roundBudgetDisplay(budget.neihu-29400,budget.ruiguang),{neihu:147900,ruiguang:212700});
  assert.equal(budget.neihu,177273);
  assert.deepEqual(roundBudgetDisplay(5050,5050),{neihu:5100,ruiguang:5000});
  assert.deepEqual(roundBudgetDisplay(undefined,-5050),{neihu:undefined,ruiguang:-5100});
  assert.deepEqual(roundBudgetDisplay(-45,545),{neihu:0,ruiguang:500});
});

test('card swipe locks only after meaningful motion and favors vertical scroll for diagonal gestures',()=>{
  assert.equal(swipeAxis(-6,1),'');
  assert.equal(swipeAxis(-35,7),'horizontal');
  assert.equal(swipeAxis(32,-8),'horizontal');
  assert.equal(swipeAxis(-30,-40),'vertical');
  assert.equal(swipeAxis(-15,14),'vertical');
});

test('expense CRUD moves dates across months, rejects stale edits and validates dates',()=>{
  let state = applyCommand(null,{type:'add',id:'expense-1',row});
  const next = {...row,date:'2027-01-02',month:'2027-01',amount:200};
  state = applyCommand(state,{type:'edit',id:'expense-1',previous:{...row,id:'expense-1'},row:next});
  assert.deepEqual(state.entries['expense-1'],next);
  assert.throws(()=>applyCommand(state,{type:'delete',id:'expense-1',previous:row}),/其他裝置/);
  assert.deepEqual(applyCommand(state,{type:'delete',id:'expense-1',previous:next}).entries,{});
  assert.equal(validDate('2026-02-29'),false);
  assert.equal(validDate('2028-02-29'),true);
  assert.throws(()=>applyCommand(state,{type:'add',id:'a',row:{...row,amount:-5}}));
  assert.throws(()=>decodeState({version:8,rate:15000}),/停止寫入/);
  assert.deepEqual(decodeState({version:1,rate:15000}).entries,{});
});

test('invoice marks default to pending and are independently saved without changing the expense or budget',()=>{
  const original=applyCommand(null,{type:'add',id:'a',row});
  assert.deepEqual(original.invoiceMarks,{});
  const mark=(state,field,value)=>applyCommand(state,{type:'invoiceMark',id:'a',mark:field,value});
  const received=mark(original,'received',true);
  const both=mark(received,'printed',true);
  assert.deepEqual(both.invoiceMarks,{a:{received:true,printed:true}});
  assert.deepEqual(both.entries,original.entries);
  assert.deepEqual(both.budgets,original.budgets);
  assert.deepEqual(original.invoiceMarks,{});
  assert.deepEqual(mark(both,'received',false).invoiceMarks,{a:{printed:true}});
  assert.deepEqual(mark(mark(both,'received',false),'printed',false).invoiceMarks,{});
  assert.throws(()=>mark(both,'other',true),/發票註記/);
  assert.throws(()=>mark(both,'received','true'),/發票註記/);
});

test('invoice marks survive stale expense edits and moves, but are removed with deleted expenses',()=>{
  let state=applyCommand(null,{type:'add',id:'a',row});
  state=applyCommand(state,{type:'invoiceMark',id:'a',mark:'received',value:true});
  const changed={...row,store:'ruiguang',month:'2027-01',date:'2027-01-02'};
  state=applyCommand(state,{type:'edit',id:'a',previous:row,row:changed});
  assert.deepEqual(decodeState(JSON.parse(JSON.stringify(state))).invoiceMarks,{a:{received:true}});
  state=applyCommand(state,{type:'delete',id:'a',previous:changed});
  assert.deepEqual(state.invoiceMarks,{});
  assert.throws(()=>applyCommand(state,{type:'invoiceMark',id:'a',mark:'received',value:true}),/不存在/);
  assert.deepEqual(decodeState({...state,invoiceMarks:{a:{printed:true}}}).invoiceMarks,{});
  assert.throws(()=>decodeState({...state,invoiceMarks:{a:{printed:1}}}),/資料格式/);
});

test('purchase titles append only the chosen number and trimmed buyer; monthly totals group buyers in two buckets',()=>{
  const self = {...row, buyer:'   ', amount:34400};
  const other = {...row,store:'ruiguang',number:5,buyer:' Jacob ',amount:7300};
  const another = {...row,store:'ruiguang',number:1,buyer:'Oscar',amount:100};
  assert.equal(purchaseTitle(self),'零食3️⃣');
  assert.equal(purchaseTitle(other),'零食5️⃣Jacob');
  assert.deepEqual(summarizePurchases([self,other,another]),{neihu:34400,ruiguang:7400,self:34400,others:7400});
  assert.deepEqual(PURCHASE_NUMBERS,[1,2,3,4,5,6,7,8]);
  for (const number of [undefined,0,9,1.5,'3']) {
    assert.throws(()=>applyCommand(null,{type:'add',id:'a',row:{...row,number}}),/編號/);
  }
  assert.equal(applyCommand(null,{type:'add',id:'a',row:{...other,number:4}}).entries.a.buyer,'Jacob');
  const historical = decodeState({version:1,rate:15000,entries:{a:other}});
  assert.equal(applyCommand(historical,{type:'edit',id:'a',previous:other,row:{...other,amount:9000}}).entries.a.number,5);
  assert.equal(applyCommand(historical,{type:'edit',id:'a',previous:other,row:{...other,number:4}}).entries.a.number,4);
  const current = applyCommand(null,{type:'add',id:'a',row});
  assert.equal(applyCommand(current,{type:'edit',id:'a',previous:row,row:{...row,number:5}}).entries.a.number,5);
});

test('legacy standardized purchases retain number and buyer without treating old product text as a name',()=>{
  const original = {store:'neihu',month:'2026-12',date:'',amount:4250,note:'零食3️⃣Jacob'};
  assert.deepEqual(purchaseDetails(original),{number:3,buyer:'Jacob'});
  assert.equal(purchaseTitle({...original,note:'零食2️⃣'}),'零食2️⃣');
  for (const note of ['零食：茶包','餅乾','零食1️⃣2️⃣','']) {
    assert.deepEqual(purchaseDetails({...original,note}),{number:null,buyer:''});
  }
  const state = decodeState({version:1,rate:15000,entries:{a:original}});
  const next = applyCommand(state,{type:'edit',id:'a',previous:original,row:{...original,number:4,buyer:''}});
  assert.equal(next.entries.a.note,original.note);
  assert.equal(next.entries.a.date,'');
  assert.equal(purchaseTitle(next.entries.a),'零食4️⃣');
  assert.deepEqual(summarizePurchases(Object.values(next.entries)),{neihu:4250,ruiguang:0,self:4250,others:0});
  assert.throws(()=>applyCommand(next,{type:'edit',id:'a',previous:{...next.entries.a,buyer:'old'},row}),/其他裝置/);
});

test('old active and archived accounts are previewed without mutation or counting excluded cards',()=>{
  const before = structuredClone(example);
  const {months,skipped} = previewLegacy(example);
  assert.deepEqual(example,before);
  assert.deepEqual(skipped,{excluded:1,store:1,month:1,amount:1});
  assert.deepEqual(months.map(item=>[item.month,item.entries.length]),[['2026-12',2],['2026-11',1]]);
  assert.deepEqual(months[0].budget,{count:21,neihu:105000,ruiguang:210000});
  assert.deepEqual(months[0].entries[1].row,{store:'ruiguang',month:'2026-12',date:'',amount:4250,note:'零食：飲料'});
  assert.equal(months[1].entries[0].row.date,'2026-11-08');
  const conflict = previewLegacy({...example,active:{...example.active,extra:{name:'2026/11月',snackBudget:{neihu:10,ruiguang:20}}}});
  assert.equal(conflict.months[1].conflict,true);
  assert.equal(conflict.months[1].budget,null);
});

test('explicit import is idempotent, retains manual budgets and never restores deleted copies',()=>{
  const {months} = previewLegacy(example);
  const target = applyCommand(null,{type:'budget',month:'2026-12',store:'neihu',amount:50000});
  const command = {type:'import',months};
  let state = applyCommand(target,command);
  assert.equal(Object.keys(state.entries).length,3);
  assert.deepEqual(state.budgets['2026-12'],{neihu:50000});
  assert.equal(state.budgets['2026-11'].rate,15000);
  assert.deepEqual(applyCommand(state,command),state);
  const id = months[0].entries[0].id;
  state = applyCommand(state,{type:'delete',id,previous:state.entries[id]});
  assert.deepEqual(applyCommand(state,command),state);
});

test('Firebase adapter never requests old data before preview and can write only the isolated ledger path',async()=>{
  const reads=[], writes=[], listeners = new Map(), db = {};
  let raw = null;
  const dataByPath = {
    'users/single-user/lists':example.active,
    'users/single-user/archivedLists':example.archived,
    'users/single-user/tags':example.tags,
  };
  const snapshot = value => ({val:()=>structuredClone(value)});
  const repo = createRepository({
    ref:(instance,path)=>{assert.equal(instance,db);return path;},
    onValue:(path,callback)=>listeners.set(path,callback),
    get:async path=>{reads.push(path);return snapshot(dataByPath[path]);},
    runTransaction:async (path,update)=>{
      writes.push(path);
      const next=update(raw);
      if(next===undefined)return {committed:false};
      raw=next;
      listeners.get(path)(snapshot(raw));
      return {committed:true};
    },
  },db);
  let latest;
  repo.start(value=>{latest=value;},()=>{});
  await assert.rejects(repo.commit({type:'add',id:'id1',row}),/尚未連上/);
  listeners.get('.info/connected')(snapshot(true));
  listeners.get(CLOUD_PATH)(snapshot(null));
  assert.deepEqual(reads,[]);
  assert.deepEqual(writes,[]);
  const {months} = await repo.preview();
  assert.deepEqual(reads.sort(),Object.keys(dataByPath).sort());
  assert.deepEqual(writes,[]);
  await repo.commit({type:'import',months});
  await repo.commit({type:'add',id:'id1',row});
  assert.deepEqual(writes,[CLOUD_PATH,CLOUD_PATH]);
  assert.deepEqual(latest.entries.id1,row);
  assert.deepEqual(dataByPath['users/single-user/lists'],example.active);
});

test('toolbox and deployment both register the snack tool and leave purchase accounting present',async()=>{
  const root=new URL('../',import.meta.url);
  const read = name => readFile(new URL(name,root),'utf8');
  assert.match(await read('index.html'),/data-tool-id="snack-ledger"[^>]*>[\s\S]*?<h2>零食櫃<\/h2>/);
  assert.match(await read('index.html'),/snack-ledger\/icons\.svg\?v=1\.1\.0#cookie/);
  assert.match(await read('index.html'),/data-tool-id="purchase-accounting"/);
  assert.match(await read('scripts/prepare-deploy.mjs'),/\["apps\/snack-ledger", "apps\/snack-ledger"\]/);
  assert.match(await read('sw.js'),/startsWith\("\/apps\/snack-ledger\/"\)\) return;/);
});
