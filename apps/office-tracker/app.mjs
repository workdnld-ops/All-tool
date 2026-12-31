import { FIXED_COLUMNS, ROW_LIMIT, MIN_COLUMN_WIDTH, MAX_COLUMN_WIDTH, cellValue, columnSignature, columnWidth, deadlineColumnId, emptyBoard, moveRowOrder, officeDayKey, pastOfficeDeadline, previewExcelPaste, rowLabel, sharedEditableColumn, studentColumnId } from './model.mjs?v=7';

const $=id=>document.getElementById(id);
const dialog=$('dialog'), form=$('form'), grid=$('rows'), table=$('tracker-table'), sheet=$('sheet');
const paths={
  undo:'<path d="M3 7v6h6m-6 0 5-5a7 7 0 1 1 10 10"/>',
  refresh:'<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 7 3l2 2M21 3v5h-5m5 4a9 9 0 0 1-9 9 9.75 9.75 0 0 1-7-3l-2-2m0 5v-5h5"/>',
  columns:'<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M12 3v18"/>',
  clipboard:'<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2m0 7h8m-8 5h5"/>',
  plus:'<path d="M12 5v14M5 12h14"/>', close:'<path d="m18 6-12 12M6 6l12 12"/>',
  grip:'<circle cx="9" cy="6" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="9" cy="18" r="1"/><circle cx="15" cy="6" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="15" cy="18" r="1"/>',
  up:'<path d="m18 15-6-6-6 6"/>',down:'<path d="m6 9 6 6 6-6"/>',
  trash:'<path d="M3 6h18m-2 0-1 14H6L5 6m4 0V3h6v3m-5 4v6m4-6v6"/>',
};
const icon=name=>'<svg viewBox="0 0 24 24" class="icon" aria-hidden="true">'+paths[name]+'</svg>';
document.querySelectorAll('[data-icon]').forEach(element=>{element.innerHTML=icon(element.dataset.icon);});
const element=(tag,content='')=>Object.assign(document.createElement(tag),{textContent:content});
function button(text,action,symbol=''){
  const control=element('button',symbol?'':text);
  control.type='button'; control.onclick=action;
  if(symbol){control.className='icon-button muted-button';control.title=text;control.setAttribute('aria-label',text);control.innerHTML=icon(symbol);}
  return control;
}

