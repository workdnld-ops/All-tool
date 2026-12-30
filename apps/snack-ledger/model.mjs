export const STORES = {neihu:'內湖', ruiguang:'瑞光'};
export const DEFAULT_RATE = 15000;
export const DEFAULT_RATIO = Object.freeze({neihu:100,ruiguang:200});
export const PURCHASE_NUMBERS = Object.freeze([1,2,3,4,5,6,7,8]);
const MONTHLY_PURCHASE_LIMIT = 4;
export const ROSTER_GROUPS = Object.freeze({fullTime:'正職',partTime:'兼職'});
export const INVOICE_MARKS = Object.freeze({received:'發票取得',printed:'發票列印'});
const validNumber = number => PURCHASE_NUMBERS.includes(number);
const INPUT_LIMIT = 100000000;
const storeValid = key => Object.hasOwn(STORES,key);
const cents = value => Number.isSafeInteger(value) && value >= 0;
const object = value => !!value && typeof value === 'object' && !Array.isArray(value);
const idValid = value => typeof value === 'string' && !!value && !/[.#$\[\]\/\u0000-\u001f\u007f]/.test(value) && !['__proto__','constructor','prototype'].includes(value);
export const validMonth = value => typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value) && value >= '1900-01';
export function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || !validMonth(value.slice(0,7))) return false;
  const date = new Date(value+'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === value;
}
export const countRoster = text => new Set(String(text).split(/[\t\r\n]+/).map(name=>name.trim()).filter(Boolean)).size;

