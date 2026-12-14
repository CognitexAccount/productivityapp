// Dokument-Ansicht: ein Vorhaben als Seite mit allen Kapiteln (einklappbar).

import { h, icon, toast, confirmDialog } from "../ui.js";
import { FIELDS, DEFAULT_EST, todayKey, weekStartKey, addDays, fmtDate, fmtShort, fmtHM, fmtH, diffDays } from "../model.js";
import { byId, live, areas, patch, upsert, removeItem, todosOf, minutesOf, addTodo, addEntry, sortTodos, vName,
  milestonesOf, addMilestone, toggleMilestone, milestoneState } from "../state.js";
import { ui, go, rerender } from "../nav.js";
import { statusSelect, todoRow, timerButton, section, changeStatus, estSelect } from "../components.js";
import { fieldEditor, titleEditor } from "../fields.js";
import { autoText } from "../editor.js";
import { downloadPdf, sendToDrive, preloadDrive } from "../export.js";
import { openTimeEntry } from "../timeentry.js";
import { makeSortable } from "../sortable.js";

function parseDur(s) {
  s = String(s || "").trim().replace(",", ".");
  if (!s) return 0;
  if (s.includes(":")) { const [hh, mm] = s.split(":"); return (parseInt(hh, 10) || 0) * 60 + (parseInt(mm, 10) || 0); }
  if (/h$/i.test(s)) return Math.round(parseFloat(s) * 60) || 0;
  return parseFloat(s) || 0;
}

function todosBlock(v) {
  const list = todosOf(v.id);
  const open = list.filter((t) => !t.done), done = list.filter((t) => t.done);
  const inp = h("input", { class: "todo-new", placeholder: "Neues To-Do … (Enter)", "data-live-edit": "1", "data-focus-key": "todo-new-" + v.id, "aria-label": "Neues To-Do" });
  let est = ui.lastEst || DEFAULT_EST;
  const estSel = estSelect(est, (m) => { est = m; ui.lastEst = m; });
  const due = h("input", { type: "date", class: "date-in small", "aria-label": "Fällig am" });
  const add = () => {
    if (!inp.value.trim()) return;
    addTodo(v.id, inp.value, due.value, est);
    ui.focusAfter = "todo-new-" + v.id;
    inp.value = "";
    inp.blur();
  };
  inp.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); add(); } });
  const doneOpen = !!ui.collapsed["done-" + v.id];
  return h("div", { class: "todos" },
    makeSortable(h("div", { class: "todo-list" }, open.map((t) => todoRow(t, { editable: true, sortable: open.length > 1 })))),
    h("div", { class: "todo-add" }, inp, estSel, due, h("button", { class: "btn small", onclick: add }, icon("plus"), "Hinzufügen")),
    done.length ? h("div", null,
      h("button", { class: "link-btn small", onclick: () => { ui.collapsed["done-" + v.id] = !doneOpen; rerender(); } },
        (doneOpen ? "Erledigte ausblenden" : "Erledigte anzeigen") + " (" + done.length + ")"),
      doneOpen ? done.map((t) => todoRow(t, { editable: true })) : null) : null);
}

function timeBlock(v) {
  const wk = weekStartKey(todayKey());
  const week = minutesOf(v.id, wk, addDays(wk, 6));
  const total = minutesOf(v.id);
  const entries = live("timeEntries").filter((e) => e.vorhabenId === v.id)
    .sort((a, b) => (b.date || "").localeCompare(a.date || "") || (b.start || 0) - (a.start || 0));
  const showAll = !!ui.collapsed["entries-" + v.id];
  const todos = sortTodos(live("todos").filter((t) => t.vorhabenId === v.id));

  const dIn = h("input", { type: "date", class: "date-in small", value: todayKey(), "aria-label": "Datum" });
  const mIn = h("input", { class: "dur-in", placeholder: "1:30", "aria-label": "Dauer (h:mm oder Minuten)" });
  const tSel = h("select", { class: "sel small", "aria-label": "To-Do" },
    h("option", { value: "" }, "– ohne To-Do –"), todos.map((t) => h("option", { value: t.id }, t.title)));
  const addManual = () => {
    const min = parseDur(mIn.value);
    if (!(min > 0)) { toast("Bitte Dauer angeben, z. B. 1:30 oder 45"); return; }
    addEntry({ vorhabenId: v.id, todoId: tSel.value || null, date: dIn.value, min });
    toast(fmtHM(min) + " h nachgetragen");
  };

  return h("div", { class: "timeblock" },
    h("div", { class: "stats" },
      h("div", { class: "stat" }, h("div", { class: "stat-num" }, fmtH(total)), h("div", { class: "stat-lbl" }, "investiert gesamt")),
      h("div", { class: "stat" }, h("div", { class: "stat-num" }, fmtH(week)), h("div", { class: "stat-lbl" }, "diese Woche"))),
    entries.length ? h("div", { class: "entries" },
      (showAll ? entries : entries.slice(0, 6)).map((e) => {
        const t = e.todoId ? byId("todos", e.todoId) : null;
        return h("div", { class: "entry" },
          h("span", { class: "muted" }, fmtDate(e.date)),
          h("span", { class: "entry-what" }, t ? t.title : e.note || (e.source === "tracker" ? "aus altem Zeittracker" : "am Vorhaben")),
          h("span", { class: "num" }, fmtHM(e.min)),
          h("button", { class: "icon-btn ghost tiny", title: "Eintrag löschen", "aria-label": "Eintrag löschen", onclick: () => removeItem("timeEntries", e.id) }, icon("trash")));
      }),
      entries.length > 6 ? h("button", { class: "link-btn small", onclick: () => { ui.collapsed["entries-" + v.id] = !showAll; rerender(); } },
        showAll ? "weniger anzeigen" : "alle " + entries.length + " Einträge anzeigen") : null) : h("p", { class: "muted small" }, "Noch keine Zeit erfasst. Starte den Timer an einem To-Do."),
    h("div", { class: "manual" }, h("span", { class: "muted small" }, "Nachtragen:"), dIn, mIn, tSel, h("button", { class: "btn small", onclick: addManual }, "Eintragen")));
}

