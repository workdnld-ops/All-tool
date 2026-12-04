import { STORES as stores, DEFAULT_RATIO, PURCHASE_NUMBERS, checkMoney, checkRatio, countRoster, emptyState, fromRoster, purchaseDetails, purchaseTitle, remainingBudgetWeeks, roundBudgetDisplay, splitBudget, summarizePurchases, validDate, validMonth, weeklyAllowance } from './model.mjs?v=1.3.3';
import { connect } from './storage.mjs?v=1.3.3';
import { bindEntrySwipe } from './entry-swipe.mjs?v=1.3.0';
// Standalone Lucide icon paths (ISC); no external assets or requests.
const paths={
  settings:'<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
  left:'<path d="m15 18-6-6 6-6"/>',right:'<path d="m9 18 6-6-6-6"/>',
  down:'<path d="m6 9 6 6 6-6"/>',plus:'<path d="M12 5v14M5 12h14"/>',
  edit:'<path d="m16 3 5 5L8 21H3v-5Zm-2 2 5 5"/>',
  clipboard:'<rect x="8" y="3" width="8" height="4" rx="1"/><path d="M16 5h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h3m1 8h6m-6 4h6"/>',
  x:'<path d="m18 6-12 12M6 6l12 12"/>',trash:'<path d="M3 6h18m-2 0-1 14H6L5 6m4 0V3h6v3m-5 4v6m4-6v6"/>'
};
const icon=name=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+paths[name]+'</svg>';
document.querySelectorAll('[data-icon]').forEach(el=>el.innerHTML=icon(el.dataset.icon));
const $=id=>document.getElementById(id);
const html=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=cents=>new Intl.NumberFormat('zh-TW',{style:'currency',currency:'TWD',currencyDisplay:'narrowSymbol',minimumFractionDigits:0,maximumFractionDigits:2}).format(cents/100);
const taipeiDate=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei',dateStyle:'short'});
let today=taipeiDate.format(new Date()), current=today.slice(0,7);
const storeKeys=Object.keys(stores);
const dialog=$('dialog'), form=$('form');
const entrySwipe=bindEntrySwipe($('entries'));
let month=current, storeFilter='', timer, submit=null, repository, ready=false, busy=false, loaded=false;
let state=emptyState();
let displayedMonths='';
function shift(value,by){
  const [y,m]=value.split('-').map(Number);
  const date=new Date(Date.UTC(y,m-1+by,1));
  return date.toISOString().slice(0,7);
}
function monthLabel(value){
  return value.slice(0,4)+' 年 '+Number(value.slice(5))+' 月';
}
function renderMonthPicker(){
  const months=new Set([month,...Object.keys(state.budgets),...Object.keys(state.ratios)]);
  for(const row of Object.values(state.entries))months.add(row.month);
  for(let offset=-12;offset<=2;offset++)months.add(shift(current,offset));
  const options=[...months].filter(validMonth).sort((a,b)=>b.localeCompare(a)).join(',');
  const select=$('month');
  if(options!==displayedMonths){
    select.replaceChildren(...options.split(',').map(value=>new Option(monthLabel(value),value)));
    displayedMonths=options;
  }
  select.value=month;
}
function notice(message){
  $('toast').textContent=message; clearTimeout(timer);
  timer=setTimeout(()=>$('toast').textContent='',3200);
}
function finish(message){
  dialog.close();render();notice(message);
}
function setMonth(value){
  if(!validMonth(value))return;
  month=value;render();
}
function refreshDate(){
  const date=taipeiDate.format(new Date());
  if(date===today)return;
  const followedCurrent=month===current&&!dialog.open;
  today=date;
  current=date.slice(0,7);
  if(followedCurrent)month=current;
  render();
}
document.addEventListener('visibilitychange',()=>{
  if(!document.hidden)refreshDate();
});
setInterval(refreshDate,60000);
function render(){
  const budget=state.budgets[month];
  const entries=Object.entries(state.entries).filter(([,row])=>row.month===month).map(([id,row])=>({...row,id})).sort((a,b)=>b.date.localeCompare(a.date));
  const filtered=entries.filter(row=>!storeFilter||row.store===storeFilter);
  const totals=summarizePurchases(entries);
  const balances=Object.fromEntries(storeKeys.map(store=>[store,budget?.[store]===undefined?undefined:budget[store]-totals[store]]));
  const displayedLimits=roundBudgetDisplay(budget?.neihu,budget?.ruiguang);
  const displayedBalances=roundBudgetDisplay(balances.neihu,balances.ruiguang);
  const weeks=remainingBudgetWeeks(month,today);
  $('previous').disabled=month==='1900-01';
  $('next').disabled=month==='9999-12';
  $('jump-current').disabled=month===current;
  renderMonthPicker();
  $('headcount').textContent=budget?.count ? budget.count+' 人'+(budget.rate===undefined?'':' · 每人 '+money(budget.rate)) : '未貼上同仁名單';
  $('budget-weeks').textContent=weeks?(month===current?'剩 ':'')+weeks+' 週':'月份已結束';
  $('budgets').innerHTML=storeKeys.map(store=>{
    const remaining=balances[store];
    const weekly=remaining===undefined?null:weeklyAllowance(remaining,weeks);
    const remainingText=remaining===undefined?'—':money(displayedBalances[store]);
    const weeklyText=weekly===null?'—':money(weekly)+'（週）';
    const limitText=displayedLimits[store]===undefined?'未設定':money(displayedLimits[store]);
    return '<button type="button" '+(!ready?'disabled ':'')+'data-budget="'+store+'" class="budget" title="編輯'+stores[store]+'預算" '+
      'aria-label="'+stores[store]+'，剩餘 '+remainingText+'，每週 '+weeklyText+'，總預算 '+limitText+'，編輯預算"><span class="budget-title">'+stores[store]+'</span>'+
      '<span class="budget-amount"><span class="'+(remaining<0?'danger':'')+'">'+remainingText+'</span>/'+weeklyText+'/'+limitText+'</span>'+icon('edit')+'</button>';
  }).join('');
  $('self-total').textContent=money(totals.self);
  $('others-total').textContent=money(totals.others);
  $('spending-total').textContent=money(totals.self+totals.others);
  $('count').textContent=filtered.length+' 筆';
  $('filters').querySelectorAll('button').forEach(el=>el.setAttribute('aria-pressed',String(el.dataset.filter===storeFilter)));
  entrySwipe.reset();
  $('entries').innerHTML=filtered.map(row=>'<div class="entry-row" data-store="'+row.store+'" data-entry="'+html(row.id)+'">'+
    '<button type="button" class="entry-delete" disabled aria-label="刪除 '+html(purchaseTitle(row))+'">刪除</button>'+
    '<button type="button" '+(!ready?'disabled ':'')+'class="entry"><time datetime="'+html(row.date)+'">'+(row.date?html(row.date.slice(5).replace('-','/')):'—')+
    '</time><span class="store-tag" data-store="'+row.store+'">'+stores[row.store]+'</span><span class="entry-name">'+html(purchaseTitle(row))+
    '</span><span class="entry-amount">'+money(row.amount)+'</span><span class="entry-icon">'+icon('right')+'</span></button></div>'
  ).join('')||'<p class="empty">'+(!loaded?'讀取帳本中…':entries.length?'此店本月沒有支出':'這個月還沒有支出紀錄')+'</p>';
  for(const id of ['settings','roster','add'])$(id).disabled=!ready;
}
function show(title,body,actions,handler){
  $('dialog-title').textContent=title;
  $('dialog-body').innerHTML=body+'<p id="form-error" class="error" role="alert" hidden></p>';
  $('dialog-actions').innerHTML=actions;
  submit=handler;
  if(!dialog.open)dialog.showModal();
  else $('close').focus();
}
function actions(title){
  return '<button type="button" data-action="cancel">取消</button><button type="submit" class="primary">'+title+'</button>';
}
function showError(message){
  $('form-error').hidden=false;$('form-error').textContent=message;
}
function blockDialog(value){
  busy=value;
  for(const el of form.querySelectorAll('button, input, textarea, select')){
    if(value && !el.disabled){el.dataset.busy='true';el.disabled=true;}
    else if(!value && el.dataset.busy){delete el.dataset.busy;el.disabled=false;}
  }
}
form.onsubmit=async event=>{
  event.preventDefault();
  if(busy)return;
  const data=new FormData(form);
  blockDialog(true);
  try{await submit?.(data);}
  catch(error){showError(error.message);}
  finally{blockDialog(false);}
};
for(const type of ['focusin','click']){
  form.addEventListener(type,event=>{
    if(event.target.matches('input[data-select-on-tap]'))event.target.select();
  });
}
$('close').onclick=()=>dialog.close();
dialog.addEventListener('cancel',event=>{if(busy)event.preventDefault();});
dialog.onclick=event=>{
  if(!busy&&(event.target===dialog||event.target.closest('[data-action="cancel"]')))dialog.close();
};
$('previous').onclick=()=>setMonth(shift(month,-1));
$('next').onclick=()=>setMonth(shift(month,1));
$('month').onchange=event=>setMonth(event.target.value);
$('jump-current').onclick=()=>setMonth(current);

