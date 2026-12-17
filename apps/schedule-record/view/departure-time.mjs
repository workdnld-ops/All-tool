export function departureForShift(record) {
  if (record?.type !== "shift" || record.source === "manual") return null;
  const match = /^(\d{1,2}):(\d{2})-(\d{1,2}):(\d{2})$/.exec(record.time || "");
  if (!match) return null;
  const [hour, minute, endHour, endMinute] = match.slice(1).map(Number);
  if (hour > 23 || minute > 59 || endHour > 23 || endMinute > 59) return null;
  const start = hour * 60 + minute - 90;
  const departure = (start + 1440) % 1440;
  const format = value => String(value).padStart(2, "0");
  return {
    time: format(Math.floor(departure / 60)) + ":" + format(departure % 60),
    previousDay: start < 0,
  };
}

const HOLD_MS = 500;
const RELEASE_MS = 500;
const FADE_MS = 300;
const MOVE_LIMIT = 10;

export function bindDepartureHold(calendar, popover) {
  let hold, release, fade, press, shown;
  const cellFrom = target => target?.closest?.("[data-departure]");
  const findCell = target => {
    const cell = cellFrom(target);
    return cell && calendar.contains(cell) ? cell : null;
  };

  function hide() {
    clearTimeout(hold);
    clearTimeout(release);
    clearTimeout(fade);
    press = shown = null;
    popover.hidden = true;
    popover.classList.remove("fading");
  }
  function show(cell) {
    if (!calendar.contains(cell)) return;
    shown = cell;
    popover.querySelector("[data-departure-value]").textContent = cell.dataset.departure;
    popover.querySelector("[data-previous-day]").hidden = cell.dataset.previousDay !== "true";
    popover.classList.remove("fading");
    popover.hidden = false;
    const box = cell.getBoundingClientRect(), panel = popover.getBoundingClientRect();
    const width = document.documentElement.clientWidth, height = window.innerHeight;
    const left = Math.max(8, Math.min(box.left + (box.width - panel.width) / 2, width - panel.width - 8));
    const above = box.top - panel.height - 8;
    const top = above >= 8 ? above : Math.max(8, Math.min(box.bottom + 8, height - panel.height - 8));
    popover.style.left = left + "px";
    popover.style.top = top + "px";
  }
  function finish() {
    clearTimeout(hold);
    press = null;
    if (!shown) return;
    release = setTimeout(() => {
      popover.classList.add("fading");
      fade = setTimeout(hide, FADE_MS);
    }, RELEASE_MS);
  }
  calendar.addEventListener("pointerdown", event => {
    if (!event.isPrimary) { hide(); return; }
    if (event.button !== 0) return;
    const cell = findCell(event.target);
    hide();
    if (!cell) return;
    press = { cell, id: event.pointerId, x: event.clientX, y: event.clientY };
    hold = setTimeout(() => {
      if (press?.cell === cell) show(cell);
    }, HOLD_MS);
  });
  window.addEventListener("pointermove", event => {
    if (press?.id !== event.pointerId) return;
    if (Math.hypot(event.clientX - press.x, event.clientY - press.y) > MOVE_LIMIT) hide();
  }, { passive: true });
  window.addEventListener("pointerup", event => {
    if (press?.id === event.pointerId) finish();
  }, { passive: true });
  window.addEventListener("pointercancel", event => {
    if (press?.id === event.pointerId) hide();
  });
  calendar.addEventListener("contextmenu", event => {
    if (findCell(event.target)) event.preventDefault();
  });
  calendar.addEventListener("keydown", event => {
    const cell = findCell(event.target);
    if (!cell || !["Enter", " "].includes(event.key)) return;
    event.preventDefault();
    if (event.repeat) return;
    hide();
    press = { cell, key: event.key };
    show(cell);
  });
  window.addEventListener("keyup", event => {
    if (press?.key === event.key) finish();
  });
  calendar.addEventListener("click", event => {
    const cell = findCell(event.target);
    if (!cell || event.detail !== 0 || press || shown) return;
    show(cell);
    finish();
  });
  calendar.addEventListener("focusout", event => {
    if (press?.key && event.target === press.cell) hide();
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape") hide();
  });
  document.addEventListener("pointerdown", event => {
    if (!calendar.contains(event.target)) hide();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) hide();
  });
  window.addEventListener("blur", hide);
  window.addEventListener("scroll", hide, { passive: true, capture: true });
  window.addEventListener("resize", hide);
  return { hide };
}
