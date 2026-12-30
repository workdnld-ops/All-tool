import { cp, mkdir, rm } from "node:fs/promises";
import path from "node:path";

const root = process.cwd();
const deployDir = path.join(root, "deploy");

const copyItems = [
  ["index.html", "index.html"],
  ["manifest.json", "manifest.json"],
  ["sw.js", "sw.js"],
  ["_routes.json", "_routes.json"],
  ["assets", "assets"],
  ["apps/credit-card-slip-stats", "apps/credit-card-slip-stats"],
  ["apps/purchase-accounting/dist", "apps/purchase-accounting/dist"],
  ["apps/snack-ledger", "apps/snack-ledger"],
  ["apps/drink-calculator", "apps/drink-calculator"],
  ["apps/cleaning-schedule", "apps/cleaning-schedule"],
  ["apps/celebration-calculator", "apps/celebration-calculator"],
  ["apps/schedule-record", "apps/schedule-record"],
  ["apps/staff-parking", "apps/staff-parking"],
  ["apps/member-tracking", "apps/member-tracking"],
  ["apps/todo-board", "apps/todo-board"],
  ["apps/cash-change-planner", "apps/cash-change-planner"],
  ["apps/store-cost-sharing", "apps/store-cost-sharing"],
  ["apps/acceptance-form", "apps/acceptance-form"],
  ["apps/leave-lottery", "apps/leave-lottery"],
  ["apps/work-assignment", "apps/work-assignment"],
  ["apps/office-tracker", "apps/office-tracker"],
  ["apps/course-finder", "apps/course-finder"],
  ["apps/price-difference", "apps/price-difference"],
  ["workers", "workers"],
];

await rm(deployDir, { recursive: true, force: true });
await mkdir(deployDir, { recursive: true });

for (const [source, target] of copyItems) {
  await cp(path.join(root, source), path.join(deployDir, target), {
    recursive: true,
    force: true,
  });
}