/* ── Zeitplan: Laufzeit + Meilensteine ── */
function msHint(m) {
  const tk = todayKey();
  if (m.done) return m.doneAt ? "erreicht " + fmtShort(m.doneAt) : "erreicht";
  if (!m.date) return "";
  const d = diffDays(tk, m.date);
  if (d < 0) return "seit " + -d + (d === -1 ? " Tag" : " Tagen") + " überfällig";
  if (d === 0) return "heute";
  if (d === 1) return "morgen";
  return "in " + d + " Tagen";
}

function deleteMilestone(m) {
  const { u, fu, ...copy } = byId("meilensteine", m.id) || m;
  removeItem("meilensteine", m.id);
  toast("Meilenstein gelöscht", { label: "Rückgängig", onClick: () => { upsert("meilensteine", copy); toast("Meilenstein wiederhergestellt"); } });
}

// Schmaler Zeitstrahl: Laufzeit als Balken, Meilensteine als Rauten, heute als Linie
function planStrip(v, ms) {
  const tk = todayKey();
  const dated = ms.filter((m) => m.date);
  const keys = [v.start, v.end, ...dated.map((m) => m.date)].filter(Boolean).sort();
  if (keys.length < 2 || keys[0] === keys[keys.length - 1]) return null;
  const from = keys[0], to = keys[keys.length - 1], span = diffDays(from, to);
  const pct = (k) => (diffDays(from, k) / span) * 100;
  const track = h("div", { class: "plan-track" });
  if (v.start && v.end) track.append(h("div", { class: "plan-bar", style: { left: pct(v.start) + "%", width: (pct(v.end) - pct(v.start)) + "%" } }));
  if (tk > from && tk < to) track.append(h("div", { class: "plan-today", style: { left: pct(tk) + "%" }, title: "Heute" }));
  dated.forEach((m) => track.append(h("span", { class: "ms-dot ms-" + milestoneState(m), style: { left: pct(m.date) + "%" }, title: m.title + " · " + fmtDate(m.date) })));
  return h("div", { class: "plan-strip", "aria-hidden": "true" }, track,
    h("div", { class: "plan-ends muted tiny-txt" }, h("span", null, fmtShort(from)), h("span", null, fmtShort(to))));
}

function planBlock(v) {
  const dur = v.start && v.end ? diffDays(v.start, v.end) : null;
  const ms = milestonesOf(v.id);
  const inp = h("input", { class: "ms-new", placeholder: "Neuer Meilenstein …", "data-live-edit": "1", "data-focus-key": "ms-new-" + v.id, "aria-label": "Neuer Meilenstein" });
  const dIn = h("input", { type: "date", class: "date-in small", "aria-label": "Zieldatum des Meilensteins" });
  const add = () => {
    if (!inp.value.trim()) { inp.focus(); return; }
    addMilestone(v.id, inp.value, dIn.value);
    ui.focusAfter = "ms-new-" + v.id;
    inp.value = "";
    inp.blur();
  };
  inp.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); add(); } });
  return h("div", { class: "plan" },
    h("div", { class: "plan-head" }, h("span", { class: "lbl" }, "Zeitplan")),
    h("div", { class: "doc-meta" },
      h("label", { class: "inline-field" }, "Laufzeit ab", h("input", { type: "date", class: "date-in", value: v.start || "", onchange: (e) => patch("vorhaben", v.id, { start: e.target.value }) })),
      h("label", { class: "inline-field" }, "bis", h("input", { type: "date", class: "date-in", value: v.end || "", onchange: (e) => patch("vorhaben", v.id, { end: e.target.value }) })),
      dur != null ? h("span", { class: "muted small" }, dur + " Tage") : null,
      v.status === "Idee" ? h("button", { class: "btn primary small", onclick: () => changeStatus(v.id, "Vorbereitung") }, "Zum Vorhaben befördern →") : null),
    planStrip(v, ms),
    h("div", { class: "ms-list" }, ms.map((m) => {
      const st = milestoneState(m);
      return h("div", { class: "ms-row ms-" + st, "data-id": m.id },
        h("label", { class: "chk" },
          h("input", { type: "checkbox", checked: !!m.done, "aria-label": "Meilenstein erreicht", onchange: (e) => toggleMilestone(m.id, e.target.checked) }),
          h("span")),
        h("span", { class: "ms-ic" }, icon("milestone")),
        h("input", { class: "ms-title", value: m.title, "data-live-edit": "1", "aria-label": "Meilenstein",
          onchange: (e) => { const val = e.target.value.trim(); if (val) patch("meilensteine", m.id, { title: val }); else e.target.value = m.title; },
          onkeydown: (e) => { if (e.key === "Enter") e.target.blur(); } }),
        h("input", { type: "date", class: "date-in small", value: m.date || "", "aria-label": "Zieldatum", onchange: (e) => patch("meilensteine", m.id, { date: e.target.value }) }),
        h("span", { class: "ms-hint" }, msHint(m)),
        h("button", { class: "icon-btn ghost todo-del", title: "Meilenstein löschen", "aria-label": "Meilenstein löschen", onclick: () => deleteMilestone(m) }, icon("trash")));
    })),
    h("div", { class: "todo-add ms-add" }, inp, dIn, h("button", { class: "btn small", onclick: add }, icon("plus"), "Meilenstein")));
}

