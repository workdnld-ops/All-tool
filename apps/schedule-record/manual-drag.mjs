export function bindManualDrag(button, calendar, onPlace) {
  let pointer, target, ghost, frame, x, y, startX, startY, suppressClick = false;

  function updateTarget() {
    const cell = document.elementFromPoint(x, y)?.closest("[data-manual-date]");
    const next = cell && calendar.contains(cell) ? cell : null;
    if (target === next) return;
    target?.classList.remove("manual-drop-target");
    target = next;
    target?.classList.add("manual-drop-target");
  }

  function trackDrag() {
    if (!ghost) return;
    const edge = 60;
    const scroll = y < edge ? -10 : y > innerHeight - edge ? 10 : 0;
    if (scroll) window.scrollBy(0, scroll);
    updateTarget();
    frame = requestAnimationFrame(trackDrag);
  }

  button.addEventListener("pointerdown", (event) => {
    if (button.disabled || !event.isPrimary || event.button !== 0) return;
    pointer = event.pointerId;
    x = startX = event.clientX;
    y = startY = event.clientY;
    suppressClick = false;
    button.setPointerCapture(pointer);
  });

  button.addEventListener("pointermove", (event) => {
    if (event.pointerId !== pointer) return;
    x = event.clientX;
    y = event.clientY;
    if (!ghost && Math.hypot(x - startX, y - startY) >= 8) {
      ghost = document.createElement("div");
      ghost.className = "manual-drag-ghost";
      ghost.textContent = button.textContent.trim();
      ghost.setAttribute("aria-hidden", "true");
      document.body.append(ghost);
      suppressClick = true;
      trackDrag();
    }
    if (ghost) {
      ghost.style.transform = "translate(" + (x + 9) + "px," + (y - 30) + "px)";
      updateTarget();
    }
  });

  function endDrag(event) {
    if (event.pointerId !== pointer) return;
    if (event.type === "pointerup" && ghost) {
      x = event.clientX;
      y = event.clientY;
      updateTarget();
    }
    const key = event.type === "pointerup" && ghost ? target?.dataset.manualDate : null;
    pointer = undefined;
    target?.classList.remove("manual-drop-target");
    target = null;
    ghost?.remove();
    ghost = null;
    cancelAnimationFrame(frame);
    if (key) onPlace(key);
  }
  for (const event of ["pointerup", "pointercancel", "lostpointercapture"]) button.addEventListener(event, endDrag);
  button.addEventListener("click", (event) => {
    if (!suppressClick || event.detail === 0) return;
    suppressClick = false;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
}