let board=emptyBoard(), version=-1, role='', sharing=false, people=[], rosterError=false;
let loadTask=null, rosterTask=null, lastRoster=0, work=Promise.resolve(), queued=0, needsRender=false;
let dialogAction=null, dialogBusy=false, shareUrl='';
let sharedView=new URLSearchParams(location.search).get('share')==='1', resizing=false;
let editingHeader='', selectingRows=false, deletingRows=false;
let orderingRows=false, rowDrag=null, undoHistory={count:0,latest:null};
let renderedDay='';
const selectedRows=new Set();
const setStatus=(message,error=false)=>{$('sync').textContent=message;$('sync').classList.toggle('error',error);};
async function api(query='',body){
  const params=new URLSearchParams(query);
  if(sharedView)params.set('share','1');
  const response=await fetch('./api'+(params.size?'?'+params:''),{cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(12000),...(body?{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),
  }:{})});
  const value=await response.json();
  if(!response.ok) throw Object.assign(new Error(value.error==='invite'?'請使用有效的庶務追蹤邀請連結。':value.error||'同步失敗'),{status:response.status});
  return value;
}
function setAccessError(message){
  role='';
  editingHeader='';selectingRows=false;orderingRows=false;selectedRows.clear();
  clearRowDrag();
  $('board').hidden=true;$('access').hidden=false;$('access').textContent=message;
  $('share').hidden=$('toolbox').hidden=true;
}
function apply(data){
  if(data.version<version)return;
  const changed=data.version!==version || Boolean(data.role&&role!==data.role);
  version=data.version;board=data.board;
  if(data.role)role=data.role;
  undoHistory=data.history??{count:0,latest:null};
  if(typeof data.sharing==='boolean')sharing=data.sharing;
  $('toolbox').hidden=$('share').hidden=role!=='owner';
  document.querySelectorAll('[data-owner]').forEach(control=>{control.hidden=role!=='owner';});
  $('board').hidden=false;$('access').hidden=true;
  updateHistory();
  if(changed||officeDayKey()!==renderedDay)draw();
}
async function refresh(keepStatus=false){
  if(loadTask || document.hidden || queued)return loadTask;
  const mode=sharedView;
  loadTask=api().then(data=>{
    if(mode!==sharedView)return;
    apply(data);
    if(!queued&&!keepStatus)setStatus(rosterError?'上次名單讀取失敗':'已同步');
  }).catch(error=>{
    if(mode!==sharedView)return;
    if(error.status===401 || version<0)setAccessError(error.message);
    else if(!queued)setStatus('無法更新，保留上次讀取的資料。',true);
  }).finally(()=>{loadTask=null;});
  return loadTask;
}
async function refreshRoster(force=false){
  if(!role || document.hidden || rosterTask || (!force&&Date.now()-lastRoster<60000))return rosterTask;
  rosterTask=api('?view=roster').then(data=>{
    const changed=JSON.stringify(people)!==JSON.stringify(data.people);
    people=data.people;lastRoster=Date.now();rosterError=false;
    if(changed)draw();
  }).catch(()=>{rosterError=true;setStatus('無法讀取打掃安排的同仁名單。',true);}).finally(()=>{rosterTask=null;});
  return rosterTask;
}
function write(body,success){
  queued++;
  updateHistory();
  setStatus('儲存中…');
  const request=work.then(()=>api('',body)).then(data=>{
    apply(data);setStatus(success);
  }).catch(error=>{
    if(error.status===401)setAccessError(error.message);
    else setStatus(error.message,true);
    throw error;
  }).finally(()=>{queued--;updateHistory();});
  work=request.catch(error=>{if(error.status===403||error.status===409)void refresh(true);});
  return request;
}
function save(command){
  if(role!=='owner'&&(command.type!=='cell'||!sharedEditableColumn(command.column)))return Promise.reject(new Error('分享頁只能編輯「是否完成」與「備註」'));
  return write({action:'change',command},'已儲存');
}
function updateHistory(){
  $('undo-label').textContent=undoHistory.count?'復原 '+undoHistory.count:'復原';
  $('undo').disabled=role!=='owner'||!undoHistory.count||queued>0||!!rowDrag;
  $('undo').title=undoHistory.count?'復原上一筆修改':'沒有可復原的修改';
}
$('undo').onclick=()=>{
  if(role!=='owner'||!undoHistory.latest||queued||rowDrag)return;
  void write({action:'undo',expected:undoHistory.latest},'已復原一筆修改').catch(()=>{});
};
function makeCell(row,col,pastDeadline){
  const td=element('td');td.dataset.column=col.id;
  const previous=cellValue(row,col.id);
  const status=col.id==='status', overdue=status&&pastDeadline&&previous!=='done';
  if(role!=='owner'&&(!sharedEditableColumn(col.id)||overdue)){
    const value=col.id==='assignee'
      ? previous?(people.find(person=>person.id===previous)?.name||row.assigneeName||'原負責人'):'未分配'
      : overdue?'未完成':previous;
    const display=element('div',value);display.className='cell-readonly';
    if(overdue){
      display.dataset.status='incomplete';display.title='已超過截止日期，只有管理者可以修改';
    }
    td.append(display);
    return td;
  }
  let field;
  if(col.id==='status'||col.id==='assignee'){
    field=element('select');
    if(status){
      field.append(new Option(pastDeadline?'未完成':'待處理','pending'),new Option('已完成','done'));
      field.dataset.status=overdue?'incomplete':previous;
    }else{
      field.append(new Option('未分配',''),...people.map(person=>new Option(person.name,person.id)));
      if(previous&&!people.some(person=>person.id===previous))field.add(new Option(row.assigneeName||'原負責人',previous));
    }
  }else if(col.id==='title'){
    field=element('input');field.maxLength=180;
  }else{
    field=element('textarea');field.rows=1;field.maxLength=1500;
    if(previous.includes('\n'))field.rows=Math.min(3,previous.split('\n').length);
  }
  field.className='cell';field.value=previous;
  field.setAttribute('aria-label',col.id==='title'?col.name:col.name+'：'+rowLabel(row,board.columns));
  let expected=previous;
  field.addEventListener('change',()=>{
    const value=field.value.trim(), original=expected;
    if(value===original)return;
    expected=value;
    if(status)field.dataset.status=value==='pending'&&pastDeadline?'incomplete':value;
    void save({type:'cell',row:row.id,column:col.id,expected:original,value}).catch(()=>{
      if(expected!==value)return;
      expected=original;
      if(field.value.trim()===value)field.value=original;
      if(status)field.dataset.status=original==='pending'&&pastDeadline?'incomplete':original;
    });
  });
  if(field.tagName==='INPUT')field.addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.isComposing)field.blur();});
  td.append(field);return td;
}
function fitTable(){
  table.style.width=[...$('colgroup').children].reduce((sum,col)=>sum+parseInt(col.style.width,10),0)+'px';
}
function resizeHandle(column,col){
  const handle=element('span');handle.className='column-resize';handle.dataset.resize=column.id;
  handle.tabIndex=0;handle.title='調整欄寬：'+column.name;
  handle.setAttribute('role','separator');handle.setAttribute('aria-orientation','vertical');handle.setAttribute('aria-label',handle.title);
  handle.setAttribute('aria-valuemin',MIN_COLUMN_WIDTH);handle.setAttribute('aria-valuemax',MAX_COLUMN_WIDTH);
  const previous=columnWidth(column);
  let width=previous, drag=null;
  function showWidth(value){
    width=Math.min(MAX_COLUMN_WIDTH,Math.max(MIN_COLUMN_WIDTH,Math.round(value)));
    col.style.width=width+'px';fitTable();handle.setAttribute('aria-valuenow',width);
  }
  function persist(){
    if(width===previous){if(needsRender)draw();return;}
    void save({type:'resize-column',column:column.id,expected:previous,width}).catch(()=>draw());
  }
  handle.setAttribute('aria-valuenow',width);
  handle.onpointerdown=event=>{
    if(event.button!==0||resizing||queued||role!=='owner')return;
    event.preventDefault();drag={pointer:event.pointerId,x:event.clientX};resizing=true;
    handle.setPointerCapture(event.pointerId);
    table.classList.add('resizing');
  };
  handle.onpointermove=event=>{if(drag?.pointer===event.pointerId)showWidth(previous+event.clientX-drag.x);};
  function finish(event,commit){
    if(drag?.pointer!==event.pointerId)return;
    drag=null;resizing=false;table.classList.remove('resizing');
    if(commit)persist();else draw();
  }
  handle.onpointerup=event=>finish(event,true);
  handle.onpointercancel=event=>finish(event,false);
  handle.onlostpointercapture=event=>finish(event,false);
  handle.onkeydown=event=>{
    if(!['ArrowLeft','ArrowRight'].includes(event.key))return;
    event.preventDefault();
    if(queued||resizing||role!=='owner')return;
    showWidth(previous+(event.key==='ArrowRight'?16:-16));persist();
  };
  return handle;
}
function renameHeader(column){
  const name=button(column.name,()=>{
    if(role!=='owner'||editingHeader||queued)return;
    editingHeader=column.id;
    const field=element('input');field.className='header-input';field.type='text';field.autocomplete='off';
    field.maxLength=40;field.value=column.name;field.setAttribute('aria-label','欄位名稱');
    function finish(commit,focus){
      if(editingHeader!==column.id)return;
      editingHeader='';
      const value=field.value.trim(),changed=commit&&value!==column.name;
      field.replaceWith(name);
      if(focus)name.focus({preventScroll:true});
      if(changed&&value){
        name.textContent=value;
        void save({type:'rename-column',column:column.id,expected:column.name,name:value}).catch(()=>draw());
      }else{
        if(changed)setStatus('欄位名稱不能空白',true);
        if(needsRender)draw();
      }
    }
    field.onblur=()=>finish(true,false);
    field.onkeydown=event=>{
      if(event.isComposing||!['Enter','Escape'].includes(event.key))return;
      event.preventDefault();finish(event.key==='Enter',true);
    };
    name.replaceWith(field);field.focus();field.select();
  });
  name.className='header-name';name.dataset.rename=column.id;
  name.title='重新命名：'+column.name;name.setAttribute('aria-label',name.title);
  return name;
}
function rowCheck(label){
  const target=element('label'), check=element('input');
  target.className='row-select';check.type='checkbox';check.setAttribute('aria-label',label);target.append(check);
  return {target,check};
}
function updateSelection(){
  const available=new Set(board.rows.map(row=>row.id));
  for(const id of selectedRows)if(!available.has(id))selectedRows.delete(id);
  const active=role==='owner'&&selectingRows;
  const toggle=$('select-rows'), remove=$('delete-rows');
  toggle.textContent=active?'取消選取':'選取列';toggle.setAttribute('aria-pressed',String(active));
  toggle.disabled=deletingRows||!!rowDrag||(!active&&!available.size);
  $('order-rows').setAttribute('aria-pressed',String(orderingRows));
  $('order-rows-label').textContent=orderingRows?'完成排序':'排序列';
  $('order-rows').disabled=deletingRows||!!rowDrag||(!orderingRows&&board.rows.length<2);
  remove.hidden=!active;remove.disabled=deletingRows||!selectedRows.size;
  remove.textContent=selectedRows.size?'刪除 '+selectedRows.size+' 列':'刪除所選列';
  for(const check of grid.querySelectorAll('[data-select-row]')){
    check.checked=selectedRows.has(check.dataset.selectRow);check.disabled=deletingRows;
  }
  const all=$('select-all-rows');
  if(all){
    all.disabled=deletingRows||!available.size;
    all.checked=available.size>0&&selectedRows.size===available.size;
    all.indeterminate=selectedRows.size>0&&!all.checked;
  }
}
$('select-rows').onclick=()=>{
  if(role!=='owner'||deletingRows||rowDrag)return;
  orderingRows=false;
  selectingRows=!selectingRows;selectedRows.clear();draw();
};
$('order-rows').onclick=()=>{
  if(role!=='owner'||deletingRows||rowDrag)return;
  selectingRows=false;selectedRows.clear();orderingRows=!orderingRows;draw();
};
$('delete-rows').onclick=async()=>{
  if(role!=='owner'||deletingRows||!selectedRows.size)return;
  const ids=[...selectedRows];
  if(!confirm('確定刪除所選 '+ids.length+' 列事項及其內容？'))return;
  deletingRows=true;updateSelection();
  try{await save({type:'delete-rows',rows:ids});selectingRows=false;selectedRows.clear();}
  catch{ /* Keep valid selections available if the write fails. */ }
  finally{deletingRows=false;draw();}
};
function clearRowDrag(){
  if(!rowDrag)return;
  cancelAnimationFrame(rowDrag.frame);
  rowDrag.source.classList.remove('moving-row');
  if(rowDrag.target)delete rowDrag.target.dataset.rowDrop;
  rowDrag=null;
  updateHistory();
}
function rowDragFrame(allowScroll=true){
  const drag=rowDrag;
  if(!drag)return;
  drag.frame=0;
  const bounds=sheet.getBoundingClientRect(), top=Math.max(bounds.top,table.querySelector('th').getBoundingClientRect().bottom,0);
  const viewportBottom=Math.min(bounds.bottom,innerHeight), bottom=Math.min(viewportBottom,grid.getBoundingClientRect().bottom);
  const distance=drag.y<top+25?drag.y-(top+25):drag.y>viewportBottom-25?drag.y-(viewportBottom-25):0;
  const before=sheet.scrollTop;
  if(allowScroll&&distance)sheet.scrollTop+=Math.max(-18,Math.min(18,distance/2));
  const hit=document.elementFromPoint(bounds.left+12,Math.max(top+1,Math.min(bottom-2,drag.y)))?.closest('tr[data-row]');
  if(drag.target)delete drag.target.dataset.rowDrop;
  drag.target=hit&&grid.contains(hit)&&hit!==drag.source?hit:null;
  if(drag.target)drag.target.dataset.rowDrop=drag.ids.indexOf(drag.target.dataset.row)>drag.ids.indexOf(drag.source.dataset.row)?'after':'before';
  if(before!==sheet.scrollTop)drag.frame=requestAnimationFrame(rowDragFrame);
}
function saveRowOrder(ids,id,target){
  const order=moveRowOrder(ids,id,target);
  if(order===ids){if(needsRender)draw();return;}
  void save({type:'order-rows',expected:ids,order}).catch(()=>draw());
}
function rowOrderHandle(row,line,label){
  const handle=button('拖曳排序：'+label,null,'grip');
  handle.classList.add('row-grip');handle.dataset.orderRow=row.id;
  handle.onpointerdown=event=>{
    if(event.button!==0||queued||rowDrag||role!=='owner')return;
    event.preventDefault();handle.setPointerCapture(event.pointerId);
    rowDrag={pointer:event.pointerId,start:event.clientY,y:event.clientY,source:line,target:null,frame:0,ids:board.rows.map(item=>item.id)};
    updateSelection();updateHistory();
  };
  handle.onpointermove=event=>{
    if(rowDrag?.pointer!==event.pointerId)return;
    rowDrag.y=event.clientY;
    if(Math.abs(rowDrag.y-rowDrag.start)<4&&!line.classList.contains('moving-row'))return;
    line.classList.add('moving-row');
    if(!rowDrag.frame)rowDrag.frame=requestAnimationFrame(rowDragFrame);
  };
  function finish(event,commit){
    if(rowDrag?.pointer!==event.pointerId)return;
    if(commit&&line.classList.contains('moving-row')){cancelAnimationFrame(rowDrag.frame);rowDragFrame(false);}
    const {ids,target}=rowDrag;clearRowDrag();updateSelection();
    if(commit&&target)saveRowOrder(ids,row.id,target.dataset.row);
    else if(needsRender)draw();
  }
  handle.onpointerup=event=>finish(event,true);
  handle.onpointercancel=event=>finish(event,false);
  handle.onlostpointercapture=event=>finish(event,false);
  handle.onkeydown=event=>{
    if(!['ArrowUp','ArrowDown','Home','End'].includes(event.key))return;
    event.preventDefault();if(queued||rowDrag)return;
    const ids=board.rows.map(item=>item.id), at=ids.indexOf(row.id);
    const target=event.key==='Home'?0:event.key==='End'?ids.length-1:at+(event.key==='ArrowUp'?-1:1);
    saveRowOrder(ids,row.id,ids[target]);
  };
  return handle;
}
function draw(){
  const day=officeDayKey(), deadline=deadlineColumnId(board.columns);
  const past=new Set(board.rows.filter(row=>pastOfficeDeadline(row,deadline,day)).map(row=>row.id));
  const done=board.rows.filter(row=>cellValue(row,'status')==='done').length;
  const overdue=board.rows.filter(row=>past.has(row.id)&&cellValue(row,'status')!=='done').length;
  $('counts').textContent=`${board.rows.length-done-overdue} 待處理${overdue?` · ${overdue} 未完成`:''} · ${done} 已完成`;
  updateSelection();
  if(rowDrag||resizing||editingHeader||grid.contains(document.activeElement)&&document.activeElement.matches('.cell')){needsRender=true;return;}
  needsRender=false;renderedDay=day;
  const {resize:focusedResize,rename:focusedRename,orderRow:focusedRow}=document.activeElement?.dataset??{};
  const owner=role==='owner';
  const heading=element('tr'), cols=[];
  for(const column of board.columns){
    const custom=owner&&!Object.hasOwn(FIXED_COLUMNS,column.id);
    const cell=element('th',custom?'':column.name), col=element('col');cell.scope='col';col.style.width=columnWidth(column)+'px';
    if(custom)cell.append(renameHeader(column));
    if(owner){cell.className='resizable';cell.append(resizeHandle(column,col));}
    heading.append(cell);cols.push(col);
  }
  if(owner){
    const actions=element('th',''), col=element('col');col.style.width='48px';
    actions.scope='col';actions.className='row-actions';actions.setAttribute('aria-label','操作');
    if(orderingRows){
      actions.classList.add('row-selection');actions.setAttribute('aria-label','列排序');heading.prepend(actions);cols.unshift(col);
    }else if(selectingRows){
      const {target,check}=rowCheck('選取所有列');check.id='select-all-rows';
      check.onchange=()=>{selectedRows.clear();if(check.checked)for(const row of board.rows)selectedRows.add(row.id);updateSelection();};
      actions.classList.add('row-selection');actions.append(target);heading.prepend(actions);cols.unshift(col);
    }else{heading.append(actions);cols.push(col);}
  }
  $('colgroup').replaceChildren(...cols);fitTable();
  $('head').replaceChildren(heading);
  const rows=board.rows.map(row=>{
    const line=element('tr');line.dataset.row=row.id;
    line.append(...board.columns.map(col=>makeCell(row,col,past.has(row.id))));
    if(owner){
      const action=element('td');action.className='row-actions';
      const label=rowLabel(row,board.columns);
      if(orderingRows){
        action.classList.add('row-selection');action.append(rowOrderHandle(row,line,label));line.prepend(action);
      }else if(selectingRows){
        const {target,check}=rowCheck('選取：'+label);check.dataset.selectRow=row.id;
        check.onchange=()=>{if(check.checked)selectedRows.add(row.id);else selectedRows.delete(row.id);updateSelection();};
        action.classList.add('row-selection');action.append(target);line.prepend(action);
      }else{
        action.append(button('刪除：'+label,()=>{
          if(confirm('確定刪除「'+label+'」？'))void save({type:'delete-row',row:row.id}).catch(()=>{});
        },'trash'));
        line.append(action);
      }
    }
    return line;
  });
  if(!rows.length){const row=element('tr'),empty=element('td','目前沒有處理事項');empty.className='empty';empty.colSpan=board.columns.length+Number(owner);row.append(empty);rows.push(row);}
  grid.replaceChildren(...rows);
  updateSelection();
  if(focusedResize&&owner)$('head').querySelector(`[data-resize="${CSS.escape(focusedResize)}"]`)?.focus({preventScroll:true});
  if(focusedRename&&owner)$('head').querySelector(`[data-rename="${CSS.escape(focusedRename)}"]`)?.focus({preventScroll:true});
  if(focusedRow&&owner)grid.querySelector(`[data-order-row="${CSS.escape(focusedRow)}"]`)?.focus();
}
grid.addEventListener('focusout',()=>queueMicrotask(()=>{if(needsRender)draw();}));