async function runExport(btn, fn) {
  btn.disabled = true;
  try { await fn(); }
  catch (e) { toast(String((e && e.message) || e)); }
  finally { btn.disabled = false; }
}

export function docView(vid) {
  const v = byId("vorhaben", vid);
  if (!v) return h("div", { class: "empty-state" }, "Dieses Vorhaben gibt es nicht (mehr). ", h("a", { href: "#/board" }, "Zum Board"));
  preloadDrive();

  const areaSel = h("select", { class: "sel small", value: v.areaId, "aria-label": "Bereich", onchange: (e) => patch("vorhaben", v.id, { areaId: e.target.value }) },
    areas().map((a) => h("option", { value: a.id }, a.name)));
  const open = todosOf(v.id).filter((t) => !t.done).length;
  const sections = [
    section("todos", "To-Dos", todosBlock(v), { ui, count: open || null }),
    section("zeit", "Zeit", timeBlock(v), { ui }),
    ...FIELDS.map((f) => section("f-" + f.key, f.label, fieldEditor(v, f.key), { ui })),
  ];

  const pdfBtn = h("button", { class: "btn small", title: "Vorhaben als PDF herunterladen" }, icon("file"), h("span", { class: "hide-sm" }, "PDF"));
  pdfBtn.addEventListener("click", () => runExport(pdfBtn, () => downloadPdf(v.id)));
  const driveBtn = h("button", { class: "btn small", title: "Als PDF an Google Drive senden" }, icon("drive"), h("span", { class: "hide-sm" }, "An Drive senden"));
  driveBtn.addEventListener("click", () => runExport(driveBtn, () => sendToDrive(v.id)));

  return h("div", { class: "view-doc" },
    h("div", { class: "doc-top" },
      h("button", { class: "btn ghost", onclick: () => (history.length > 1 ? history.back() : go("#/board")) }, icon("back"), h("span", { class: "hide-sm" }, "Zurück")),
      h("div", { class: "spacer" }),
      pdfBtn, driveBtn,
      h("button", { class: "btn small", title: "Zeit nachtragen", onclick: () => openTimeEntry(v.id) }, icon("clock"), h("span", { class: "hide-sm" }, "Zeit nachtragen")),
      timerButton({ vorhabenId: v.id, label: "Stoppuhr" })),
    h("div", { class: "doc-head card-like" },
      h("div", { class: "doc-meta" }, areaSel, statusSelect(v)),
      h("label", { class: "lbl" }, "Projektname"),
      autoText({ value: v.name || "", cls: "title-edit big name-edit", onChange: (val) => patch("vorhaben", v.id, { name: val }, { silent: true }) }),
      h("label", { class: "lbl" }, "Hypothese"),
      titleEditor(v),
      planBlock(v)),
    h("div", { class: "doc-sections" }, sections),
    h("div", { class: "doc-danger" },
      h("button", { class: "btn ghost danger-txt", onclick: async () => {
        if (await confirmDialog("Vorhaben „" + vName(v) + "“ mit allen To-Dos und Meilensteinen löschen? Erfasste Zeiten bleiben erhalten.", { ok: "Löschen", danger: true })) {
          live("todos").filter((t) => t.vorhabenId === v.id).forEach((t) => removeItem("todos", t.id, { silent: true }));
          live("meilensteine").filter((m) => m.vorhabenId === v.id).forEach((m) => removeItem("meilensteine", m.id, { silent: true }));
          removeItem("vorhaben", v.id);
          go("#/board");
          toast("Vorhaben gelöscht");
        }
      } }, icon("trash"), "Vorhaben löschen")));
}
