export const FIXED_COLUMNS = Object.freeze({title:'處理事項',assignee:'負責人',status:'是否完成',notes:'備註'});
export const sharedEditableColumn = id => id==='status'||id==='notes';
export const ROW_LIMIT = 500;
export const COLUMN_LIMIT = 20;
export const PASTE_LIMIT = 60000;
export const MIN_COLUMN_WIDTH = 96;
export const MAX_COLUMN_WIDTH = 640;
const defaultWidths={title:236,assignee:144,status:120,notes:236};
export const columnWidth = column => column.width ?? defaultWidths[column.id] ?? 160;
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

const taipeiDate=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit'});
export const officeDayKey = (now=new Date()) => taipeiDate.format(now);
const deadlineNames=['截止日期','截止日','到期日期','到期日','期限'];
export function deadlineColumnId(columns){
  for(const name of deadlineNames){
    const column=columns.find(col=>col.name.normalize('NFKC').trim()===name);
    if(column)return column.id;
  }
  return null;
}
export function pastOfficeDeadline(row,deadlineId,today=officeDayKey()){
  const raw=deadlineId&&row.values[deadlineId];
  if(typeof raw!=='string')return false;
  const text=raw.normalize('NFKC').trim();
  const numeric=text.match(/^(\d{4})([-/])(\d{1,2})\2(\d{1,2})$/);
  const written=text.match(/^(\d{4})年(\d{1,2})月(\d{1,2})日$/);
  const parts=numeric?[numeric[1],numeric[3],numeric[4]]:written?.slice(1);
  if(!parts)return false;
  const date=parts.map(part=>part.padStart(2,'0')).join('-');
  const parsed=new Date(date+'T00:00:00Z');
  return Number.isFinite(parsed.getTime())&&parsed.toISOString().slice(0,10)===date&&date<today;
}

export const columnSignature = columns => JSON.stringify(columns.map(({id,name})=>[id,name]));
export const studentColumnId = columns => columns.find(column=>column.name.normalize('NFKC')==='學生名稱')?.id;
export const rowLabel = (row,columns) => row.values.title || row.values[studentColumnId(columns)] || '未命名事項';
const hasItem = (values,student) => Boolean(values.title||(student&&values[student]));
const itemRequired = student => student?'處理事項或學生名稱至少填一欄':'處理事項不能空白';

export function moveRowOrder(ids,id,target) {
  const from=ids.indexOf(id), to=ids.indexOf(target);
  if(from<0||to<0||from===to)return ids;
  const order=[...ids];
  order.splice(from,1);order.splice(to,0,id);
  return order;
}

function readMarkdownRows(input) {
  const lines=input.split('\n').map((text,index)=>({text:text.trim(),line:index+1})).filter(({text})=>text);
  if(!lines[0]?.text.includes('|') || !lines[1]?.text.includes('|'))return null;
  const cells=text=>text.replace(/^\||(?<!\\)\|$/g,'').split(/(?<!\\)\|/).map(cell=>cell.replace(/\\\|/g,'|').trim());
  const head=cells(lines[0].text), divider=cells(lines[1].text);
  if(head.length<2||divider.length!==head.length||!divider.every(cell=>/^:?-{3,}:?$/.test(cell)))return null;
  return [lines[0],...lines.slice(2)].map(({text,line})=>({cells:cells(text),line}));
}

function readExcelRows(source) {
  if (typeof source!=='string' || source.length>PASTE_LIMIT) throw new Error('貼上內容過長，請分批貼上');
  const input=source.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n');
  const markdown=readMarkdownRows(input);
  if(markdown)return markdown;
  const rows=[];
  let row=[],value='',quoted=false,closed=false;
  function field(){row.push(value);value='';closed=false;}
  for(let i=0;i<input.length;i++){
    const c=input[i];
    if(quoted){
      if(c==='"'&&input[i+1]==='"'){value+='"';i++;}
      else if(c==='"'){quoted=false;closed=true;}
      else value+=c;
    }else if(c==='\t')field();
    else if(c==='\n'){field();rows.push(row);row=[];}
    else if(closed){if(c!==' ')throw new Error('儲存格引號格式不正確');}
    else if(c==='"'&&!value)quoted=true;
    else value+=c;
  }
  if(quoted)throw new Error('貼上內容有未結束的儲存格引號');
  field();rows.push(row);
  return rows.map((cells,index)=>({cells,line:index+1})).filter(({cells})=>cells.some(cell=>cell.trim()));
}