export function rosterTotal(roster) {
  return roster && cents(roster.fullTime) && cents(roster.partTime)?roster.fullTime+roster.partTime:null;
}
export function rosterCopyText(roster) {
  const total = rosterTotal(roster);
  if (total===null) return '';
  return '總人數：'+total+'人\n正職：'+roster.fullTime+'人\n兼職：'+roster.partTime+'人';
}
export function normalizePayroll(value) {
  const {account,holder}=value??{};
  if (typeof account!=='string' || !/^\d{1,30}$/.test(account.trim()) ||
    typeof holder!=='string' || !holder.trim() || holder.trim().length>60 || /[\u0000-\u001f\u007f]/.test(holder)) return null;
  return {account:account.trim(),holder:holder.trim()};
}
export function payrollCopyText(value) {
  const payroll=normalizePayroll(value);
  return payroll ? '1.合庫銀行\n2.006\n3.新店分行\n4.0084\n5.'+payroll.account+'\n6.'+payroll.holder : '';
}
function validRoster(roster) {
  return object(roster) && Object.keys(roster).length>0 &&
    Object.entries(roster).every(([key,value])=>Object.hasOwn(ROSTER_GROUPS,key)&&cents(value)) &&
    (rosterTotal(roster)===null || cents(rosterTotal(roster)));
}
export function remainingPurchaseCounts(monthEntries) {
  const remaining = Object.fromEntries(Object.keys(STORES).map(store=>[store,MONTHLY_PURCHASE_LIMIT]));
  for (const row of monthEntries) remaining[row.store] = Math.max(0,remaining[row.store]-1);
  return remaining;
}
function occupiedNumbers(entries,store,month,excludeId) {
  return new Set(Object.entries(entries)
    .filter(([id,row])=>id!==excludeId&&row.store===store&&row.month===month)
    .map(([,row])=>purchaseDetails(row).number).filter(validNumber));
}
export function purchaseNumberAvailability(entries,store,month,editingId=null) {
  const first=PURCHASE_NUMBERS.slice(0,MONTHLY_PURCHASE_LIMIT);
  const extra=PURCHASE_NUMBERS.slice(MONTHLY_PURCHASE_LIMIT);
  if(!storeValid(store)||!validMonth(month))return {numbers:first,disabled:first,suggested:null};
  const occupied=occupiedNumbers(entries,store,month,editingId);
  const original=editingId?entries[editingId]:null;
  const originalNumber=purchaseDetails(original).number;
  const retainsNumber=original?.store===store&&original?.month===month;
  const available=number=>!occupied.has(number)||(retainsNumber&&number===originalNumber);
  let numbers=first.some(available)?first:extra;
  // An existing overflow card may keep its number even after a first-group entry is removed.
  if(original&&originalNumber>MONTHLY_PURCHASE_LIMIT&&numbers===first)numbers=PURCHASE_NUMBERS;
  if(retainsNumber&&first.includes(originalNumber)&&first.every(number=>occupied.has(number)||number===originalNumber))numbers=PURCHASE_NUMBERS;
  return {numbers,disabled:numbers.filter(number=>!available(number)),suggested:numbers.find(available)??null};
}
export function purchaseAllowance(remaining,purchasesLeft) {
  if (!purchasesLeft) return null;
  const wholeDollars = Math.round(Math.abs(remaining)/(purchasesLeft*100));
  return wholeDollars*(remaining<0?-100:100)||0;
}
const roundToDollar = amount => (Math.round(Math.abs(amount)/100)*Math.sign(amount)*100)||0;
export function roundBudgetDisplay(neihu,ruiguang) {
  const first = neihu===undefined?undefined:roundToDollar(neihu);
  // Keep the displayed shares equal to the combined amount rounded to dollars.
  const second = ruiguang===undefined?undefined:
    first===undefined?roundToDollar(ruiguang):roundToDollar(neihu+ruiguang)-first;
  return {neihu:first,ruiguang:second};
}
const RATIO_ERROR = '比例請填 0 至 10,000，最多兩位小數，兩店不能同時為 0。';
function validRatio(ratio) {
  return object(ratio) && ['neihu','ruiguang'].every(key=>cents(ratio[key]) && ratio[key]<=1000000) &&
    ratio.neihu+ratio.ruiguang>0;
}
export function checkRatio(neihu,ruiguang) {
  const weights = [neihu,ruiguang].map(value=>{
    const raw = String(value).trim();
    return /^\d{1,5}(?:\.\d{1,2})?$/.test(raw)?Math.round(Number(raw)*100):NaN;
  });
  const ratio = {neihu:weights[0],ruiguang:weights[1]};
  if (!validRatio(ratio)) throw new Error(RATIO_ERROR);
  return ratio;
}
export function splitBudget(total,ratio=DEFAULT_RATIO) {
  if (!validRatio(ratio)) throw new Error(RATIO_ERROR);
  if (!cents(total)) throw new Error('總預算金額不正確。');
  if (!ratio.ruiguang) return {neihu:total,ruiguang:0};
  // Round one share to a dollar and give the other store the exact remainder.
  const divisor = BigInt(ratio.neihu+ratio.ruiguang)*100n;
  const rounded = (BigInt(total)*BigInt(ratio.neihu)+divisor/2n)/divisor;
  const neihu = Math.min(Number(rounded),Math.floor(total/100))*100;
  return {neihu,ruiguang:total-neihu};
}
export function fromRoster(count, rate, ratio=DEFAULT_RATIO) {
  if (!cents(count) || !cents(rate) || rate > INPUT_LIMIT || !cents(count * rate)) {
    throw new Error('請確認名單人數及每人預算。');
  }
  return {count,rate,...splitBudget(count*rate,ratio)};
}
export function checkMoney(input, allowZero = true) {
  const raw = String(input).trim();
  const amount = Math.round(Number(raw)*100);
  if (!/^\d{1,7}(?:\.\d{1,2})?$/.test(raw) || amount > INPUT_LIMIT || (!allowZero && amount === 0)) {
    throw new Error((allowZero?'金額可從 0 元開始':'金額須大於 0 元')+'，上限 1,000,000 元，最多兩位小數。');
  }
  return amount;
}
export const emptyState = () => ({version:1, rate:DEFAULT_RATE, entries:{}, budgets:{}, ratios:{}, rosters:{}, copied:{}, invoiceMarks:{}});
const optionalCents = value => value === undefined || cents(value);
function validBudget(budget) {
  return object(budget) && ['neihu','ruiguang','count','rate'].every(key=>optionalCents(budget[key])) &&
    storeKeys(budget).length > 0;
}
const storeKeys = budget => Object.keys(STORES).filter(key=>budget[key] !== undefined);
function validEntry(row) {
  return object(row) && storeValid(row.store) && validMonth(row.month) &&
    (row.date === '' || (validDate(row.date) && row.date.startsWith(row.month))) &&
    cents(row.amount) && row.amount > 0 && typeof row.note === 'string' &&
    ((row.number === undefined && row.buyer === undefined) ||
      (validNumber(row.number) && typeof row.buyer === 'string' && row.buyer.length <= 100));
}
const sameEntry = (a,b) => !!b && ['store','month','date','amount','note','number','buyer'].every(key=>a[key] === b[key]);
const validMarks = marks => object(marks) &&
  Object.entries(marks).every(([key,value])=>Object.hasOwn(INVOICE_MARKS,key)&&typeof value==='boolean');

