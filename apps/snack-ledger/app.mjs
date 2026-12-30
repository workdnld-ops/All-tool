import { STORES as stores, DEFAULT_RATIO, INVOICE_MARKS, ROSTER_GROUPS, checkMoney, checkRatio, countRoster, emptyState, fromRoster, normalizePayroll, payrollCopyText, purchaseAllowance, purchaseDetails, purchaseNumberAvailability, purchaseTitle, remainingPurchaseCounts, rosterCopyText, rosterTotal, roundBudgetDisplay, splitBudget, summarizePurchases, validDate, validMonth } from './model.mjs?v=1.9.0';
import { connect } from './storage.mjs?v=1.8.0';
import { payrollRepository } from './payroll.mjs?v=1.9.0';
import { bindEntrySwipe } from './entry-swipe.mjs?v=1.7.0';
import { protectPageGestures } from './touch-guard.mjs?v=1';
// Standalone Lucide icon paths (ISC); no external assets or requests.
const paths={
  settings:'<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
  left:'<path d="m15 18-6-6 6-6"/>',right:'<path d="m9 18 6-6-6-6"/>',
  down:'<path d="m6 9 6 6 6-6"/>',plus:'<path d="M12 5v14M5 12h14"/>',
  edit:'<path d="m16 3 5 5L8 21H3v-5Zm-2 2 5 5"/>',
  receipt:'<path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z"/><path d="M16 8h-6a2 2 0 1 0 0 4h4a2 2 0 1 1 0 4H8M12 17.5v-11"/>',
  printer:'<path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2M6 9V3a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v6"/><rect x="6" y="14" width="12" height="8" rx="1"/>',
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
const payrollStore=payrollRepository();
let payrollState=null, payrollRequest=null;
const entrySwipe=bindEntrySwipe($('entries'));
protectPageGestures(entrySwipe.reset);
const pendingMarks=new Set();
const markKey=(id,mark)=>id+':'+mark;
let month=current, storeFilter='', timer, submit=null, repository, ready=false, busy=false, loaded=false;
let state=emptyState();
let displayedMonths='';
let refreshEntryNumbers;
function shift(value,by){
  const [y,m]=value.split('-').map(Number);
  const date=new Date(Date.UTC(y,m-1+by,1));
  return date.toISOString().slice(0,7);
}
function monthLabel(value){
  return value.slice(0,4)+' 年 '+Number(value.slice(5))+' 月';
}
function renderMonthPicker(){
  const months=new Set([month,...Object.keys(state.budgets),...Object.keys(state.ratios),...Object.keys(state.rosters)]);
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
  if(!document.hidden){refreshDate();void refreshPayroll();}
});
window.addEventListener('pageshow',()=>{if(!document.hidden)void refreshPayroll();});
setInterval(refreshDate,60000);
function invoiceButtons(id){
  return Object.entries(INVOICE_MARKS).map(([mark,label])=>{
    const checked=state.invoiceMarks[id]?.[mark]===true;
    const pending=pendingMarks.has(markKey(id,mark));
    const status=mark==='received'?(checked?'已取得發票':'尚未取得發票'):(checked?'已列印發票':'尚未列印發票');
    return '<button type="button" class="invoice-mark" data-invoice="'+mark+'" aria-label="'+label+'" title="'+status+
      '" aria-pressed="'+checked+'" aria-busy="'+pending+'" '+(!ready||pending?'disabled ':'')+'>'+
      icon(mark==='received'?'receipt':'printer')+'</button>';
  }).join('');
}
function render(){
  const budget=state.budgets[month];
  const roster=state.rosters[month];
  const count=rosterTotal(roster);
  const entries=Object.entries(state.entries).filter(([,row])=>row.month===month).map(([id,row])=>({...row,id})).sort((a,b)=>b.date.localeCompare(a.date));
  const filtered=entries.filter(row=>!storeFilter||row.store===storeFilter);
  const totals=summarizePurchases(entries);
  const balances=Object.fromEntries(storeKeys.map(store=>[store,budget?.[store]===undefined?undefined:budget[store]-totals[store]]));
  const displayedLimits=roundBudgetDisplay(budget?.neihu,budget?.ruiguang);
  const displayedBalances=roundBudgetDisplay(balances.neihu,balances.ruiguang);
  const purchasesLeft=remainingPurchaseCounts(entries);
  $('previous').disabled=month==='1900-01';
  $('next').disabled=month==='9999-12';
  $('jump-current').disabled=month===current;
  renderMonthPicker();
  const shownCount=count??(budget?.count>0?budget.count:null);
  $('headcount').textContent='總 '+(shownCount??'—')+' 人';
  $('headcount').title=count!==null?'當月總人數':shownCount===null?'尚未填齊兩類人數':'原總人數，填齊兩類後更新';
  document.querySelectorAll('[data-roster-group]').forEach(button=>{
    const group=button.dataset.rosterGroup;
    const saved=roster?.[group];
    button.dataset.rosterStatus=saved===undefined?'missing':'filled';
    const status=ROSTER_GROUPS[group]+'：'+(saved===undefined?'尚未填寫':saved+' 人');
    button.title=status;
    button.setAttribute('aria-label',status);
  });
  $('copy-roster').disabled=count===null;
  $('copy-roster').title=count===null?'填好正職與兼職後可複製':'複製當月人數';
  $('budgets').innerHTML=storeKeys.map(store=>{
    const remaining=balances[store];
    const countText='剩 '+purchasesLeft[store]+' 次';
    const allowance=remaining===undefined?null:purchaseAllowance(remaining,purchasesLeft[store]);
    const remainingText=remaining===undefined?'—':money(displayedBalances[store]);
    const allowanceText=allowance===null?'—':money(allowance)+'（次）';
    const limitText=displayedLimits[store]===undefined?'未設定':money(displayedLimits[store]);
    return '<button type="button" '+(!ready?'disabled ':'')+'data-budget="'+store+'" class="budget" title="編輯'+stores[store]+'預算" '+
      'aria-label="'+stores[store]+'，'+countText+'，剩餘 '+remainingText+'，每次 '+allowanceText+'，總預算 '+limitText+'，編輯預算">'+
      '<span class="budget-title">'+stores[store]+' <small>'+countText+'</small></span>'+
      '<span class="budget-amount"><span class="'+(remaining<0?'danger':'')+'">'+remainingText+'</span>/'+allowanceText+'/'+limitText+'</span>'+icon('edit')+'</button>';
  }).join('');
  $('self-total').textContent=money(totals.self);
  $('others-total').textContent=money(totals.others);
  $('spending-total').textContent=money(totals.self+totals.others);
  $('count').textContent=filtered.length+' 筆';
  $('filters').querySelectorAll('button').forEach(el=>el.setAttribute('aria-pressed',String(el.dataset.filter===storeFilter)));
  entrySwipe.reset();
  $('entries').innerHTML=filtered.map(row=>'<div class="entry-row" data-store="'+row.store+'" data-entry="'+html(row.id)+'">'+
    '<button type="button" class="entry-delete" disabled aria-label="刪除 '+html(purchaseTitle(row))+'">刪除</button>'+
    '<div class="entry-front">'+
    '<button type="button" '+(!ready?'disabled ':'')+'class="entry"><time datetime="'+html(row.date)+'">'+(row.date?html(row.date.slice(5).replace('-','/')):'—')+
    '</time><span class="store-tag" data-store="'+row.store+'">'+stores[row.store]+'</span><span class="entry-name" title="'+html(purchaseTitle(row))+'">'+html(purchaseTitle(row))+
    '</span><span class="entry-amount">'+money(row.amount)+'</span></button><div class="invoice-actions">'+invoiceButtons(row.id)+'</div></div></div>'
  ).join('')||'<p class="empty">'+(!loaded?'讀取帳本中…':entries.length?'此店本月沒有支出':'這個月還沒有支出紀錄')+'</p>';
  for(const id of ['settings','roster-full','roster-part','add'])$(id).disabled=!ready;
  $('copy-snack-tax').disabled=!ready&&!state.snackTaxText?.trim();
  if(dialog.open&&!busy)refreshEntryNumbers?.();
}
function show(title,body,actions,handler){
  refreshEntryNumbers=null;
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
  if(event.submitter?.name)data.set(event.submitter.name,event.submitter.value);
  blockDialog(true);
  try{await submit?.(data);}
  catch(error){showError(error.message);}
  finally{blockDialog(false);if(dialog.open)refreshEntryNumbers?.();}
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

function choices(name,label,items,selected,required=true,disabled=[]){
  return '<fieldset class="choice-field"><legend>'+label+'</legend><div class="choice-list'+(name==='number'?' number-choices':'')+'">'+
    items.map(([value,text])=>'<label class="choice"><input type="radio" name="'+name+'" value="'+value+'" '+(required?'required ':'')+
      (value===selected?'checked ':'')+(disabled.includes(value)?'disabled ':'')+'><span>'+text+'</span></label>').join('')+'</div></fieldset>';
}
function openEntry(row){
  const store=row?.store||storeFilter||'neihu';
  const date=row?row.date:(month===current?today:month+'-01');
  const {number:existingNumber,buyer}=purchaseDetails(row);
  show(row?'編輯支出':'記一筆',
    choices('store','店別',Object.entries(stores),store)+
    '<div id="number-options"></div><p id="number-hint" class="helper" hidden>本店本月 1～8 號已用完。</p>'+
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
  bindNumberSuggestion(row,existingNumber);
}
function bindNumberSuggestion(row,existingNumber){
  let lastContext,lastOptions;
  function update(){
    const store=form.elements.store.value, date=form.elements.date.value;
    const entryMonth=validDate(date)?date.slice(0,7):date===''&&row?.date===''?row.month:'';
    const context=store+':'+entryMonth;
    const {numbers,disabled,suggested}=purchaseNumberAvailability(state.entries,store,entryMonth,row?.id);
    const canSelect=number=>numbers.includes(number)&&!disabled.includes(number);
    const current=Number(form.elements.number?.value||0);
    let selected;
    if(row){
      const candidate=lastContext===undefined?existingNumber:current;
      selected=canSelect(candidate)?candidate:null;
    }else{
      selected=context===lastContext&&canSelect(current)?current:suggested;
    }
    const optionsKey=JSON.stringify([numbers,disabled]);
    if(optionsKey!==lastOptions||selected!==current){
      $('number-options').innerHTML=choices('number','零食編號',numbers.map(value=>[value,value]),selected,true,disabled);
    }
    lastContext=context;
    lastOptions=optionsKey;
    const full=!!entryMonth&&suggested===null;
    $('number-hint').hidden=!full;
    $('dialog-actions').querySelector('button[type="submit"]').disabled=full;
  }
  for(const input of form.querySelectorAll('input[name="store"]'))input.onchange=update;
  form.elements.date.addEventListener('change',update);
  form.elements.date.addEventListener('input',update);
  refreshEntryNumbers=update;
  update();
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
$('entries').onclick=async e=>{
  const row=e.target.closest('.entry-row'), id=row?.dataset.entry;
  if(!ready||!id||!state.entries[id])return;
  const entry={...state.entries[id],id};
  const action=e.target.closest('.entry-delete');
  if(action&&!action.disabled)confirmDelete(entry);
  else if(!entrySwipe.dismiss(row)){
    const button=e.target.closest('[data-invoice]');
    if(button&&!button.disabled){
      const mark=button.dataset.invoice,key=markKey(id,mark);
      const value=state.invoiceMarks[id]?.[mark]!==true;
      pendingMarks.add(key);
      button.disabled=true;
      button.setAttribute('aria-busy','true');
      try{await repository.commit({type:'invoiceMark',id,mark,value});}
      catch(error){notice(error.message);}
      finally{
        pendingMarks.delete(key);render();
        if(e.detail===0){
          [...$('entries').querySelectorAll('[data-invoice]')].find(el=>el.dataset.invoice===mark&&el.closest('.entry-row').dataset.entry===id)?.focus({preventScroll:true});
        }
      }
    }else if(e.target.closest('.entry'))openEntry(entry);
  }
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
function openRoster(group){
  const target=month;
  const label=ROSTER_GROUPS[group];
  const current=state.rosters[target]?.[group];
  show('貼上'+label,
    '<label>當月'+label+'<textarea name="names" rows="5" placeholder="一行一位，或從試算表貼上"></textarea></label>'+
    (current===undefined?'':'<p class="helper">目前'+label+'：'+current+' 人</p>')+
    '<p id="roster-summary" class="helper"></p>',
    '<button type="submit" name="zeroRoster" value="yes">設為 0 人</button>'+actions('儲存'+label),async data=>{
      const zero=data.get('zeroRoster')==='yes';
      const count=zero?0:countRoster(data.get('names'));
      if(!count&&!zero)throw new Error('請貼上名單；若此類別無人，請選「設為 0 人」。');
      await repository.commit({type:'rosterGroup',month:target,group,count});
      finish('已儲存'+label+' '+count+' 人');
    });
  const textarea=form.elements.names;
  const preview=()=>{
    const count=countRoster(textarea.value);
    const total=rosterTotal({...state.rosters[target],[group]:count||current});
    if(total===null){
      $('roster-summary').textContent=(count?'本次讀到 '+count+' 人。':'')+'兩類人數填齊後才會重算預算。';
      return;
    }
    const budget=fromRoster(total,state.rate,state.ratios[target]);
    $('roster-summary').textContent='合計 '+total+' 人 × '+money(state.rate)+' · 內湖 '+money(budget.neihu)+'／瑞光 '+money(budget.ruiguang);
  };
  textarea.oninput=preview;
  preview();
}
$('roster-full').onclick=()=>openRoster('fullTime');
$('roster-part').onclick=()=>openRoster('partTime');

async function copyText(text,label){
  try{
    await navigator.clipboard.writeText(text);
    notice('已複製'+label);
  }catch{
    show(label,'<label>複製文字<textarea id="copy-preview" readonly rows="6">'+html(text)+'</textarea></label>',
      '<button type="button" data-action="cancel">關閉</button>',null);
    $('copy-preview').focus();
    $('copy-preview').select();
  }
}
$('copy-roster').onclick=()=>{
  const text=rosterCopyText(state.rosters[month]);
  if(text)void copyText(text,'當月人數');
};
function openSnackTaxSettings(){
  show('零食統編','<label>複製文字<textarea name="snackTaxText" rows="5">'+html(state.snackTaxText??'')+'</textarea></label>',
    actions('儲存'),async data=>{
      await repository.commit({type:'taxText',text:data.get('snackTaxText')});
      finish('已儲存零食統編');
    });
}
$('copy-snack-tax').onclick=()=>{
  if(state.snackTaxText?.trim())void copyText(state.snackTaxText,'零食統編');
  else if(ready)openSnackTaxSettings();
};
function applyPayroll(next){
  if(!payrollState||next.revision>=payrollState.revision)payrollState=next;
}
function refreshPayroll(){
  if(!payrollRequest){
    payrollRequest=payrollStore.load(window).then(applyPayroll).then(()=>true,()=>false).finally(()=>{payrollRequest=null;});
  }
  return payrollRequest;
}
async function openPayrollSettings(){
  if(!await refreshPayroll()){notice('無法同步薪轉帳號，請稍後再試。');return;}
  const {payroll,revision}=payrollState;
  show('薪轉帳號',
    '<p class="helper">合庫銀行 006 · 新店分行 0084</p>'+
    '<label>帳號<input name="payrollAccount" inputmode="numeric" autocomplete="off" maxlength="30" value="'+html(payroll?.account??'')+'" required></label>'+
    '<label>戶名<input name="payrollHolder" autocomplete="off" maxlength="60" value="'+html(payroll?.holder??'')+'" required></label>',actions('儲存'),async data=>{
      const value=normalizePayroll({account:data.get('payrollAccount'),holder:data.get('payrollHolder')});
      if(!value)throw new Error('請填寫數字帳號與戶名。');
      applyPayroll(await payrollStore.save(revision,value));
      finish('已儲存薪轉帳號');
    });
}
$('copy-payroll').onclick=()=>{
  if(payrollState?.payroll)void copyText(payrollCopyText(payrollState.payroll),'薪轉帳號');
  else if(payrollState)void openPayrollSettings();
  else void refreshPayroll().then(ok=>{
    if(!ok)notice('無法同步薪轉帳號，請稍後再試。');
    else if(payrollState.payroll)notice('薪轉帳號已載入，請再點一次複製。');
    else void openPayrollSettings();
  });
};
$('settings').onclick=openSettings;
function openSettings(){
  const target=month, ratio=state.ratios[target]??DEFAULT_RATIO;
  show('設定',
    '<div class="settings-section"><label>每人每月預算（元）<input name="rate" inputmode="decimal" value="'+state.rate/100+'" required></label>'+
    '<p class="helper">下次貼上名單時套用，不重算舊月份。</p></div>'+
    '<div class="settings-section"><p class="field">'+monthLabel(target)+'</p><button type="button" id="monthly-ratio">當月預算比例'+
    '<span class="helper">'+ratio.neihu/100+' : '+ratio.ruiguang/100+'</span></button></div>'+
    '<div class="settings-section"><button type="button" id="snack-tax-settings">編輯零食統編</button>'+
    '<button type="button" id="payroll-settings">編輯薪轉帳號</button>'+
    '<button type="button" id="preview-import">從採購記帳複製</button></div>',actions('儲存每人預算'),async data=>{
      await repository.commit({type:'rate',amount:checkMoney(data.get('rate'))});
      finish('已更新每人預算');
    });
  $('preview-import').onclick=openImport;
  $('snack-tax-settings').onclick=openSnackTaxSettings;
  $('payroll-settings').onclick=openPayrollSettings;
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
void refreshPayroll();
try {
  repository=await connect();
  repository.start(next=>{state=next;loaded=true;render();},(enabled,label)=>{
    ready=enabled;
    if(label.startsWith('無法')||label.includes('停止寫入'))loaded=true;
    $('sync').textContent=label;
    $('sync').hidden=enabled;
    render();
  });
} catch {
  loaded=true;
  $('sync').textContent='連線失敗，請重新整理';
  render();
}
