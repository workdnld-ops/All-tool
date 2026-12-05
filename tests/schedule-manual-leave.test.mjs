import test from "node:test";
import assert from "node:assert/strict";
import {
  MANUAL_LEAVE_PATH, manualDateKey, normalizeManualLeaves, overlayManualLeaves, formatScheduleRecord, writeManualLeave,
} from "../apps/schedule-record/manual-leave.mjs";

const shift = {year:2026,month:12,day:5,weekday:"六",type:"shift",source:"schedule",time:"10:00-18:00",conflict:true};

test("a manual leave supersedes the imported shift without changing the source and can be undone", () => {
  const input = [shift];
  const leaves = normalizeManualLeaves({"2026-12-05":true});
  const [manual] = overlayManualLeaves(input, leaves, "2026-12");
  assert.equal(manualDateKey(manual),"2026-12-05");
  assert.equal(manual.source,"manual");
  assert.equal(manual.type,"leave");
  assert.equal(manual.conflict,undefined);
  assert.equal(shift.type,"shift");
  assert.equal(formatScheduleRecord(manual,true),"12/5 (六) 休假（手動）");
  assert.equal(formatScheduleRecord(overlayManualLeaves(input,new Set(),"2026-12")[0],true),"⚠ ★ 12/5 (六) 10:00-18:00");
});

test("empty days can be set, invalid dates are ignored, and months stay independent", () => {
  const leaves=normalizeManualLeaves({
    "2026-12-20":true,"2027-01-01":true,"2027-02-29":true,"2028-02-29":true,
    "2026-12-1":true,"2026-13-01":true,"2026-12-10":false,
  });
  assert.deepEqual([...leaves],["2026-12-20","2027-01-01","2028-02-29"]);
  assert.deepEqual(overlayManualLeaves([],leaves,"2026-12").map(manualDateKey),["2026-12-20"]);
  assert.deepEqual(overlayManualLeaves([],leaves,"2027-01").map(manualDateKey),["2027-01-01"]);
  const overflowShift = {...shift,year:2027,month:1,day:1};
  assert.equal(overlayManualLeaves([overflowShift],leaves,"2026-12").find(record=>record.day===1).source,"manual");
});

test("manual edits write only the selected date in the independent Firebase node", async () => {
  const calls=[];
  const sdk={ref:(database,path)=>[database,path],set:async(ref,value)=>calls.push({ref,value})};
  await writeManualLeave(sdk,"db","2026-12-05",true);
  await writeManualLeave(sdk,"db","2026-12-05",false);
  assert.deepEqual(calls,[
    {ref:["db",MANUAL_LEAVE_PATH+"/2026-12-05"],value:true},
    {ref:["db",MANUAL_LEAVE_PATH+"/2026-12-05"],value:null},
  ]);
  assert.throws(()=>writeManualLeave(sdk,"db","2026-12-32",true),/日期/);
});