function showDialog(title,content,controls,handler){
  $('dialog-title').textContent=title;$('dialog-body').replaceChildren(content);$('dialog-actions').replaceChildren(...controls);
  $('dialog-error').hidden=true;dialogAction=handler;
  if(!dialog.open)dialog.showModal();
}
function submitButton(title){const control=element('button',title);control.type='submit';control.className='primary';return control;}
function fieldLabel(label,input){const wrapper=element('label',label);wrapper.append(input);return wrapper;}
function editText(title,label,value,max,handler){
  const field=element('input');field.name='value';field.value=value;field.maxLength=max;field.required=true;field.autocomplete='off';
  showDialog(title,fieldLabel(label,field),[button('取消',()=>dialog.close()),submitButton('儲存')],async data=>{await handler(data.get('value'));dialog.close();});
  field.focus();
}
async function runDialogAction(action){
  if(dialogBusy)return;
  dialogBusy=true;$('dialog-error').hidden=true;
  const controls=[...form.querySelectorAll('button,input,textarea')].filter(item=>!item.disabled);
  controls.forEach(item=>{item.disabled=true;});
  try{await action();}
  catch(error){$('dialog-error').hidden=false;$('dialog-error').textContent=error.message;}
  finally{dialogBusy=false;controls.forEach(item=>{item.disabled=false;});}
}
form.addEventListener('submit',event=>{
  event.preventDefault();
  if(!dialogAction)return;
  const data=new FormData(form);
  void runDialogAction(()=>dialogAction(data));
});
dialog.addEventListener('cancel',event=>{if(dialogBusy)event.preventDefault();});
$('close').onclick=()=>dialog.close();
$('add-row').onclick=()=>editText('新增事項','處理事項','',180,title=>save({type:'add-row',title}));
$('add-column').onclick=()=>editText('新增欄位','欄位名稱','',40,name=>save({type:'add-column',name}));
$('refresh').onclick=()=>{void refresh();void refreshRoster(true);};

