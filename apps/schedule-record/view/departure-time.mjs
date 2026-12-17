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

const DISPLAY_MS = 2000;
const FADE_MS = 300;

export function bindDeparturePreview(calendar, popover) {
  let dismiss, fade;
  const cellFrom = target => target?.closest?.("[data-departure]");
  const findCell = target => {
    const cell = cellFrom(target);
    return cell && calendar.contains(cell) ? cell : null;
  };

  function hide() {
    clearTimeout(dismiss);
    clearTimeout(fade);
    popover.hidden = true;
    popover.classList.remove("fading");
  }
  function show(cell) {
    hide();
    if (!calendar.contains(cell)) return;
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
    dismiss = setTimeout(() => {
      popover.classList.add("fading");
      fade = setTimeout(hide, FADE_MS);
    }, DISPLAY_MS);
  }
  calendar.addEventListener("click", event => {
    const cell = findCell(event.target);
    if (cell) show(cell);
    else hide();
  });
  calendar.addEventListener("keydown", event => {
    const cell = findCell(event.target);
    if (!cell || !["Enter", " "].includes(event.key)) return;
    event.preventDefault();
    if (event.repeat) return;
    show(cell);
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
