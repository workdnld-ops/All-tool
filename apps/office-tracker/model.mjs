export const FIXED_COLUMNS = Object.freeze({title:'處理事項',assignee:'負責人',status:'是否完成',notes:'備註'});
export const ROW_LIMIT = 500;
export const COLUMN_LIMIT = 20;
export const emptyBoard = () => ({columns:Object.entries(FIXED_COLUMNS).map(([id,name])=>({id,name})),rows:[]});
const staffIdValid = id => typeof id==='string' && /^[a-z0-9\u4e00-\u9fa5-]{1,180}$/.test(id);
const text = (value,max) => {
  if (typeof value!=='string' || value.length>max || /\u0000/.test(value)) throw new Error('填寫內容格式不正確');
  return value.trim();
};
export class BoardConflict extends Error {}

export function cleaningRoster(raw) {
  if (raw===null) return [];
  if (!raw || typeof raw!=='object') throw new Error('無法讀取同仁名單');
  const result=new Map();
  for (const [key,item] of Object.entries(raw)) {
    if (!item || item.active===false || typeof item.name!=='string') continue;
    const id=item.id||key,name=item.name.trim();
    if (staffIdValid(id) && name && name.length<=120) result.set(id,{id,name,order:Number(item.order)||0});
  }
  return [...result.values()].sort((a,b)=>a.order-b.order||a.name.localeCompare(b.name,'zh-TW')).map(({id,name})=>({id,name}));
}

export function cellValue(row,column) {
  return column==='status' ? (row.values.status || 'pending') : (row.values[column] ?? '');
}

export function changeBoard(board,command,{roster=[],newId}={}) {
  if (!command || typeof command.type!=='string') throw new Error('無效操作');
  const next=structuredClone(board);
  const row=next.rows.find(item=>item.id===command.row);
  const column=next.columns.find(item=>item.id===command.column);
  const namedColumn = () => {
    const name=text(command.name,40);
    if (!name || next.columns.some(item=>item.name===name&&(command.type!=='rename-column'||item.id!==command.column))) throw new Error('欄位名稱不能空白或重複');
    return name;
  };
  if (command.type==='add-row') {
    if (next.rows.length>=ROW_LIMIT) throw new Error('已達事項數量上限');
    const title=text(command.title,180);
    if (!title) throw new Error('請填寫處理事項');
    next.rows.unshift({id:newId,values:{title,status:'pending'},assigneeName:''});
  } else if (command.type==='delete-row') {
    if (!row) throw new BoardConflict('此事項已刪除');
    next.rows=next.rows.filter(item=>item.id!==row.id);
  } else if (command.type==='cell') {
    if (!row || !column) throw new BoardConflict('此事項或欄位已刪除');
    const previous=cellValue(row,column.id);
    const value=text(command.value,column.id==='title'?180:1500);
    if (previous!==command.expected && previous!==value) throw new BoardConflict('此欄已被其他同仁修改，請確認後再編輯');
    if (column.id==='title' && !value) throw new Error('處理事項不能空白');
    if (column.id==='status' && !['pending','done'].includes(value)) throw new Error('完成狀態無效');
    if (column.id==='assignee' && value!==previous) {
      const person=roster.find(item=>item.id===value);
      if (value && !person) throw new Error('這位同仁已不在名單，請重新選擇');
      row.assigneeName=person?.name||'';
    }
    row.values[column.id]=value;
  } else if (command.type==='add-column') {
    if (next.columns.length>=COLUMN_LIMIT) throw new Error('已達欄位數量上限');
    next.columns.push({id:newId,name:namedColumn()});
  } else if (command.type==='rename-column' || command.type==='delete-column') {
    if (!column) throw new BoardConflict('此欄位已刪除');
    if (Object.hasOwn(FIXED_COLUMNS,column.id)) throw new Error('固定欄位只能調整順序');
    if (command.type==='rename-column') {
      if (column.name!==command.expected) throw new BoardConflict('欄位名稱已被修改，請重新開啟設定');
      column.name=namedColumn();
    } else {
      next.columns=next.columns.filter(item=>item.id!==column.id);
      for (const item of next.rows) delete item.values[column.id];
    }
  } else if (command.type==='order-columns') {
    const ids=next.columns.map(item=>item.id);
    if (!Array.isArray(command.expected) || ids.join('|')!==command.expected.join('|')) throw new BoardConflict('欄位已更新，請重新排序');
    if (!Array.isArray(command.order) || command.order.length!==ids.length || new Set(command.order).size!==ids.length || !command.order.every(id=>ids.includes(id))) throw new Error('欄位順序格式不正確');
    next.columns=command.order.map(id=>next.columns.find(item=>item.id===id));
  } else throw new Error('無效操作');
  return next;
}
