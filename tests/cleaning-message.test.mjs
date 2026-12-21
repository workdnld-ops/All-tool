import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { cleaningStoreHeading } from "../apps/cleaning-schedule/cleaning-message.mjs";

const STORE_OPTIONS = [{ id: "neihu", name: "內湖" }, { id: "ruiguang", name: "瑞光" }];
const readFunction = (html, name) => html.match(new RegExp("    function " + name + "\\([^\\n]*\\) \\{[\\s\\S]*?\\n    \\}"))[0];
const expected = "打掃14:00-15:00\n\n1️⃣內湖\n雪機檢查：同仁甲\n\n2️⃣瑞光\n擦玻璃：同仁乙";

test("cleaning current and historical exports use the same fixed numbered store headings", () => {
  const main = readFileSync(new URL("../apps/cleaning-schedule/index.html", import.meta.url), "utf8");
  const stats = readFileSync(new URL("../apps/cleaning-schedule/stats.html", import.meta.url), "utf8");
  const plan = {
    neihu: { taskIds: ["a"], assignments: { a: ["alice"] }, extraTaskIds: [] },
    ruiguang: { taskIds: ["b"], assignments: { b: ["bob"] }, extraTaskIds: [] },
  };
  const tasks = { a: "雪機檢查", b: "擦玻璃" }, staff = { alice: "同仁甲", bob: "同仁乙" };
  const current = runInNewContext(readFunction(main, "lineForStore") + "\n" + readFunction(main, "buildLineMessage") + "\nbuildLineMessage()", {
    STORE_OPTIONS, cleaningStoreHeading, plan, findTask: id => ({name:tasks[id]}), findStaff: id => ({name:staff[id]}),
    startTime: {value:"14:00"}, endTime: {value:"15:00"},
  });
  const record = { startTime:"14:00", endTime:"15:00", stores:Object.fromEntries(STORE_OPTIONS.map(store=>[
    store.id, {storeName:store.name, taskIds:plan[store.id].taskIds,
      assignments:Object.fromEntries(Object.entries(plan[store.id].assignments).map(([id, ids])=>[
        id,{ taskName:tasks[id], staffNames:ids.map(id=>staff[id]) },
      ])) },
  ])) };
  const history = runInNewContext(readFunction(stats, "lineForStoredStore") + "\n" + readFunction(stats, "buildHistoryMessage") + "\nbuildHistoryMessage(record)", {
    STORE_OPTIONS, cleaningStoreHeading, record,
  });
  assert.equal(current, expected);
  assert.equal(history, expected);
});
