import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {readFile} from 'node:fs/promises';

const root = new URL('../apps/purchase-accounting/',import.meta.url);
const require = createRequire(new URL('package.json',root));
const {build} = require('esbuild');
const React = require('react');
const {renderToStaticMarkup} = require('react-dom/server');
async function load(path) {
  const result = await build({entryPoints:[fileURLToPath(new URL(path,root))],
    absWorkingDir:fileURLToPath(root),tsconfig:'tsconfig.app.json',
    bundle:true,write:false,platform:'node',format:'cjs',packages:'external',jsx:'automatic',
    alias:{'@':fileURLToPath(new URL('src',root))}});
  const module={exports:{}};
  new Function('require','module','exports',result.outputFiles[0].text)(require,module,module.exports);
  return module.exports;
}
const {calculateSnackBudget,validSnackBudgetRate,DEFAULT_SNACK_BUDGET_PER_PERSON} = await load('src/lib/snack-budget.ts');
const {List} = await load('src/components/List.tsx');

test('monthly snack budget counts unique pasted names and retains the default 1:2 split',()=>{
  const result=calculateSnackBudget(' 百數\tJerry\r\nOscar\nJerry\n\n',DEFAULT_SNACK_BUDGET_PER_PERSON,'2026-11-28');
  assert.deepEqual(result,{employeeCount:3,perPerson:150,total:450,neihu:150,ruiguang:300,updatedAt:'2026-11-28'});
});

test('custom rate and zero budget work, cents reconcile and old month snapshots remain unchanged',()=>{
  const previous=calculateSnackBudget('A\nB',150,'before');
  const snapshot=JSON.stringify(previous);
  const current=calculateSnackBudget('A\nB',200,'after');
  assert.equal(current.total,400);
  assert.equal(current.neihu,133.33);
  assert.equal(current.ruiguang,266.67);
  assert.equal(JSON.stringify(previous),snapshot);
  assert.equal(calculateSnackBudget('A',0).total,0);
  assert.equal(calculateSnackBudget('A',150.25).total,150.25);
  assert.deepEqual(JSON.parse(JSON.stringify(current)),current);
});

test('empty rosters and invalid rates cannot replace monthly budgets',()=>{
  assert.throws(()=>calculateSnackBudget('\n\t ',150));
  for (const value of [-1,NaN,Infinity,'150',null,150.001,1000001]) {
    assert.equal(validSnackBudgetRate(value),false);
    assert.throws(()=>calculateSnackBudget('A',value));
  }
});

test('month header displays saved headcount including legacy months and keeps manual budget controls',()=>{
  const props={list:{id:'test',name:'2026/11月',cards:[],order:0},tags:[],
    snackBudgetPerPerson:200,snackBudgetRateReady:true,onUpdateList:()=>{},onAddCard:()=>{},
    onUpdateCard:()=>{},onDeleteCards:()=>{},onRestoreCard:()=>{},canRestoreCard:false};
  const legacy={employeeCount:21,neihu:1050,ruiguang:2100,total:3150,updatedAt:'old'};
  const html=renderToStaticMarkup(React.createElement(List,{...props,list:{...props.list,snackBudget:legacy}}));
  assert.match(html,/21 人/);
  assert.match(html,/\$1,050/);
  assert.match(html,/點擊編輯內湖當月預算/);
  assert.match(html,/點擊編輯瑞光當月預算/);
  const empty=renderToStaticMarkup(React.createElement(List,props));
  assert.doesNotMatch(empty,/0 人/);
});

test('the snack settings and shortcut move without removing legacy backup or monthly budget support',async()=>{
  const hook=await readFile(new URL('src/hooks/useFirebase.ts',root),'utf8');
  const settings=await readFile(new URL('src/pages/TagSettings.tsx',root),'utf8');
  const index=await readFile(new URL('src/pages/Index.tsx',root),'utf8');
  const header=await readFile(new URL('src/components/Header.tsx',root),'utf8');
  assert.match(hook,/users\/\$\{userId\}\/snackBudgetPerPerson/);
  assert.match(hook,/value \?\? DEFAULT_SNACK_BUDGET_PER_PERSON/);
  assert.doesNotMatch(settings,/snack-budget-rate|snackCopyText/);
  assert.doesNotMatch(header,/onCopySnackText/);
  assert.match(header,/onCopyBusinessNumber/);
  assert.match(index,/await saveSnackCopyText\(importData.snackCopyText\)/);
  assert.match(index,/await savePerPerson\(importData.snackBudgetPerPerson\)/);
  assert.match(index,/snackBudgetRateReady=\{!snackRateLoading && !snackRateError\}/);
  assert.ok(index.indexOf('!validSnackBudgetRate(importData.snackBudgetPerPerson)') < index.indexOf('setLists(importData.lists)'));
});