function pasteExcel(){
  if(role!=='owner')return;
  const columns=board.columns, expected=columnSignature(columns);
  const source=element('textarea');source.name='excel';source.rows=5;source.placeholder='在這裡貼上 Excel 資料';
  const content=element('div');content.className='paste-form';
  const note=element('p',studentColumnId(columns)
    ? '「學生名稱」會存到同名欄位。負責人以預覽中的名單名稱為準。'
    : '未新增「學生名稱」欄位時，學生名稱會存到處理事項。負責人以預覽中的名單名稱為準。');note.className='sync';
  const feedback=element('p');feedback.className='paste-feedback';feedback.setAttribute('role','status');
  const preview=element('div');preview.className='paste-preview';preview.hidden=true;
  const submit=submitButton('匯入');submit.disabled=true;
  content.append(fieldLabel('Excel 資料',source),note,feedback,preview);

  function validate(value){
    const draft=previewExcelPaste(value,columns,people);
    if(draft.rows.length+board.rows.length>ROW_LIMIT)throw new Error('超過可新增的筆數，請縮小貼上範圍');
    return draft;
  }
  function drawPreview(){
    preview.replaceChildren();preview.hidden=true;submit.disabled=true;feedback.textContent='';feedback.classList.remove('error');
    if(!source.value.trim())return;
    try{
      const {rows,mapping,labels}=validate(source.value);
      const table=element('table'),head=table.createTHead().insertRow(),body=table.createTBody();
      for(const label of labels){const cell=element('th',label);cell.scope='col';head.append(cell);}
      const visible=rows.slice(0,20);
      for(const values of visible){
        const row=body.insertRow();
        for(const id of mapping){
          const value=id==='status'?(values.status==='done'?'已完成':'待處理')
            :id==='assignee'?(people.find(person=>person.id===values.assignee)?.name??'未分配'):(values[id]??'');
          row.insertCell().textContent=value;
        }
      }
      preview.append(table);preview.hidden=false;
      feedback.textContent=rows.length>visible.length?`共 ${rows.length} 筆，預覽前 ${visible.length} 筆`:`共 ${rows.length} 筆`;
      submit.textContent=`匯入 ${rows.length} 筆`;submit.disabled=false;
    }catch(error){feedback.textContent=error.message;feedback.classList.add('error');}
  }
  showDialog('貼上 Excel',content,[button('取消',()=>dialog.close()),submit],async data=>{
    const {rows}=validate(data.get('excel'));
    await save({type:'paste-rows',expected,rows});
    dialog.close();setStatus(`已匯入 ${rows.length} 筆事項`);
  });
  source.addEventListener('input',drawPreview);
  source.focus();
  void refreshRoster().then(()=>{if(source.isConnected&&dialog.open&&!dialogBusy)drawPreview();});
}
$('paste-excel').onclick=pasteExcel;

