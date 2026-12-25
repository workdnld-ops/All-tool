import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { TASKS, compareRecords, normalizeRecords, periodOf } from "../apps/member-tracking/model.mjs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const html = read("apps/todo-board/index.html");
const source = (name) => html.match(new RegExp(`    (?:async )?function ${name}\\([\\s\\S]*?^    }`, "m"))[0];
const record = {
  id: "member-id", names: ["<b>Test Member</b>"], date: "2025-09-02", time: "12:30",
  deposit: null, pending: ["course"], customTasks: [{text:"Custom",pending:true},{text:"Done",pending:false}],
  notes: "<script>example</script>", completed: true,
  createdAt: "2025-09-01T00:00:00Z", updatedAt: "2025-09-01T00:00:00Z",
};

function fixture() {
  const state = { boxes:[{id:"default",name:"一般待辦"},{id:"office",name:"庶務資訊"}], activeBoxId:"office", activeMonth:"2026-07", cards:[] };
  const memberTracking = { records:null, reading:false, failed:false };
  const memberSection = { hidden:true }, memberStatus = { textContent:"" };
  const memberList = { innerHTML:"", replaceChildren(){ this.innerHTML=""; } };
  const requests = [];
  let response = { records:[record] };
  const context = vm.createContext({
    state, memberTracking, memberSection, memberStatus, memberList,
    MEMBER_BOX_ID:"member-tracking-view", MEMBER_BOX_NAME:"庶務資訊", DEFAULT_BOX:{id:"default"},
    TASKS, compareRecords, normalizeRecords, periodOf, AbortSignal, document:{hidden:false},
    fetch:async (url, options) => {
      requests.push({ url, options });
      if (!response) return { ok:false };
      return { ok:true, json:async () => response };
    },
  });
  for (const name of ["escapeHtml", "memberTrackingBoxId", "activeBoxId", "renderMemberRecord", "renderMemberTracking", "refreshMemberTracking"]) {
    vm.runInContext(source(name), context);
  }
  return { state, memberSection, memberStatus, memberList, requests,
    respond(data) { response=data; },
    refresh:() => vm.runInContext("refreshMemberTracking()", context),
    render:() => vm.runInContext("renderMemberTracking()", context),
  };
}

test("member records are read-only, escaped and visible in the existing office box regardless of completion or month", async () => {
  const f = fixture();
  await f.refresh();
  assert.equal(f.memberSection.hidden, false);
  assert.deepEqual(f.state.cards, []);
  assert.match(f.memberList.innerHTML, /已完成/);
  assert.match(f.memberList.innerHTML, /2025-09-02 12:30/);
  assert.match(f.memberList.innerHTML, /報課、Custom/);
  assert.match(f.memberList.innerHTML, /&lt;script&gt;example&lt;\/script&gt;/);
  assert.doesNotMatch(f.memberList.innerHTML, /<button|<input|<script|data-(?:edit|complete|card-id|drag)|未留訂金|Done/);
  assert.equal(f.requests[0].url, "/api/member-tracking");
  assert.equal(f.requests[0].options.cache, "no-store");
  assert.equal(f.requests[0].options.method, undefined);
  f.state.activeBoxId = "default";
  f.render();
  await f.refresh();
  assert.equal(f.memberSection.hidden, true);
  assert.equal(f.memberList.innerHTML, "");
  assert.equal(f.requests.length, 1);
});

test("the read-only fallback works without an office box; a failed fetch preserves records until the source no longer contains them", async () => {
  const f = fixture();
  f.state.boxes.pop();
  f.state.activeBoxId = "member-tracking-view";
  await f.refresh();
  assert.match(f.memberList.innerHTML, /Test Member/);
  for (const failure of [null, {records:[{}]}]) {
    f.respond(failure);
    await f.refresh();
    assert.match(f.memberList.innerHTML, /Test Member/);
    assert.match(f.memberStatus.textContent, /無法更新/);
  }
  f.respond({records:[]});
  await f.refresh();
  assert.doesNotMatch(f.memberList.innerHTML, /Test Member/);
  assert.match(f.memberStatus.textContent, /0 筆/);
});

test("the service worker leaves private member responses untouched", () => {
  const handlers = new Map();
  vm.runInNewContext(read("sw.js"), {
    URL, self:{location:{origin:"https://example.test"},addEventListener:(name, fn)=>handlers.set(name,fn)},
  });
  handlers.get("fetch")({request:new Request("https://example.test/api/member-tracking"),respondWith(){ assert.fail("member response must not enter SW cache"); }});
});