export function purchaseDetails(row) {
  if (validNumber(row?.number)) return {number:row.number,buyer:row.buyer.trim()};
  // Only recover a single numbered purchase from the original naming format.
  const match = row?.note.trim().match(/^零食\s*([1-8])\uFE0F?\u20E3\s*(.*)$/u);
  if (match && !/\u20E3/u.test(match[2])) return {number:Number(match[1]),buyer:match[2].trim()};
  return {number:null,buyer:''};
}
export function purchaseTitle(row) {
  const {number,buyer} = purchaseDetails(row);
  return '零食'+(number===null?'':number+'\uFE0F\u20E3')+buyer;
}
export function summarizePurchases(entries) {
  const totals = {neihu:0,ruiguang:0,self:0,others:0};
  for (const row of entries) {
    totals[row.store]+=row.amount;
    totals[purchaseDetails(row).buyer?'others':'self']+=row.amount;
  }
  return totals;
}
export function decodeState(raw) {
  if (raw === null) return emptyState();
  const fail = () => { throw new Error('零食櫃資料格式不正確，已停止寫入。'); };
  if (!object(raw) || raw.version !== 1 || !cents(raw.rate) || raw.rate > INPUT_LIMIT) return fail();
  const {entries = {}, budgets = {}, ratios = {}, rosters = {}, copied = {}, invoiceMarks = {}, snackTaxText} = raw;
  if ((snackTaxText!==undefined && typeof snackTaxText!=='string') ||
    !object(entries) || !object(budgets) || !object(ratios) || !object(rosters) || !object(copied) || !object(invoiceMarks) ||
    !Object.entries(entries).every(([id,row])=>idValid(id)&&validEntry(row)) ||
    !Object.entries(budgets).every(([month,budget])=>validMonth(month)&&validBudget(budget)) ||
    !Object.entries(ratios).every(([month,ratio])=>validMonth(month)&&validRatio(ratio)) ||
    !Object.entries(rosters).every(([month,roster])=>validMonth(month)&&validRoster(roster)) ||
    !Object.entries(copied).every(([id,value])=>idValid(id)&&value===true) ||
    !Object.entries(invoiceMarks).every(([id,marks])=>idValid(id)&&validMarks(marks))) return fail();
  // Ignore marks left by a deletion from an older client.
  const activeMarks = Object.fromEntries(Object.entries(invoiceMarks).filter(([id])=>Object.hasOwn(entries,id)));
  return {...raw,entries,budgets,ratios,rosters,copied,invoiceMarks:activeMarks};
}
export function applyCommand(raw, command) {
  const state = structuredClone(decodeState(raw));
  if (command.type === 'add' || command.type === 'edit' || command.type === 'delete') {
    if (!idValid(command.id)) throw new Error('支出識別碼不正確。');
    const existing = state.entries[command.id];
    if (command.type === 'add' ? existing : !existing || !sameEntry(existing,command.previous)) {
      throw new Error('這筆支出已在其他裝置變更，請重新開啟。');
    }
    if (command.type === 'delete') {
      delete state.entries[command.id];
      delete state.invoiceMarks[command.id];
    }
    else {
      const row = command.row && {...command.row,note:existing?.note ?? ''};
      const keepsUnknownDate = row?.date === '' && existing?.date === '' && row.month === existing.month;
      if (!validEntry(row) || !validNumber(row.number) || (!keepsUnknownDate && !validDate(row.date)) || row.amount > INPUT_LIMIT) {
        throw new Error('請確認店別、日期、金額、編號與採買人。');
      }
      const keepsExistingNumber=existing?.store===row.store&&existing?.month===row.month&&purchaseDetails(existing).number===row.number;
      if(!keepsExistingNumber&&occupiedNumbers(state.entries,row.store,row.month,command.id).has(row.number)){
        throw new Error('這個店別與月份已使用此編號，請重新選擇。');
      }
      state.entries[command.id] = {...row,buyer:row.buyer.trim()};
    }
  } else if (command.type === 'invoiceMark') {
    if (!idValid(command.id) || !Object.hasOwn(state.entries,command.id)) throw new Error('這筆支出已不存在，請重新整理。');
    if (!Object.hasOwn(INVOICE_MARKS,command.mark) || typeof command.value!=='boolean') throw new Error('發票註記格式不正確。');
    const marks = {...state.invoiceMarks[command.id]};
    if (command.value) marks[command.mark] = true;
    else delete marks[command.mark];
    if (Object.keys(marks).length) state.invoiceMarks[command.id] = marks;
    else delete state.invoiceMarks[command.id];
  } else if (command.type === 'rate') {
    if (!cents(command.amount) || command.amount > INPUT_LIMIT) throw new Error('每人預算格式不正確。');
    state.rate = command.amount;
  } else if (command.type === 'taxText') {
    if (typeof command.text!=='string') throw new Error('零食統編文字格式不正確。');
    state.snackTaxText = command.text;
  } else if (['budget','roster','rosterGroup','ratio'].includes(command.type)) {
    if (!validMonth(command.month)) throw new Error('月份不正確。');
    if (command.type === 'roster') state.budgets[command.month] = fromRoster(command.count,state.rate,state.ratios[command.month]);
    else if (command.type === 'rosterGroup') {
      if (!Object.hasOwn(ROSTER_GROUPS,command.group) || !cents(command.count)) throw new Error('名單類別或人數不正確。');
      const roster = {...state.rosters[command.month],[command.group]:command.count};
      if (!validRoster(roster)) throw new Error('名單人數不正確。');
      const total = rosterTotal(roster);
      if (total!==null) state.budgets[command.month] = fromRoster(total,state.rate,state.ratios[command.month]);
      state.rosters[command.month] = roster;
    }
    else if (command.type === 'ratio') {
      if (!validRatio(command.ratio)) throw new Error(RATIO_ERROR);
      const budget = state.budgets[command.month];
      if (budget) {
        const total = (budget.neihu??0)+(budget.ruiguang??0);
        state.budgets[command.month] = {...budget,...splitBudget(total,command.ratio)};
      }
      state.ratios[command.month] = command.ratio;
    }
    else {
      if (!storeValid(command.store) || !cents(command.amount) || command.amount > INPUT_LIMIT) throw new Error('店別或預算不正確。');
      state.budgets[command.month] = {...state.budgets[command.month],[command.store]:command.amount};
    }
  } else if (command.type === 'import') {
    for (const item of command.months) {
      if (!validMonth(item.month)) throw new Error('匯入月份不正確。');
      if (!state.budgets[item.month] && item.budget) {
        if (!validBudget(item.budget)) throw new Error('匯入預算不正確。');
        state.budgets[item.month] = item.budget;
      }
      for (const {id,row} of item.entries) {
        if (!idValid(id) || !id.startsWith('old_') || !validEntry(row) || row.month !== item.month) {
          throw new Error('匯入支出格式不正確。');
        }
        if (state.copied[id] || state.entries[id]) continue;
        state.entries[id] = row;
        state.copied[id] = true;
      }
    }
  } else throw new Error('未知的帳本操作。');
  return state;
}

