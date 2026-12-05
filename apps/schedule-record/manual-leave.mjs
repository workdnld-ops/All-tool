export const MANUAL_LEAVE_PATH = "users/single-user/scheduleRecord/manualLeave";

export function manualDateKey({ year, month, day }) {
  return [String(year).padStart(4, "0"), String(month).padStart(2, "0"), String(day).padStart(2, "0")].join("-");
}

function readDate(key) {
  if (typeof key !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(key)) return null;
  const [year, month, day] = key.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  if (manualDateKey({year:date.getFullYear(),month:date.getMonth()+1,day:date.getDate()}) !== key) return null;
  return {year,month,day,date};
}

export function normalizeManualLeaves(value) {
  return new Set(Object.keys(value ?? {}).filter(key => value[key] === true && readDate(key)));
}

export function overlayManualLeaves(records, leaves, monthKey) {
  const byDate = new Map(records.map(record => [manualDateKey(record), record]));
  for (const key of leaves) {
    if (!key.startsWith(monthKey + "-") && !byDate.has(key)) continue;
    const info = readDate(key);
    if (!info) continue;
    const {year,month,day,date} = info;
    byDate.set(key,{year,month,day,weekday:"日一二三四五六"[date.getDay()],type:"leave",source:"manual"});
  }
  return [...byDate.values()];
}

export function formatScheduleRecord(record, changed = false) {
  const date = record.month + "/" + record.day + " (" + record.weekday + ") ";
  if (record.source === "manual") return date + "休假（手動）";
  return (record.conflict ? "⚠ " : "") + (changed ? "★ " : "") + date +
    (record.type === "shift" ? record.time : "休假");
}

export function writeManualLeave(sdk, database, key, enabled) {
  if (!readDate(key) || typeof enabled !== "boolean") throw new Error("無效的排班日期");
  return sdk.set(sdk.ref(database, MANUAL_LEAVE_PATH + "/" + key), enabled ? true : null);
}
