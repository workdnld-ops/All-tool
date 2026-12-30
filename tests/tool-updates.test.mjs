import test from 'node:test';
import assert from 'node:assert/strict';
import {analyze,parseDay,stockForecast,dayKey} from '../apps/credit-card-slip-stats/model.mjs';
import {textareaHeight} from '../assets/auto-textarea.mjs';
import {BOX_LIMIT,PALETTE,paletteInk,cachedPreferences,changePreferences,validatePreferences,readPreferences,orderedIds,toolboxPages,firebasePreferences,PREFERENCES_PATH} from '../assets/toolbox-preferences.mjs';
import {readFileSync} from 'node:fs';
import {createInitialState,applyCommand,selectTasks,backup,parseBackup} from '../apps/work-assignment/model.mjs';
const memory=() => {const data=new Map();return {getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,value)};};

test('all toolbox swatches have matching dark icons with readable contrast',()=>{
  const luminance=hex=>hex.slice(1).match(/../g).map(value=>parseInt(value,16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
  for (const [name,color,ink] of PALETTE) {
    assert.equal(paletteInk(color),ink);
    for (const background of [color,'#FFFFFF']) assert.ok((luminance(background)+.05)/(luminance(ink)+.05)>=4.5,`${name} text contrast on ${background}`);
    const saved=changePreferences({version:1,order:[],colors:{}},{type:'color',id:'todo-board',color});
    assert.deepEqual(saved.colors,{'todo-board':color});
    assert.deepEqual(changePreferences(saved,{type:'color',id:'todo-board',color:null}).colors,{});
  }
  assert.equal(paletteInk('#FFE8A8'),'#805500');
  assert.equal(paletteInk('unknown'),null);
});

test('new palette matches all 30 reference swatches and migrates all old colors safely',()=>{
  assert.deepEqual(PALETTE.map(([,color])=>color), '#FCEDEE #FBE4E6 #FFE1DF #FFE6D8 #FFF0DC #FFF6E1 #FFFBE2 #F9F4D9 #F1F9E8 #EAF6E1 #E3F7EF #DEF6F3 #E1F5F6 #E3F3FB #E6F0FF #DEEAF9 #E4E8FF #EAE4FF #F3E9FF #F6E6FB #F9E6F9 #FFE7F3 #FFE0EB #FBE7E3 #FCFCF9 #F7F7F3 #F0F2F5 #E8EDF3 #E1E4E8 #D6D8DD'.split(' '));
  const old='#E7B1B1 #F6A6A6 #FFB997 #FFD29A #FFE8A8 #FFF6B6 #E6F39C #CDE8B2 #BFE7D5 #A6E1DF #A9D9E8 #B7D8F6 #9DBBE6 #A7B4ED #CBB5E8 #DAB9EF #E8B7D6 #F6C2D9'.split(' ');
  const colors=Object.fromEntries(old.map((color,i)=>[`tool-${i}`,color]));
  const original={version:1,order:['tool-5','tool-0'],colors};
  const before=structuredClone(original), normalized=validatePreferences(original);
  assert.deepEqual(original,before);
  assert.deepEqual(normalized.order,original.order);
  assert.equal(Object.keys(normalized.colors).length,18);
  assert.ok(Object.values(normalized.colors).every(color=>PALETTE.some(([,hex])=>hex===color)));
  assert.equal(normalized.colors['tool-4'],'#FFF6E1');
  assert.deepEqual(validatePreferences(normalized),normalized);
  const storage=memory();storage.setItem('opsToolboxPreferencesV1',JSON.stringify(original));
  assert.deepEqual(readPreferences(storage),normalized);
  assert.deepEqual(changePreferences(original,{type:'order',order:['tool-0','tool-5']}).colors,normalized.colors);
});

test('paper records are strict, unique, selected-year counts with seasonal forecasts',()=>{
  const result=analyze({2024:'1/1, 1/11, 1/11 2/30 invalid 2/29 7/1',2023:'12/22',bad:{}},2024);
  assert.equal(result.periods.find(p=>p.key==='year').recorded,4);
  assert.equal(result.periods.find(p=>p.key==='q1').recorded,3);
  assert.equal(result.periods.find(p=>p.key==='peak').recorded,3);
  assert.equal(result.intervals.length,4);
  assert.equal(parseDay('2023-02-29'),null);
  assert.notEqual(parseDay('2024-02-29'),null);
  assert.equal(dayKey(new Date('2026-11-10T16:00:00Z')),'2026-11-11');
  assert.ok(result.periods.every(p=>p.estimate>0));
});
test('paper forecasts respect leap years, no-data and fallback rates',()=>{
  const result=analyze({2024:'1/1,1/11'},2024);
  assert.equal(result.rates.peak,.1);assert.equal(result.rates.off,.1);
  assert.ok(Math.abs(result.periods.find(p=>p.key==='year').estimate-36.6)<.0001);
  assert.ok(analyze({2026:'1/1'}).periods.every(p=>p.estimate===null));
  assert.equal(analyze({},2026).stats.full.count,0);
});
test('stock forecast subtracts elapsed use and crosses season boundary',()=>{
  const rates={peak:1,off:.5};
  assert.deepEqual(stockForecast({date:'2026-01-30',quantity:5},rates,'2026-01-31'),{remaining:4,days:7,end:'2026-02-07'});
  assert.equal(stockForecast({date:'2026-01-01',quantity:1},rates,'2026-01-11').remaining,0);
  assert.equal(stockForecast({date:'2026-01-01',quantity:0},rates,'2026-01-01').days,0);
  assert.equal(stockForecast({date:'2026-01-02',quantity:1},rates,'2026-01-01'),null);
  assert.equal(stockForecast({date:'2026-01-01',quantity:1.5},rates,'2026-01-01'),null);
  assert.equal(stockForecast({date:'2026-01-01',quantity:1},{peak:null,off:null},'2026-01-01'),null);
  assert.equal(stockForecast({date:'2026-01-01',quantity:10},{peak:.1,off:.1},'2026-01-01').days,100);
  assert.equal(stockForecast({date:'2026-01-01',quantity:1},{peak:.1,off:.1},'2026-01-11').remaining,0);
});
test('category-local ordering preserves other groups and all work settings',()=>{
  const base=createInitialState(), id='work-2-2', original=structuredClone(base);
  const next=applyCommand(base,{type:'move',collection:'tasks',id,direction:-1});
  assert.equal(selectTasks(next,{category:'category-2',sort:'manual'})[0].id,id);
  assert.deepEqual(next.tasks.filter(t=>t.categoryId==='category-1'),base.tasks.filter(t=>t.categoryId==='category-1'));
  assert.deepEqual(base,original);
  const sorted=selectTasks(next,{sort:'manual'});
  assert.equal(sorted[8].id,id);
  const grouped=applyCommand(next,{type:'move',collection:'categories',id:'category-2',direction:-1});
  assert.equal(selectTasks(grouped,{sort:'manual'})[0].id,id);
  assert.deepEqual(parseBackup(backup(grouped)),grouped);
  const boundary=applyCommand(next,{type:'move',collection:'tasks',id,direction:-1});
  assert.equal(selectTasks(boundary,{category:'category-2'})[0].id,id);
});
test('notes height grows, shrinks and stays within the keyboard viewport',()=>{
  assert.equal(textareaHeight(30,800),76);
  assert.equal(textareaHeight(300,800),300);
  assert.equal(textareaHeight(1200,800),700);
  assert.equal(textareaHeight(1200,340),240);
});
test('toolbox migration, palette validation and independent order/color edits',()=>{
  const storage=memory();storage.setItem('opsToolboxToolOrder','["todo-board","drink-calculator"]');
  const state=readPreferences(storage);
  assert.equal(PALETTE.length,30);
  assert.deepEqual(orderedIds(['new-tool','drink-calculator','todo-board'],state.order),['todo-board','drink-calculator','new-tool']);
  const colored=changePreferences(state,{type:'color',id:'todo-board',color:'#E7B1B1'});
  const ordered=changePreferences(colored,{type:'order',order:['drink-calculator','todo-board']});
  assert.equal(ordered.colors['todo-board'],'#FCEDEE');
  assert.deepEqual(changePreferences(ordered,{type:'color',id:'todo-board',color:null}).colors,{});
  assert.throws(()=>changePreferences(state,{type:'color',id:'todo-board',color:'red'}));
  assert.throws(()=>validatePreferences({version:1,order:['x','x']}));
  assert.throws(()=>validatePreferences({version:2}));
  assert.deepEqual(validatePreferences({version:1}),{version:1,order:[],colors:{}});
});
test('boxes retain custom order and place secondary and hidden tools without overflowing',()=>{
  const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
  const ids=[...html.matchAll(/data-tool-id="([a-z-]+)"/g)].map(([,id])=>id);
  const initial=validatePreferences({version:1,order:['todo-board','member-tracking'],colors:{'todo-board':'#FFF6E1'},hidden:['cash-change-planner']});
  const pages=toolboxPages(ids,initial);
  assert.deepEqual(pages[0].slice(0,2),initial.order);
  assert.deepEqual(pages[1],['price-difference','celebration-calculator','cash-change-planner','leave-lottery']);
  assert.equal(new Set(pages.flat()).size,ids.length);
  let changed=changePreferences(initial,{type:'move',id:'cash-change-planner',box:0,ids});
  assert.equal(toolboxPages(ids,changed)[0].at(-1),'cash-change-planner');
  changed=changePreferences(changed,{type:'move',id:'price-difference',box:0,ids});
  assert.equal(toolboxPages(ids,changed)[0].length,BOX_LIMIT);
  assert.deepEqual(changed.colors,initial.colors);
  assert.throws(()=>changePreferences(changed,{type:'move',id:'leave-lottery',box:0,ids}),/已滿/);
  assert.throws(()=>validatePreferences({version:1,boxes:{'todo-board':2}}),/格式/);
  const overflowing=Array.from({length:BOX_LIMIT*2},(_,index)=>'tool-'+index);
  assert.deepEqual(toolboxPages(overflowing,initial).map(list=>list.length),[BOX_LIMIT,BOX_LIMIT]);
});

test('an unconfirmed empty legacy cache does not preempt the first cloud snapshot',async()=>{
  const storage=memory(), defaults={version:1,order:[],colors:{}};
  storage.setItem('opsToolboxPreferencesV1',JSON.stringify(defaults));
  assert.equal(cachedPreferences(storage),null);
  let publish;
  const emissions=[], snapshot=value=>({exists:()=>true,val:()=>value});
  const sdk={ref:(_,path)=>path,get:async()=>snapshot(defaults),onValue:(path,callback)=>{if(path===PREFERENCES_PATH)publish=callback;}};
  await firebasePreferences(sdk,{},storage,value=>emissions.push(value),()=>{}).start();
  assert.deepEqual(emissions,[]);
  const cloud={version:1,order:['todo-board'],colors:{'todo-board':'#FFF6E1'},boxes:{'todo-board':1}};
  publish(snapshot(cloud));
  assert.deepEqual(emissions,[cloud]);
  assert.deepEqual(cachedPreferences(storage),cloud);
});
test('toolbox two-device cloud sync keeps first migration and merges separate fields',async()=>{
  let cloud=null, connected=true;
  const watchers=[];
  const snapshot=value=>({exists:()=>value!==null,val:()=>structuredClone(value)});
  const sdk={
    ref:(_,path)=>path,
    get:async()=>snapshot(cloud),
    onValue:(path,callback)=>{watchers.push([path,callback]);callback(snapshot(path==='.info/connected'?connected:cloud));},
    runTransaction:async(_,update)=>{
      const next=update(structuredClone(cloud));
      if(next===undefined)return {committed:false,snapshot:snapshot(cloud)};
      cloud=next;for(const [path,fn] of watchers)if(path===PREFERENCES_PATH)fn(snapshot(cloud));
      return {committed:true,snapshot:snapshot(cloud)};
    },
  };
  const aStore=memory(),bStore=memory();aStore.setItem('opsToolboxToolOrder','["todo-board","drink-calculator"]');
  let aData,bData;
  const a=firebasePreferences(sdk,{},aStore,value=>aData=value,()=>{});
  const b=firebasePreferences(sdk,{},bStore,value=>bData=value,()=>{});
  await a.start();await b.start();
  assert.deepEqual(bData.order,['todo-board','drink-calculator']);
  await a.commit({type:'color',id:'todo-board',color:'#BFE7D5'});
  await b.commit({type:'move',id:'todo-board',box:1,ids:['todo-board','drink-calculator']});
  await b.commit({type:'order',order:['drink-calculator','todo-board']});
  assert.deepEqual(aData,bData);
  assert.equal(aData.colors['todo-board'],'#E3F7EF');
  assert.deepEqual(toolboxPages(['todo-board','drink-calculator'],aData),[['drink-calculator'],['todo-board']]);
  assert.deepEqual(readPreferences(aStore),bData);
  connected=false;for(const [path,fn]of watchers)if(path==='.info/connected')fn(snapshot(false));
  await assert.rejects(a.commit({type:'color',id:'todo-board',color:null}),/雲端/);
});