function choices(name,label,items,selected){
  return '<fieldset class="choice-field"><legend>'+label+'</legend><div class="choice-list">'+
    items.map(([value,text])=>'<label class="choice"><input type="radio" name="'+name+'" value="'+value+'" required '+
      (value===selected?'checked':'')+'><span>'+text+'</span></label>').join('')+'</div></fieldset>';
}
function openEntry(row){
  const store=row?.store||storeFilter||'neihu';
  const date=row?row.date:(month===current?today:month+'-01');
  const {number,buyer}=purchaseDetails(row);
  show(row?'編輯支出':'記一筆',
    choices('store','店別',Object.entries(stores),store)+
    choices('number','零食編號',PURCHASE_NUMBERS.map(value=>[value,value]),number)+
    '<div class="split entry-values"><label>日期<input type="date" name="date" value="'+html(date)+'" min="1900-01-01" max="9999-12-31" '+(row?.date===''?'':'required')+'></label>'+
    '<label>金額（元）<input name="amount" inputmode="decimal" data-select-on-tap placeholder="0" value="'+(row?row.amount/100:'')+'" required></label></div>'+
    '<label>備註 · 採買人<input name="buyer" data-select-on-tap maxlength="100" placeholder="留空表示我買" value="'+html(buyer)+'"></label>'+
    (row?.note?'<p class="helper legacy-note">原紀錄：'+html(row.note)+'</p>':''),
    (row?'<button class="danger" type="button" id="delete-entry">'+icon('trash')+'刪除</button>':'')+actions('儲存'),async data=>{
      const amount=checkMoney(data.get('amount'),false);
      const date=data.get('date');
      if(!(date===''&&row?.date==='')&&!validDate(date))throw new Error('請填寫有效日期。');
      const entry={date,month:date?date.slice(0,7):row.month,amount,store:data.get('store'),
        number:Number(data.get('number')),buyer:data.get('buyer').trim()};
      await repository.commit({type:row?'edit':'add',id:row?.id??crypto.randomUUID(),row:entry,previous:row});
      month=entry.month;
      if(storeFilter&&storeFilter!==entry.store)storeFilter=entry.store;
      finish(row?'已更新支出':'已新增支出');
    });
  if(row)$('delete-entry').onclick=()=>confirmDelete(row,true);
}
function confirmDelete(row,fromEditor=false){
  entrySwipe.reset();
  const cancel=fromEditor?'<button type="button" id="back-to-entry">返回</button>':'<button type="button" data-action="cancel">取消</button>';
  show('刪除這筆支出？','<p>'+html(purchaseTitle(row))+' · '+money(row.amount)+'</p>',
    cancel+'<button type="submit" class="delete-confirm">確認刪除</button>',async ()=>{
      await repository.commit({type:'delete',id:row.id,previous:row});finish('已刪除支出');
    });
  if(fromEditor)$('back-to-entry').onclick=()=>openEntry(row);
  else form.querySelector('[data-action="cancel"]').focus();
}
$('add').onclick=()=>openEntry();
$('entries').onclick=e=>{
  const row=e.target.closest('.entry-row'), id=row?.dataset.entry;
  if(!ready||!id||!state.entries[id])return;
  const entry={...state.entries[id],id};
  const action=e.target.closest('.entry-delete');
  if(action&&!action.disabled)confirmDelete(entry);
  else if(e.target.closest('.entry')&&!entrySwipe.dismiss(row))openEntry(entry);
};
$('filters').onclick=e=>{
  const button=e.target.closest('[data-filter]');
  if(button){storeFilter=button.dataset.filter;render();}
};
$('budgets').onclick=e=>{
  const store=e.target.closest('[data-budget]')?.dataset.budget;
  if(!ready||!store)return;
  const target=month, value=state.budgets[target]?.[store];
  show(stores[store]+'預算',
    '<label>'+monthLabel(month)+'預算（元）<input name="amount" inputmode="decimal" value="'+(value===undefined?'':value/100)+'" required></label>',
    actions('儲存'),async data=>{
      const amount=checkMoney(data.get('amount'));
      await repository.commit({type:'budget',month:target,store,amount});
      finish('已更新'+stores[store]+'預算');
    });
};
$('roster').onclick=()=>{
  const target=month;
  show('貼上同仁名單',
    '<label>當月同仁<textarea name="names" rows="5" placeholder="一行一位，或從試算表貼上"></textarea></label>'+
    '<p id="roster-summary" class="helper"></p>',
    actions(state.budgets[target]?'重算兩店預算':'套用兩店預算'),async data=>{
      const count=countRoster(data.get('names'));
      if(!count)throw new Error('請先貼上至少一位同仁。');
      await repository.commit({type:'roster',month:target,count});
      finish('已依 '+count+' 人計算兩店預算');
    });
  const textarea=form.elements.names;
  const preview=()=>{
    const count=countRoster(textarea.value), budget=count?fromRoster(count,state.rate,state.ratios[target]):{neihu:0,ruiguang:0};
    $('roster-summary').textContent=count+' 人 × '+money(state.rate)+' · 內湖 '+money(budget.neihu)+'／瑞光 '+money(budget.ruiguang);
  };
  textarea.oninput=preview;
  preview();
};
$('settings').onclick=openSettings;
function openSettings(){
  const target=month, ratio=state.ratios[target]??DEFAULT_RATIO;
  show('設定',
    '<div class="settings-section"><label>每人每月預算（元）<input name="rate" inputmode="decimal" value="'+state.rate/100+'" required></label>'+
    '<p class="helper">下次貼上名單時套用，不重算舊月份。</p></div>'+
    '<div class="settings-section"><p class="field">'+monthLabel(target)+'</p><button type="button" id="monthly-ratio">當月預算比例'+
    '<span class="helper">'+ratio.neihu/100+' : '+ratio.ruiguang/100+'</span></button></div>'+
    '<div class="settings-section"><button type="button" id="preview-import">從採購記帳複製</button></div>',actions('儲存每人預算'),async data=>{
      await repository.commit({type:'rate',amount:checkMoney(data.get('rate'))});
      finish('已更新每人預算');
    });
  $('preview-import').onclick=openImport;
  $('monthly-ratio').onclick=()=>openMonthlyRatio(target);
}
function openMonthlyRatio(target){
  const ratio=state.ratios[target]??DEFAULT_RATIO;
  const budget=state.budgets[target];
  show('當月預算比例','<p class="field">'+monthLabel(target)+'</p>'+
    '<div class="split"><label>內湖<input name="neihu" inputmode="decimal" value="'+ratio.neihu/100+'" required></label>'+
    '<label>瑞光<input name="ruiguang" inputmode="decimal" value="'+ratio.ruiguang/100+'" required></label></div>'+
    '<p id="ratio-preview" class="helper" aria-live="polite"></p>',
    '<button type="button" id="back-to-settings">返回</button><button type="submit" class="primary">儲存比例</button>',async data=>{
      const next=checkRatio(data.get('neihu'),data.get('ruiguang'));
      await repository.commit({type:'ratio',month:target,ratio:next});
      finish('已更新當月預算比例');
    });
  const preview=()=>{
    try{
      const next=checkRatio(form.elements.neihu.value,form.elements.ruiguang.value);
      const total=(budget?.neihu??0)+(budget?.ruiguang??0);
      const split=splitBudget(total,next);
      $('ratio-preview').textContent=budget
        ?'總預算 '+money(total)+' 不變：內湖 '+money(split.neihu)+'／瑞光 '+money(split.ruiguang)
        :'尚未設定當月預算，貼上名單時會套用此比例。';
    }catch(error){$('ratio-preview').textContent=error.message;}
  };
  form.elements.neihu.oninput=preview;
  form.elements.ruiguang.oninput=preview;
  $('back-to-settings').onclick=openSettings;
  preview();
}
async function openImport(){
  show('從採購記帳複製','<p class="helper">讀取舊帳中…</p>','',null);
  blockDialog(true);
  let preview;
  try{preview=await repository.preview();}
  catch{showError('無法讀取採購記帳，請稍後再試。');return;}
  finally{blockDialog(false);}
  const skippedLabels={excluded:'不計算',store:'未辨識店別',month:'非月份卡匣',amount:'無有效金額或編號'};
  const skipped=Object.entries(preview.skipped).filter(([,count])=>count).map(([key,count])=>skippedLabels[key]+' '+count+' 筆').join('、');
  const rows=preview.months.map(item=>{
    const pending=item.entries.filter(({id})=>!state.copied[id]&&!state.entries[id]);
    const unknown=pending.filter(({row})=>!row.date).length;
    const previous=item.entries.length-pending.length;
    const budget=state.budgets[item.month]?'保留零食櫃預算':item.conflict?'舊帳預算有差異，不複製預算':item.budget?
      (item.budget.count?item.budget.count+' 人 · ':'')+'內湖 '+money(item.budget.neihu)+'／瑞光 '+money(item.budget.ruiguang):'沒有可複製的預算';
    const done=!pending.length && (!item.budget||!!state.budgets[item.month]);
    return '<label class="import-row"><input type="checkbox" name="months" value="'+item.month+'" '+(done?'disabled':'checked')+'>'+
      '<span>'+monthLabel(item.month)+'<br><span class="helper">'+pending.length+' 筆可複製'+
      (previous?' · 已複製 '+previous+' 筆':'')+(unknown?' · '+unknown+' 筆日期不明':'')+'<br>'+budget+'</span></span></label>';
  }).join('');
  show('從採購記帳複製','<p class="helper">只複製到零食櫃，不會修改採購記帳。</p>'+
    (skipped?'<p class="helper">略過：'+skipped+'</p>':'')+(rows||'<p class="helper">沒有可複製的舊紀錄。</p>'),
    rows?actions('確認複製'):'<button type="button" data-action="cancel">關閉</button>',async data=>{
      const months=preview.months.filter(item=>data.getAll('months').includes(item.month));
      if(!months.length)throw new Error('沒有選擇可複製的月份。');
      await repository.commit({type:'import',months});
      month=months[0].month;storeFilter='';finish('已複製到零食櫃');
    });
}
render();
try {
  repository=await connect();
  repository.start(next=>{state=next;loaded=true;render();},(enabled,label)=>{
    ready=enabled;
    if(label.startsWith('無法')||label.includes('停止寫入'))loaded=true;
    $('sync').textContent=label;
    $('sync').title=label;
    render();
  });
} catch {
  loaded=true;
  $('sync').textContent='連線失敗，請重新整理';
  render();
}
