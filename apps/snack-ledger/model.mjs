export const STORES = {neihu:'內湖', ruiguang:'瑞光'};
export const DEFAULT_RATE = 15000;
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

export function fromRoster(count, rate) {
  if (!Number.isSafeInteger(count) || count < 1 || !cents(rate) || rate > INPUT_LIMIT || !cents(count * rate)) {
    throw new Error('請確認名單人數及每人預算。');
  }
  const total = count * rate;
  const neihu = Math.round(total / 3);
  return {count, rate, neihu, ruiguang:total-neihu};
}
export function checkMoney(input, allowZero = true) {
  const raw = String(input).trim();
  const amount = Math.round(Number(raw)*100);
  if (!/^\d{1,7}(?:\.\d{1,2})?$/.test(raw) || amount > INPUT_LIMIT || (!allowZero && amount === 0)) {
    throw new Error((allowZero?'金額可從 0 元開始':'金額須大於 0 元')+'，上限 1,000,000 元，最多兩位小數。');
  }
  return amount;
}
export const emptyState = () => ({version:1, rate:DEFAULT_RATE, entries:{}, budgets:{}, copied:{}});
const optionalCents = value => value === undefined || cents(value);
function validBudget(budget) {
  return object(budget) && ['neihu','ruiguang','count','rate'].every(key=>optionalCents(budget[key])) &&
    storeKeys(budget).length > 0;
}
const storeKeys = budget => Object.keys(STORES).filter(key=>budget[key] !== undefined);
function validEntry(row) {
  return object(row) && storeValid(row.store) && validMonth(row.month) &&
    (row.date === '' || (validDate(row.date) && row.date.startsWith(row.month))) &&
    cents(row.amount) && row.amount > 0 && typeof row.note === 'string';
}
const sameEntry = (a,b) => !!b && ['store','month','date','amount','note'].every(key=>a[key] === b[key]);
export function decodeState(raw) {
  if (raw === null) return emptyState();
  const fail = () => { throw new Error('零食櫃資料格式不正確，已停止寫入。'); };
  if (!object(raw) || raw.version !== 1 || !cents(raw.rate) || raw.rate > INPUT_LIMIT) return fail();
  const {entries = {}, budgets = {}, copied = {}} = raw;
  if (!object(entries) || !object(budgets) || !object(copied) ||
    !Object.entries(entries).every(([id,row])=>idValid(id)&&validEntry(row)) ||
    !Object.entries(budgets).every(([month,budget])=>validMonth(month)&&validBudget(budget)) ||
    !Object.entries(copied).every(([id,value])=>idValid(id)&&value===true)) return fail();
  return {...raw,entries,budgets,copied};
}
export function applyCommand(raw, command) {
  const state = structuredClone(decodeState(raw));
  if (command.type === 'add' || command.type === 'edit' || command.type === 'delete') {
    if (!idValid(command.id)) throw new Error('支出識別碼不正確。');
    const existing = state.entries[command.id];
    if (command.type === 'add' ? existing : !existing || !sameEntry(existing,command.previous)) {
      throw new Error('這筆支出已在其他裝置變更，請重新開啟。');
    }
    if (command.type === 'delete') delete state.entries[command.id];
    else {
      if (!validEntry(command.row) || !validDate(command.row.date) || command.row.amount > INPUT_LIMIT || command.row.note.length > 100) {
        throw new Error('請確認店別、日期、金額與備註。');
      }
      state.entries[command.id] = command.row;
    }
  } else if (command.type === 'rate') {
    if (!cents(command.amount) || command.amount > INPUT_LIMIT) throw new Error('每人預算格式不正確。');
    state.rate = command.amount;
  } else if (command.type === 'budget' || command.type === 'roster') {
    if (!validMonth(command.month)) throw new Error('月份不正確。');
    if (command.type === 'roster') state.budgets[command.month] = fromRoster(command.count, state.rate);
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
