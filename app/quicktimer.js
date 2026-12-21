// Freier Timer: Countdown starten, ohne vorher eine Aufgabe zu wählen. Erst wenn die
// Zeit um ist (oder gestoppt wird), trägt man ein, woran man gearbeitet hat – und
// bucht die Zeit, hakt ab oder verlängert um 30 Minuten.

import { h, icon, modal, toast } from "./ui.js";
import { fmtHM, EST_OPTIONS } from "./model.js";
import {
  store, byId, live, upsert, uid, sortTodos, toggleTodo, assignableProjects, vName,
  pendingFree, resolvePending, restorePending, bookPending,
} from "./state.js";
import { startTimerUI } from "./components.js";
import { durationInputs } from "./timeentry.js";
import { ui } from "./nav.js";
import { cancelAlarm } from "./alarm.js";

const PRESETS = [5, 15, 30, 45, 60, 90];
const label = (m) => (m < 60 ? m + " Min" : (m / 60).toLocaleString("de-DE") + " h");

// Knopf „Timer“ – steht überall neben „Zeit nachtragen“
export function quickTimerButton(cls) {
  return h("button", { class: cls || "btn small", title: "Timer starten – woran du gearbeitet hast, trägst du danach ein", onclick: openQuickTimer },
    icon("tracker"), "Timer");
}

export function startFree(min, extra) {
  startTimerUI({ vorhabenId: null, todoId: null, dur: Math.round(min * 60), free: true, ...(extra || {}) });
}

export function openQuickTimer() {
  const r = store.state.running;
  const custom = h("input", { type: "number", class: "num-in", min: "1", max: "600", placeholder: "z. B. 20", "aria-label": "Eigene Dauer in Minuten", inputmode: "numeric" });
  let close;
  const go = (m) => {
    if (!(m > 0)) { custom.focus(); toast("Bitte eine Dauer in Minuten angeben."); return; }
    close();
    startFree(m);
  };
  custom.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); go(parseInt(custom.value, 10)); } });
  close = modal({
    title: "Timer starten",
    body: h("div", { class: "form-grid quick-timer" },
      h("p", { class: "muted small" }, "Leg einfach los. Woran du gearbeitet hast, trägst du ein, wenn die Zeit um ist."),
      r && r.start ? h("p", { class: "muted small" }, "Der laufende Timer wird dabei angehalten und gebucht.") : null,
      h("div", { class: "row-wrap qt-presets" }, PRESETS.map((m) => h("button", { type: "button", class: "chip qt-chip", onclick: () => go(m) }, label(m)))),
      h("label", { class: "inline-field" }, "Eigene Dauer", custom, "Min")),
    actions: [
      { label: "Abbrechen", onClick: (c) => c() },
      { label: "Starten", primary: true, onClick: () => go(parseInt(custom.value, 10)) },
    ],
  });
}

const nearestEst = (min) => EST_OPTIONS.reduce((a, b) => (Math.abs(b - min) < Math.abs(a - min) ? b : a), EST_OPTIONS[0]);

