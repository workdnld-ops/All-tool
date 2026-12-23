export const TASKS = Object.freeze({deposit:"留訂金", course:"報課", contract:"簽合約"});
const dateFormat = new Intl.DateTimeFormat("sv-SE", {timeZone:"Asia/Taipei", year:"numeric", month:"2-digit", day:"2-digit"});
const timeFormat = new Intl.DateTimeFormat("en-GB", {timeZone:"Asia/Taipei", hour:"2-digit", minute:"2-digit", hourCycle:"h23"});
export const localDate = (date = new Date()) => dateFormat.format(date);
export const currentTime = (date = new Date()) => timeFormat.format(date);
export const validTime = value => value === "" || typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
export function validDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === value;
}
export const dayDiff = (date, now = new Date()) => (Date.parse(date+"T00:00:00Z") - Date.parse(localDate(now)+"T00:00:00Z")) / 86400000;
export function periodOf(record, now = new Date()) {
  const diff = dayDiff(record.date, now);
  return diff < 0 || diff === 0 && record.time && record.time < currentTime(now) ? "overdue" : diff === 0 ? "today" : "upcoming";
}
export function compareRecords(a,b) {
  const key = record => record.date+"T"+(record.time||"23:59");
  return key(a).localeCompare(key(b)) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);
}
export function normalizeCustomTasks(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set(), result = [];
  for (const item of list) {
    if (!item || typeof item.text !== "string") continue;
    const text = item.text.trim().slice(0,100);
    if (!text || seen.has(text)) continue;
    seen.add(text);
    result.push({text,pending:item.pending!==false});
    if (result.length >= 50) break;
  }
  return result;
}
const timestamp = value => typeof value === "string" && Number.isFinite(Date.parse(value));
export function normalizeRecords(raw) {
  if (!Array.isArray(raw) || raw.length > 10000) throw Error("invalid records");
  const ids = new Set();
  return raw.map(record => {
    if (!record || typeof record !== "object" ||
      typeof record.id !== "string" || !record.id.trim() || record.id.length > 100 || ids.has(record.id) ||
      !Array.isArray(record.names) || !record.names.length || record.names.length > 50 ||
      record.names.some(name=>typeof name !== "string" || !name.trim() || name.length > 100) ||
      !validDate(record.date) || !validTime(record.time ?? "") ||
      !timestamp(record.createdAt) || !timestamp(record.updatedAt) ||
      typeof record.deposit !== "boolean" || typeof record.completed !== "boolean" ||
      typeof record.notes !== "string" || record.notes.length > 2000 ||
      !Array.isArray(record.pending) || record.pending.some(key=>!Object.hasOwn(TASKS,key)) ||
      (record.customTasks !== undefined && (!Array.isArray(record.customTasks) || record.customTasks.length>50 ||
        record.customTasks.some(task=>!task || typeof task.text!=="string" || !task.text.trim() || task.text.length>100 || typeof task.pending!=="boolean")))) {
      throw Error("invalid record");
    }
    ids.add(record.id);
    return {
      id:record.id, names:record.names.map(name=>name.trim()), date:record.date, time:record.time??"",
      deposit:record.deposit, pending:[...new Set(record.pending.filter(key=>!(record.deposit&&key==="deposit")))],
      customTasks:normalizeCustomTasks(record.customTasks), notes:record.notes, completed:record.completed,
      createdAt:new Date(record.createdAt).toISOString(), updatedAt:new Date(record.updatedAt).toISOString(),
    };
  });
}
export function mergeBackup(records, imported) {
  const byId = new Map(normalizeRecords(records).map(record=>[record.id,record]));
  for (const record of normalizeRecords(imported)) {
    const existing = byId.get(record.id);
    if (!existing || record.updatedAt > existing.updatedAt) byId.set(record.id,record);
  }
  return normalizeRecords([...byId.values()]);
}

export function setTaskPending(record,kind,key,pending,now=new Date()) {
  if (typeof pending !== "boolean" || !record) throw Error("invalid task");
  if (kind === "standard") {
    if (!Object.hasOwn(TASKS,key) || key==="deposit" && record.deposit && pending) throw Error("invalid task");
    if (record.pending.includes(key) === pending) return record;
    const next=new Set(record.pending);
    if(pending)next.add(key);else next.delete(key);
    return {...record,pending:[...next],updatedAt:now.toISOString()};
  }
  if(kind==="custom"){
    const task=(record.customTasks||[]).find(item=>item.text===key);
    if(!task)throw Error("invalid task");
    if(task.pending===pending)return record;
    return {...record,customTasks:record.customTasks.map(item=>item.text===key?{...item,pending}:item),updatedAt:now.toISOString()};
  }
  throw Error("invalid task");
}
