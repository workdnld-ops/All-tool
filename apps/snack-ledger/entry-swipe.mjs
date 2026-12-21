const AXIS_THRESHOLD = 8;
export function swipeAxis(dx,dy){
  if(Math.max(Math.abs(dx),Math.abs(dy))<AXIS_THRESHOLD)return '';
  return Math.abs(dx)>Math.abs(dy)*1.25?'horizontal':'vertical';
}

export function bindEntrySwipe(container){
  let openRow=null, gesture=null, suppressedRow=null, actionTap=null;
  function setOpen(row){
    if(openRow===row)return;
    if(openRow){
      openRow.classList.remove('is-open');
      openRow.querySelector('.entry-delete').disabled=true;
    }
    openRow=row;
    if(row){
      row.classList.add('is-open');
      row.querySelector('.entry-delete').disabled=false;
    }
  }
  function clearDrag(){
    if(gesture){
      gesture.row.classList.remove('is-dragging');
      gesture.row.style.removeProperty('--entry-offset');
      gesture=null;
    }
  }
  document.addEventListener('pointerdown',event=>{
    if(!event.isPrimary||event.button!==0)return;
    suppressedRow=null;
    actionTap=null;
    const row=event.target.closest('.entry-row');
    const entry=event.target.closest('.entry-front');
    if(openRow!==row)setOpen(null);
    const action=event.target.closest('.entry-delete');
    if(row&&row===openRow&&action&&!action.disabled&&event.pointerType==='touch'){
      actionTap={action,pointer:event.pointerId,x:event.clientX,y:event.clientY};
      return;
    }
    if(!entry||event.target.closest('button')?.disabled||!row||!container.contains(row))return;
    gesture={row,pointer:event.pointerId,x:event.clientX,y:event.clientY,axis:'',wasOpen:openRow===row,
      width:row.querySelector('.entry-delete').offsetWidth};
  });
  window.addEventListener('pointermove',event=>{
    if(actionTap?.pointer===event.pointerId&&swipeAxis(event.clientX-actionTap.x,event.clientY-actionTap.y))actionTap=null;
    if(!gesture||gesture.pointer!==event.pointerId)return;
    const {row,width,wasOpen}=gesture;
    const dx=event.clientX-gesture.x, dy=event.clientY-gesture.y;
    gesture.axis ||= swipeAxis(dx,dy);
    if(gesture.axis!=='horizontal')return;
    row.classList.add('is-dragging');
    const offset=Math.max(-width,Math.min(0,(wasOpen?-width:0)+dx));
    row.style.setProperty('--entry-offset',offset+'px');
  });
  function finish(event,cancelled){
    if(actionTap?.pointer===event.pointerId){
      const {action,x,y}=actionTap;
      actionTap=null;
      // A swipe may suppress the next synthesized click on the revealed button.
      if(!cancelled&&!swipeAxis(event.clientX-x,event.clientY-y)&&
        action.contains(document.elementFromPoint(event.clientX,event.clientY)))action.click();
    }
    if(!gesture||gesture.pointer!==event.pointerId)return;
    const {row,x,y,width}=gesture;
    const dx=event.clientX-x, axis=gesture.axis||swipeAxis(dx,event.clientY-y);
    clearDrag();
    if(cancelled)return;
    if(axis)suppressedRow=row;
    if(axis==='horizontal'&&Math.abs(dx)>=width*.4)setOpen(dx<0?row:null);
  }
  window.addEventListener('pointerup',event=>finish(event,false));
  window.addEventListener('pointercancel',event=>finish(event,true));
  container.addEventListener('click',event=>{
    if(event.detail&&suppressedRow?.contains(event.target)){
      suppressedRow=null;
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  },true);
  container.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&openRow){
      const entry=openRow.querySelector('.entry');
      setOpen(null);
      entry.focus();
    }
  });
  return {
    dismiss(row){
      if(row!==openRow)return false;
      setOpen(null);
      return true;
    },
    reset(){
      clearDrag();
      setOpen(null);
      suppressedRow=null;
      actionTap=null;
    },
  };
}