const normalizedText=value=>value.normalize('NFKC').trim().toLocaleLowerCase('zh-TW');
const normalizedName=value=>normalizedText(value).replace(/[\u2010-\u2015\u2212]/g,'-').replace(/\s*-\s*/g,'-').replace(/\s+/g,' ');
const shortName=value=>value.replaceAll('-','');
const staffAliases=new Map([['baishu','百數'],['baishu wu','百數'],['kang','阿康'],['cl kang','阿康'],['xiaoq','小q']]);

function matchAssignee(value,roster) {
  const key=normalizedName(value);
  if(key==='未分配')return '';
  let matches=roster.filter(person=>normalizedName(person.name)===key);
  if(!matches.length){
    const byId=roster.find(person=>person.id===value);
    if(byId)return byId.id;
    const first=shortName(key.split(' ')[0]);
    const alias=staffAliases.get(key)??staffAliases.get(key.split(' ')[0]);
    matches=roster.filter(person=>{
      const candidate=normalizedName(person.name);
      return candidate===alias || (key==='cl kang'&&candidate==='kang') ||
        (/^[a-z]{3,}$/.test(first) && shortName(candidate)===first);
    });
  }
  if(matches.length>1)throw new Error('負責人「'+value+'」有多個符合人選，請改用名單上的完整名稱');
  if(!matches.length)throw new Error('找不到負責人「'+value+'」');
  return matches[0].id;
}

export function previewExcelPaste(source,columns,roster) {
  const worksheet=readExcelRows(source);
  if(!worksheet.length)throw new Error('請先貼上 Excel 資料');
  const names=new Map(columns.map(col=>[col.name.normalize('NFKC'),col.id]));
  const student=studentColumnId(columns);
  const header=worksheet[0].cells.map(cell=>cell.normalize('NFKC').trim());
  while(header.at(-1)==='')header.pop();
  const studentHeader=!header.includes(FIXED_COLUMNS.title)&&header.includes('學生名稱');
  if(studentHeader&&!student)names.set('學生名稱','title');
  const hasHeader=header.includes(FIXED_COLUMNS.title)||studentHeader;
  if(!hasHeader&&header.length>1&&header.every(name=>names.has(name)))throw new Error('Excel 欄名需要包含「處理事項」或「學生名稱」');
  let mapping;
  if(hasHeader){
    mapping=header.map(name=>{
      if(!names.has(name))throw new Error('找不到欄名「'+name+'」');
      return names.get(name);
    });
    if(new Set(mapping).size!==mapping.length)throw new Error('Excel 欄名不可重複');
    worksheet.shift();
  }else if(worksheet.every(({cells})=>cells.slice(1).every(cell=>!cell.trim()))){
    mapping=['title'];
  }else mapping=columns.map(col=>col.id);
  if(!worksheet.length)throw new Error('只貼上了欄名，沒有事項');
  if(worksheet.length>ROW_LIMIT)throw new Error('貼上筆數超過上限');
  const rows=worksheet.map(({cells,line})=>{
    try {
      if(cells.slice(mapping.length).some(cell=>cell.trim()))throw new Error('資料欄數超過目前表格');
      const values=Object.fromEntries(mapping.map((id,index)=>[id,text(cells[index]??'',id==='title'?180:1500)]));
      if(!hasItem(values,student))throw new Error(itemRequired(student));
      if(values.assignee)values.assignee=matchAssignee(values.assignee,roster);
      const status=normalizedText(values.status??'');
      if(['已完成','完成','是','done','true','1','✓','✅'].includes(status))values.status='done';
      else if(['待處理','未完成','否','pending','false','0',''].includes(status))values.status='pending';
      else throw new Error('無法辨識完成狀態「'+values.status+'」');
      return values;
    } catch(error){throw new Error('第 '+line+' 列：'+error.message);}
  });
  return {rows,mapping,labels:hasHeader?header:mapping.map(id=>columns.find(col=>col.id===id).name)};
}