const pairs = value => value && typeof value === 'object' ? Object.entries(value) : [];
const toCents = value => typeof value === 'number' && Number.isFinite(value) ? Math.round(value*100) : NaN;
function oldBudget(value) {
  if (!object(value)) return null;
  const neihu = toCents(value.neihu), ruiguang = toCents(value.ruiguang);
  if (!cents(neihu) || !cents(ruiguang)) return null;
  const count = cents(value.employeeCount) ? value.employeeCount : 0;
  const rate = toCents(value.perPerson);
  return {neihu, ruiguang, count, ...(cents(rate)?{rate}:{})};
}
function oldDate(value, month) {
  const match = typeof value === 'string' && /^(\d{1,2})\/(\d{1,2})$/.exec(value.trim());
  if (!match || Number(match[1]) !== Number(month.slice(5))) return '';
  const date = month+'-'+match[2].padStart(2,'0');
  return validDate(date)?date:'';
}
export function previewLegacy({active, archived, tags}) {
  const tagNames = new Map(pairs(tags).map(([key,tag])=>[key,typeof tag?.name==='string'?tag.name.trim():'']));
  const lists = new Map([...pairs(archived),...pairs(active)]);
  const groups = new Map();
  const skipped = {excluded:0, store:0, month:0, amount:0};
  for (const [listId,list] of lists) {
    const match = typeof list?.name === 'string' && /^(\d{4})\s*\/\s*(\d{1,2})\s*月$/.exec(list.name.trim());
    const month = match ? match[1]+'-'+match[2].padStart(2,'0') : '';
    const budget = oldBudget(list?.snackBudget);
    const group = groups.get(month) ?? {month,entries:[],budget:null,conflict:false};
    for (const [cardId,card] of pairs(list?.cards)) {
      if (typeof card?.content !== 'string' || !card.content.includes('零食')) continue;
      if (!validMonth(month)) { skipped.month++; continue; }
      if (card.status === 'excluded') { skipped.excluded++; continue; }
      const store = Object.keys(STORES).find(key=>STORES[key]===tagNames.get(String(card.tagId)));
      if (!store) { skipped.store++; continue; }
      const amount = toCents(card.amount);
      if (!cents(amount) || !amount) { skipped.amount++; continue; }
      const id = 'old_'+encodeURIComponent(JSON.stringify([listId,cardId])).replaceAll('.','%2E');
      if (new TextEncoder().encode(id).length > 768) { skipped.amount++; continue; }
      group.entries.push({id,row:{month,store,date:oldDate(card.date,month),amount,note:card.content}});
    }
    if (!validMonth(month)) continue;
    if (budget) {
      if (group.budget && JSON.stringify(group.budget)!==JSON.stringify(budget)) group.conflict=true;
      group.budget ??= budget;
    }
    if (group.entries.length || group.budget) groups.set(month,group);
  }
  const months = [...groups.values()].sort((a,b)=>b.month.localeCompare(a.month))
    .map(item=>item.conflict?{...item,budget:null}:item);
  return {months,skipped};
}