function arrangeColumns(draft=[]){
  if(role!=='owner')return;
  const columns=board.columns, initial=columns.map(col=>col.id);
  const order=[...draft.filter(id=>initial.includes(id)),...initial.filter(id=>!draft.includes(id))];
  const list=element('ol');list.className='column-list';
  function move(id,target){
    const start=order.indexOf(id);
    if(start<0||target<0||target>=order.length||start===target)return;
    order.splice(start,1);order.splice(target,0,id);drawOrder();
    list.querySelector(`[data-column="${id}"] .drag`)?.focus();
  }
  function drawOrder(){
    list.replaceChildren(...order.map((id,index)=>{
      const col=columns.find(item=>item.id===id), line=element('li');line.className='column-line';line.dataset.column=id;
      const grip=button('拖曳排序：'+col.name,null,'grip');grip.classList.add('drag');
      let pointer, target;
      const clear=()=>{target?.classList.remove('drop-target');target=null;pointer=null;};
      grip.onpointerdown=event=>{
        if(event.button!==0)return;
        event.preventDefault();pointer=event.pointerId;grip.setPointerCapture(pointer);
      };
      grip.onpointermove=event=>{
        if(event.pointerId!==pointer)return;
        target?.classList.remove('drop-target');
        target=document.elementFromPoint(event.clientX,event.clientY)?.closest('.column-line');
        target?.classList.add('drop-target');
      };
      grip.onpointerup=event=>{if(event.pointerId!==pointer)return;const position=order.indexOf(target?.dataset.column);clear();move(id,position);};
      grip.onpointercancel=clear;
      grip.onkeydown=event=>{if(['ArrowUp','ArrowDown'].includes(event.key)){event.preventDefault();move(id,index+(event.key==='ArrowUp'?-1:1));}};
      const name=element('span',col.name);name.className='column-name';
      const actions=element('span');actions.className='column-actions';
      const up=button('上移：'+col.name,()=>move(id,index-1),'up'), down=button('下移：'+col.name,()=>move(id,index+1),'down');
      up.disabled=index===0;down.disabled=index===order.length-1;actions.append(up,down);
      if(!Object.hasOwn(FIXED_COLUMNS,id)){
        actions.append(button('刪除欄位：'+col.name,()=>{
          if(dialogBusy||!confirm('刪除「'+col.name+'」欄位及其中內容？'))return;
          void runDialogAction(async()=>{await save({type:'delete-column',column:id});arrangeColumns(order);});
        },'trash'));
      }
      line.append(grip,name,actions);return line;
    }));
  }
  drawOrder();
  showDialog('欄位順序',list,[button('取消',()=>dialog.close()),submitButton('儲存順序')],async()=>{
    if(initial.join('|')!==order.join('|'))await save({type:'order-columns',expected:initial,order});
    dialog.close();
  });
}
$('column-order').onclick=()=>arrangeColumns();