export function changeBoard(board,command,{roster=[],newId}={}) {
  if (!command || typeof command.type!=='string') throw new Error('無效操作');
  const next=structuredClone(board);
  const row=next.rows.find(item=>item.id===command.row);
  const column=next.columns.find(item=>item.id===command.column);
  const student=studentColumnId(next.columns);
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
  } else if (command.type==='paste-rows') {
    if (command.expected!==columnSignature(next.columns)) throw new BoardConflict('欄位已變更，請關閉後重新貼上');
    if (!Array.isArray(command.rows) || !command.rows.length || command.rows.length+next.rows.length>ROW_LIMIT) throw new Error('新增筆數超過上限或沒有資料');
    const ids=new Set(next.columns.map(item=>item.id));
    const inserted=command.rows.map((item,index)=>{
      if (!item || typeof item!=='object' || Array.isArray(item) || Object.keys(item).some(id=>!ids.has(id))) throw new Error('貼上欄位格式不正確');
      const values=Object.fromEntries(Object.entries(item).map(([id,value])=>[id,text(value,id==='title'?180:1500)]));
      if (!hasItem(values,student)) throw new Error(itemRequired(student));
      if (!['pending','done'].includes(values.status)) throw new Error('完成狀態不正確');
      const person=values.assignee ? roster.find(item=>item.id===values.assignee) : null;
      if (values.assignee && !person) throw new Error('負責人已不在名單，請重新貼上');
      return {id:newId+'-'+index,values,assigneeName:person?.name||''};
    });
    next.rows.unshift(...inserted);
  } else if (command.type==='delete-row' || command.type==='delete-rows') {
    const ids=command.type==='delete-row'?[command.row]:command.rows;
    if (!Array.isArray(ids)||!ids.length||new Set(ids).size!==ids.length) throw new Error('請選擇要刪除的列');
    const existing=new Set(next.rows.map(item=>item.id));
    if (ids.some(id=>!existing.has(id))) throw new BoardConflict('有選取的列已被刪除，請重新選擇');
    const removed=new Set(ids);
    next.rows=next.rows.filter(item=>!removed.has(item.id));
  } else if (command.type==='cell') {
    if (!row || !column) throw new BoardConflict('此事項或欄位已刪除');
    const previous=cellValue(row,column.id);
    const value=text(command.value,column.id==='title'?180:1500);
    if (previous!==command.expected && previous!==value) throw new BoardConflict('此欄已被其他同仁修改，請確認後再編輯');
    if ((column.id==='title'||column.id===student)&&!hasItem({...row.values,[column.id]:value},student)) throw new Error(itemRequired(student));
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
  } else if (command.type==='resize-column') {
    if (!column) throw new BoardConflict('此欄位已刪除');
    const width=command.width;
    if (!Number.isInteger(width)||width<MIN_COLUMN_WIDTH||width>MAX_COLUMN_WIDTH) throw new Error('欄位寬度超出範圍');
    if (columnWidth(column)!==command.expected&&columnWidth(column)!==width) throw new BoardConflict('欄寬已被修改，請重新調整');
    column.width=width;
  } else if (command.type==='rename-column') {
    if (!column) throw new BoardConflict('此欄位已刪除');
    if (Object.hasOwn(FIXED_COLUMNS,column.id)) throw new Error('固定欄位只能調整順序');
    if (column.name!==command.expected) throw new BoardConflict('欄位名稱已被修改，請重新開啟設定');
    column.name=namedColumn();
  } else if (command.type==='delete-column') {
    if (!column) throw new BoardConflict('此欄位已刪除');
    if (Object.hasOwn(FIXED_COLUMNS,column.id)) throw new Error('固定欄位只能調整順序或寬度');
    next.columns=next.columns.filter(item=>item.id!==column.id);
    for (const item of next.rows) delete item.values[column.id];
  } else if (command.type==='order-columns'||command.type==='order-rows') {
    const group=command.type==='order-columns'?'columns':'rows', items=next[group];
    const label=group==='columns'?'欄位':'事項列', byId=new Map(items.map(item=>[item.id,item]));
    if (!Array.isArray(command.expected)||command.expected.length!==items.length||!items.every((item,index)=>item.id===command.expected[index])) throw new BoardConflict(label+'已更新，請重新排序');
    if (!Array.isArray(command.order)||command.order.length!==items.length||new Set(command.order).size!==items.length||!command.order.every(id=>byId.has(id))) throw new Error(label+'順序格式不正確');
    next[group]=command.order.map(id=>byId.get(id));
  } else throw new Error('無效操作');
  return next;
}
