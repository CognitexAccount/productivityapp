// Aufgaben per Ziehen sortieren – mit Maus und Finger über den Griff (⋮⋮) links an jeder Zeile.
// Tastatur: Griff fokussieren, dann Pfeil hoch/runter.

import { reorderTodos } from "./state.js";
import { ui, rerender } from "./nav.js";

let dragging = false;
export const isDragging = () => dragging;

const rowsOf = (list) => Array.from(list.children).filter((el) => el.classList.contains("todo") && el.dataset.id);

export function makeSortable(list) {
  list.classList.add("sortable");
  list.addEventListener("pointerdown", (e) => {
    const handle = e.target.closest(".drag-handle");
    if (!handle || (e.pointerType === "mouse" && e.button !== 0)) return;
    const row = handle.closest(".todo");
    if (!row || row.parentElement !== list) return;
    e.preventDefault();
    startDrag(list, row, handle, e);
  });
  list.addEventListener("keydown", (e) => {
    const handle = e.target.closest(".drag-handle");
    if (!handle || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
    e.preventDefault();
    const row = handle.closest(".todo");
    const ids = rowsOf(list).map((r) => r.dataset.id);
    const i = ids.indexOf(row.dataset.id), j = i + (e.key === "ArrowUp" ? -1 : 1);
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    ui.focusAfter = "drag-" + row.dataset.id;
    reorderTodos(ids);
  });
  return list;
}

function startDrag(list, row, handle, e) {
  dragging = true;
  const before = rowsOf(list).map((r) => r.dataset.id);
  const rect = row.getBoundingClientRect();
  const offsetY = e.clientY - rect.top;
  let lastY = e.clientY;

  const ph = document.createElement("div");
  ph.className = "todo-placeholder";
  ph.style.height = rect.height + "px";
  row.after(ph);
  Object.assign(row.style, { position: "fixed", left: rect.left + "px", top: rect.top + "px", width: rect.width + "px", zIndex: 400, pointerEvents: "none" });
  row.classList.add("dragging");
  document.body.classList.add("todo-dragging");

  const place = () => {
    row.style.top = lastY - offsetY + "px";
    const others = rowsOf(list).filter((r) => r !== row);
    const target = others.find((r) => { const b = r.getBoundingClientRect(); return lastY < b.top + b.height / 2; });
    if (target) { if (ph.nextElementSibling !== target) target.before(ph); }
    else if (others.length) { const last = others[others.length - 1]; if (last.nextElementSibling !== ph) last.after(ph); }
  };
  // Am Rand automatisch scrollen
  let raf = 0;
  const tick = () => {
    const edge = 70, H = window.innerHeight;
    const dy = lastY < edge ? -Math.ceil((edge - lastY) / 5) : lastY > H - edge ? Math.ceil((lastY - (H - edge)) / 5) : 0;
    if (dy) { window.scrollBy(0, dy); place(); }
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);

  const block = (ev) => ev.preventDefault();
  const move = (ev) => { if (ev.pointerId !== e.pointerId) return; lastY = ev.clientY; place(); };
  const end = (ev) => {
    if (ev.pointerId !== e.pointerId) return;
    cancelAnimationFrame(raf);
    window.removeEventListener("pointermove", move, true);
    window.removeEventListener("pointerup", end, true);
    window.removeEventListener("pointercancel", end, true);
    window.removeEventListener("touchmove", block, { passive: false, capture: true });
    ph.replaceWith(row);
    row.removeAttribute("style");
    row.classList.remove("dragging");
    document.body.classList.remove("todo-dragging");
    dragging = false;
    const after = rowsOf(list).map((r) => r.dataset.id);
    if (after.join() !== before.join()) reorderTodos(after);
    else rerender(); // zwischendurch zurückgehaltene Aktualisierungen nachholen
  };
  // Am Fenster lauschen (die gezogene Zeile selbst ist währenddessen „durchklickbar“)
  window.addEventListener("pointermove", move, true);
  window.addEventListener("pointerup", end, true);
  window.addEventListener("pointercancel", end, true);
  // Seite darf beim Ziehen mit dem Finger nicht mitscrollen
  window.addEventListener("touchmove", block, { passive: false, capture: true });
}
