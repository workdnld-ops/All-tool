import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const html = readFileSync(new URL("../apps/todo-board/index.html", import.meta.url), "utf8");
const data = readFileSync(new URL("../apps/todo-board/todo-data.js", import.meta.url), "utf8");
const source = name => html.match(new RegExp(`    function ${name}\\([\\s\\S]*?^    }`, "m"))[0];
const defaults = { enabled:true, daysBefore:2, time:"09:00", sentKeys:{old:true}, repeatUntilDone:true };
const recurrence = { type:"weekly", interval:2, weekdays:[1,4], monthMode:"same-day" };
const original = {
  id:"card", boxId:"default", order:3, title:"Test", notes:"Notes", dueDate:"2026-12-25",
  createdAt:"2026-12-01T00:00:00Z", updatedAt:"2026-12-01T00:00:00Z",
  pinned:true, completed:false, completedAt:"", reminder:defaults, recurrence,
};
function fixture(card=original) {
  const fields = {
    boxId:{value:"other"}, title:{value:card.title}, notes:{value:card.notes}, dueDate:{value:card.dueDate},
    pinned:{checked:card.pinned}, reminderEnabled:{checked:card.reminder.enabled},
    recurrenceType:{value:card.recurrence.type}, recurrenceInterval:{value:card.recurrence.interval},
    monthMode:{value:card.recurrence.monthMode},
  };
  const state = {
    boxes:[{id:"default"},{id:"other"}], editingId:card.id,
    selectedWeekdays:new Set(card.recurrence.weekdays),
    cards:[card,{...original,id:"pin",boxId:"other",order:7},{...original,id:"done",boxId:"other",completed:true,order:9}],
  };
  const context = vm.createContext({
    state, fields, DEFAULT_BOX:{id:"default"}, DEFAULT_REMINDER:defaults, DEFAULT_RECURRENCE:recurrence,
    todayKey:()=> "2026-12-22",
  });
  vm.runInContext(data.match(/export function normalizeCard\([\s\S]*?^}/m)[0].replace("export ",""),context);
  for(const name of ["orderForBox","formCard"]) vm.runInContext(source(name),context);
  return {state,fields,save:()=>JSON.parse(JSON.stringify(vm.runInContext("formCard()",context)))};
}

test("moving a pinned card changes its box and appends it to the destination while retaining its identity and settings",()=>{
  const {fields,save}=fixture();
  const moved=save();
  assert.deepEqual(moved,{...original,boxId:"other",order:8});
  fields.boxId.value="default";
  assert.deepEqual(save(),original);
  fields.boxId.value="unknown";
  assert.throws(save,/有效的卡片匣/);
  assert.equal(original.boxId,"default");
});

test("completed cards keep their completion state, and new cards can choose a different box",()=>{
  const completed={...original,completed:true,completedAt:"2026-12-25T01:00:00Z"};
  const {fields,state,save}=fixture(completed);
  const moved=save();
  assert.equal(moved.boxId,"other");
  assert.equal(moved.order,10);
  assert.equal(moved.completed,true);
  assert.equal(moved.completedAt,completed.completedAt);
  state.editingId="";
  fields.pinned.checked=false;
  const fresh=save();
  assert.equal(fresh.boxId,"other");
  assert.equal(fresh.completed,false);
});

test("moving a card leaves the current box, tab, and month unchanged",()=>{
  const submit=html.match(/form\.addEventListener\("submit", async \(event\) => \{[\s\S]*?^    \}\);/m)[0];
  assert.match(submit,/await saveCard\(card\)/);
  assert.doesNotMatch(submit,/state\.active(BoxId|Tab|Month)\s*=/);
  assert.match(source("focusTargetCard"), /cardId === focusedCardId/);
});
