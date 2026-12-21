export function protectPageGestures(cancelSwipe) {
  const editable = target => !!target?.closest?.("textarea,input:not([type=radio]):not([type=checkbox]):not([type=button]),[contenteditable=true]");
  const prevent = event => { if (event.cancelable) event.preventDefault(); };
  for (const type of ["gesturestart", "gesturechange", "gestureend"]) {
    document.addEventListener(type, event => {
      cancelSwipe();
      prevent(event);
    }, { passive: false });
  }
  for (const type of ["touchstart", "touchmove"]) {
    document.addEventListener(type, event => {
      if (event.touches.length < 2) return;
      cancelSwipe();
      prevent(event);
    }, { passive: false });
  }
  for (const type of ["dblclick", "contextmenu", "selectstart"]) {
    document.addEventListener(type, event => {
      if (!editable(event.target)) prevent(event);
    }, { passive: false });
  }
  document.addEventListener("wheel", event => {
    if (event.ctrlKey) prevent(event);
  }, { passive: false });
}