function shareDialog(){
  const link=element('input');link.type='url';link.readOnly=true;link.value=shareUrl;
  const content=shareUrl?fieldLabel('同仁專用連結',link):element('p',sharing?'已有可用的分享連結。':'尚未啟用分享。');
  const actions=[];
  if(shareUrl)actions.push(button('複製連結',async()=>{
    try{await navigator.clipboard.writeText(shareUrl);setStatus('已複製分享連結');dialog.close();}
    catch{link.focus();link.select();}
  }));
  if(sharing)actions.push(button('撤銷分享',async()=>{
    if(!confirm('撤銷後，同仁會失去存取權限。'))return;
    try{await api('',{action:'revoke'});sharing=false;shareUrl='';shareDialog();}
    catch(error){$('dialog-error').hidden=false;$('dialog-error').textContent=error.message;}
  }));
  actions.push(submitButton(sharing?'重設連結':'產生連結'));
  showDialog('分享庶務追蹤',content,actions,async()=>{
    if(sharing&&!confirm('重設後，舊連結會失效。'))return;
    const data=await api('',{action:'share'});
    sharing=data.sharing;shareUrl=data.url;shareDialog();
  });
}
$('share').onclick=shareDialog;

let joining=false;
async function enter(){
  if(joining)return;
  const invite=new URLSearchParams(location.hash.slice(1)).get('access');
  if(invite){
    joining=true;
    sharedView=true;
    if(dialog.open)dialog.close();
    setAccessError('連線中…');
    const params=new URLSearchParams(location.search);params.set('share','1');
    history.replaceState(null,'',location.pathname+'?'+params);
    try{await api('',{action:'join',token:invite});}
    catch(error){setAccessError(error.message);return;}
    finally{joining=false;}
    await loadTask;
  }
  await refresh();void refreshRoster();
}
window.addEventListener('hashchange',()=>void enter());
void enter();
function refreshVisible(){if(!document.hidden&&!joining){if(role&&officeDayKey()!==renderedDay)draw();void refresh();void refreshRoster();}}
window.addEventListener('focus',refreshVisible);
document.addEventListener('visibilitychange',refreshVisible);
setInterval(refreshVisible,20000);
