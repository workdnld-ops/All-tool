import { BoardConflict, COLUMN_LIMIT, ROW_LIMIT, studentColumnId } from '../apps/office-tracker/model.mjs';

export const HISTORY_LIMIT=10;
export const emptyHistory={count:0,latest:null};
const ids=items=>items.map(item=>item.id);
const map=items=>new Map(items.map(item=>[item.id,item]));
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const sameRow=(a,b)=>a?.id===b.id&&a.assigneeName===b.assigneeName&&
  Object.keys(a.values).length===Object.keys(b.values).length&&Object.entries(b.values).every(([id,value])=>a.values[id]===value);
const conflict=()=>{throw new BoardConflict('這筆修改與後來的變更衝突，未復原任何資料');};

export function officeUndoRecord(before,after,command) {
  const {type,column:id}=command;
  if(type==='cell'){
    const old=before.rows.find(row=>row.id===command.row), current=after.rows.find(row=>row.id===command.row);
    const entry={type,row:command.row,id,before:old.values[id]??null,after:current.values[id]??null};
    if(id==='assignee'){
      entry.oldName=old.assigneeName;entry.newName=current.assigneeName;
    }
    return entry;
  }
  if(type==='add-row'||type==='paste-rows'){
    const old=map(before.rows);
    return {type:'remove-rows',rows:after.rows.filter(row=>!old.has(row.id))};
  }
  if(type==='delete-row'||type==='delete-rows'){
    const active=map(after.rows);
    return {type:'restore-rows',rows:before.rows.filter(row=>!active.has(row.id)),order:ids(before.rows)};
  }
  if(type==='order-rows'||type==='order-columns'){
    const group=type==='order-rows'?'rows':'columns';
    return {type:'order',group,before:ids(before[group]),after:ids(after[group])};
  }
  const old=before.columns.find(column=>column.id===id), next=after.columns.find(column=>column.id===id);
  if(type==='add-column')return {type:'remove-column',column:after.columns.at(-1)};
  if(type==='delete-column'){
    const values=before.rows.filter(row=>Object.hasOwn(row.values,id)).map(row=>[row.id,row.values[id]]);
    return {type:'restore-column',column:old,order:ids(before.columns),values};
  }
  const key=type==='resize-column'?'width':'name';
  return {type:'column',id,key,before:old[key]??null,after:next[key]??null};
}

function insertAtOldPositions(current,inserted,oldOrder){
  const waiting=map(inserted), result=[...current];
  let nextId=null;
  const present=new Set(ids(result));
  for(const id of [...oldOrder].reverse()){
    if(waiting.has(id)){
      const target=nextId===null?result.length:result.findIndex(item=>item.id===nextId);
      result.splice(target,0,waiting.get(id));present.add(id);
    }
    if(present.has(id))nextId=id;
  }
  return result;
}

export function undoOfficeEdit(board,entry) {
  const next=structuredClone(board), rows=map(next.rows), columns=map(next.columns);
  if(entry.type==='cell'){
    const row=rows.get(entry.row);
    if(!row||!columns.has(entry.id)||(row.values[entry.id]??null)!==entry.after||
      (entry.id==='assignee'&&row.assigneeName!==entry.newName))conflict();
    if(entry.before===null)delete row.values[entry.id];else row.values[entry.id]=entry.before;
    if(entry.id==='assignee')row.assigneeName=entry.oldName;
    const student=studentColumnId(next.columns);
    if((entry.id==='title'||entry.id===student)&&!row.values.title&&!row.values[student])conflict();
  }else if(entry.type==='remove-rows'){
    if(entry.rows.some(row=>!sameRow(rows.get(row.id),row)))conflict();
    const removed=new Set(ids(entry.rows));
    next.rows=next.rows.filter(row=>!removed.has(row.id));
  }else if(entry.type==='restore-rows'){
    if(next.rows.length+entry.rows.length>ROW_LIMIT||entry.rows.some(row=>rows.has(row.id)||Object.keys(row.values).some(id=>!columns.has(id))))conflict();
    next.rows=insertAtOldPositions(next.rows,entry.rows,entry.order);
  }else if(entry.type==='order'){
    const live=map(next[entry.group]), changed=new Set(entry.after);
    if(!equal(ids(next[entry.group]).filter(id=>changed.has(id)),entry.after.filter(id=>live.has(id))))conflict();
    const restore=entry.before.filter(id=>live.has(id));
    let index=0;
    next[entry.group]=next[entry.group].map(item=>changed.has(item.id)?live.get(restore[index++]):item);
  }else if(entry.type==='remove-column'){
    const {id}=entry.column;
    const column=columns.get(id);
    if(!column||column.name!==entry.column.name||column.width!==entry.column.width||next.rows.some(row=>Object.hasOwn(row.values,id)))conflict();
    next.columns=next.columns.filter(col=>col.id!==id);
  }else if(entry.type==='restore-column'){
    const {id,name}=entry.column;
    if(next.columns.length>=COLUMN_LIMIT||columns.has(id)||next.columns.some(column=>column.name===name))conflict();
    next.columns=insertAtOldPositions(next.columns,[entry.column],entry.order);
    for(const [row,value] of entry.values)if(rows.has(row))rows.get(row).values[id]=value;
  }else if(entry.type==='column'){
    const column=columns.get(entry.id);
    if(!column||(column[entry.key]??null)!==entry.after||
      (entry.key==='name'&&next.columns.some(col=>col.id!==entry.id&&col.name===entry.before)))conflict();
    if(entry.before===null)delete column[entry.key];else column[entry.key]=entry.before;
  }else conflict();
  return next;
}