// „Woran hast du gearbeitet?“ – nach Ablauf oder Stopp eines freien Timers
let openId = null;
export function openFreeAssign(id, { title, intro, onClose } = {}) {
  const list = pendingFree();
  const p = list.find((x) => x.id === id) || list[0];
  if (!p || openId === p.id) return null;
  const vs = assignableProjects();
  if (!vs.length) { toast("Lege zuerst ein Projekt an."); return null; }
  openId = p.id;
  const has = (vid) => vs.some((v) => v.id === vid);

  const what = h("input", { class: "txt", placeholder: "z. B. Angebot für die Uni geschrieben", "aria-label": "Woran hast du gearbeitet?" });
  const vSel = h("select", { class: "sel", "aria-label": "Projekt", value: ui.lastVorhaben && has(ui.lastVorhaben) ? ui.lastVorhaben : vs[0].id },
    vs.map((v) => h("option", { value: v.id }, vName(v))));
  const tSel = h("select", { class: "sel", "aria-label": "Bestehende Aufgabe" });
  const fillTodos = () => tSel.replaceChildren(h("option", { value: "" }, "– Neue Aufgabe (Text oben) –"),
    ...sortTodos(live("todos").filter((t) => t.vorhabenId === vSel.value && !t.done)).map((t) => h("option", { value: t.id }, t.title)));
  vSel.addEventListener("change", fillTodos);
  fillTodos();
  const d = durationInputs(Math.max(1, Math.round(p.min)));

  let decided = false;
  const book = (close, done) => {
    const min = d.read();
    const text = what.value.replace(/\s+/g, " ").trim();
    const tid = tSel.value || null;
    if (min <= 0) { toast("Bitte eine Dauer größer als 0 angeben."); return; }
    if (!tid && !text) { what.focus(); toast("Trag kurz ein, woran du gearbeitet hast – oder wähle eine Aufgabe."); return; }
    ui.lastVorhaben = vSel.value;
    let todoId = tid;
    if (!todoId) {
      // Aus dem Text wird eine Aufgabe: erledigt – oder offen, wenn sie noch nicht fertig ist
      todoId = uid();
      upsert("todos", { id: todoId, vorhabenId: vSel.value, title: text, due: "", est: nearestEst(min), done: !!done, doneAt: done ? Date.now() : null, created: Date.now() }, { silent: true });
    } else if (done) {
      const t = byId("todos", tid);
      if (t && !t.done) toggleTodo(tid, true);
    }
    bookPending(p, { vorhabenId: vSel.value, todoId, min, note: tid ? text : "" });
    decided = true;
    resolvePending(p.id);
    close();
    toast((done ? "Erledigt – " : "Noch offen – ") + fmtHM(min) + " h gebucht");
  };
  const more = (close) => {
    decided = true;
    resolvePending(p.id, { silent: true });
    close();
    startFree(30, { carryMin: d.read() || p.min, carryStart: p.start });
    toast("Weiter: noch 30 Min – die Zeit wird zusammen eingetragen");
  };
  const skip = (close) => {
    decided = true;
    resolvePending(p.id);
    close();
    toast("Zeit nicht gebucht", { label: "Rückgängig", onClick: () => { restorePending(p); openFreeAssign(p.id); } });
  };

  const body = h("div", { class: "form-grid free-assign" },
    intro ? h("p", { class: "muted small" }, intro) : null,
    h("label", { class: "f" }, h("span", null, "Woran hast du gearbeitet?"), what),
    h("label", { class: "f" }, h("span", null, "Projekt"), vSel),
    h("label", { class: "f" }, h("span", null, "Oder bestehende Aufgabe"), tSel),
    h("div", { class: "f-row" },
      h("label", { class: "f" }, h("span", null, "Stunden"), d.hh),
      h("label", { class: "f" }, h("span", null, "Minuten"), d.mm)));
  // Sobald man etwas eintippt, ist der Signalton aus
  body.addEventListener("focusin", () => cancelAlarm());
  what.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); book(close, true); } });

  const close = modal({
    title: title || "Woran hast du gearbeitet?",
    body,
    wide: true,
    actions: [
      { label: "Nicht buchen", onClick: skip },
      { label: "+30 Min", onClick: more },
      { label: "Noch nicht fertig", onClick: (c) => book(c, false) },
      { label: "Erledigt ✓", primary: true, onClick: (c) => book(c, true) },
    ],
    onClose: () => {
      openId = null;
      if (!decided) toast("Zeit vorgemerkt – oben unter „Zuordnen“ kannst du sie später eintragen");
      if (onClose) onClose();
    },
  });
  return close;
}

// Leiste über der Ansicht, solange Timer-Zeit noch nicht zugeordnet ist
export function pendingBar() {
  const list = pendingFree();
  if (!list.length) return null;
  const min = list.reduce((s, p) => s + p.min, 0);
  return h("div", { class: "pendbar", role: "status" },
    icon("tracker"),
    h("span", { class: "pend-txt" }, (list.length > 1 ? list.length + " Timer · " : "Timer · ") + fmtHM(min) + " h noch nicht zugeordnet"),
    h("button", { class: "btn primary small", onclick: () => openFreeAssign(list[0].id) }, "Zuordnen"));
}
