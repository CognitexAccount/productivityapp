// Einstieg: App-Rahmen, Routing, Rendern, laufender Timer.

import { h, icon, toast, confirmDialog, isMobile, modal } from "./ui.js";
import { STATUS_LABEL, FIELD, todayKey, fmtClock, fmtShort, fmtHM } from "./model.js";
import {
  store, subscribe, loadCache, initSync, ensureDefaultAreas, byId, live, areas, patch, settings,
  onPinRequired, finishCountdown, countdownEnd, toggleTodo, setField, notify as notifyState,
  projects, vName, ensureSonstiges, setSingleton,
} from "./state.js";
import { ui, setRender, go, persistUi } from "./nav.js";
import { setStatusChanger, setFreeDoneHandler, timerButton, startTimerUI, pauseButton, runText, runClock, runPct } from "./components.js";
import { quickTimerButton, openQuickTimer, openFreeAssign, pendingBar } from "./quicktimer.js";
import { onlyHeadings } from "./editor.js";
import { ALARM_SEC, scheduleAlarm, cancelAlarm, isScheduled, syncAlarm, vibrate, notify, ringNow, ensureAudio, unlockAudio, askNotify, audioArmed, wakeAudio, notifyState as notifyPerm } from "./alarm.js";
import { defaultHints } from "./fields.js";
import { openTimeEntry } from "./timeentry.js";
import { openCapture } from "./capture.js";
import { isDragging } from "./sortable.js";
import { openSettings, pinPrompt } from "./settings.js";
import { panelView, centerActiveChip } from "./panel.js";
import { tableView, refreshTableArrows } from "./views/table.js";
import { boardView } from "./views/board.js";
import { docView } from "./views/doc.js";
import { todayView } from "./views/today.js";
import { timelineView } from "./views/timeline.js";
import { reviewView } from "./views/review.js";
import { lessonsView } from "./views/lessons.js";
import { strategyView } from "./views/strategy.js";

const NAV = [
  { r: "heute", label: "To-Do", ic: "today" },
  { r: "tabelle", label: "Tabelle", ic: "table" },
  { r: "board", label: "Board", ic: "board" },
  { r: "zeitleiste", label: "Zeitleiste", ic: "timeline" },
  { r: "review", label: "Wochenreview", ic: "review" },
  { r: "lessons", label: "Lessons", ic: "lessons" },
  { r: "strategie", label: "Strategie", ic: "strategy" },
];
const MOBILE_TABS = ["heute", "board", "tabelle", "zeitleiste"];
const VIEWS = {
  heute: todayView, tabelle: tableView, board: boardView, zeitleiste: timelineView,
  review: reviewView, lessons: lessonsView, strategie: strategyView, v: () => docView(ui.param),
};
const SYNC = {
  checking: ["", "prüfe Speicher …"], connecting: ["", "verbinde …"], saving: ["busy", "speichert …"],
  cloud: ["ok", "synchron"], cloud_slow: ["warn", "Cloud langsam – lokal gesichert"],
  local_nodb: ["warn", "nur lokal – keine Datenbank"], local_unreachable: ["warn", "offline – lokal gesichert"],
  local_file: ["", "nur lokal"], pin: ["warn", "PIN nötig"],
};

/* ── Status-Wechsel mit Begleitlogik ── */
setStatusChanger(async (vid, status) => {
  const v = byId("vorhaben", vid);
  if (!v || v.status === status) return;
  const changes = { status };
  const promoted = v.status === "Idee" && status !== "Idee";
  if (promoted && !v.start && (status === "Vorbereitung" || status === "Läuft")) changes.start = todayKey();
  patch("vorhaben", vid, changes);
  if (promoted) toast("Aus dem Ideen-Park übernommen");
});
onPinRequired(pinPrompt);
setFreeDoneHandler(openFreeAssign);

/* ── Rendern ── */
const root = document.getElementById("app");
let pendingRender = false;
const isEditing = () => {
  const a = document.activeElement;
  return isDragging() || !!(a && a.closest && a.closest("#app [data-live-edit]"));
};
function requestRender() {
  if (isEditing()) { pendingRender = true; return; }
  render();
}
document.addEventListener("focusout", () => setTimeout(() => {
  if (pendingRender && !isEditing()) { pendingRender = false; render(); }
}, 0));

function parseRoute() {
  const m = location.hash.match(/^#\/([^/]+)(?:\/(.+))?/);
  if (!m || !VIEWS[m[1]]) { ui.route = isMobile() ? "heute" : "tabelle"; ui.param = null; return; }
  ui.route = m[1];
  ui.param = m[2] ? decodeURIComponent(m[2]) : null;
}

function syncBadge(cls) {
  const [k, label] = SYNC[store.sync] || ["", store.sync];
  return h("span", { class: "sync-badge " + k + (cls ? " " + cls : ""), title: "Speicherstatus" }, h("span", { class: "sync-dot" }), h("span", { class: "sync-label" }, label));
}
function updateSyncBadges() {
  document.querySelectorAll(".sync-badge").forEach((el) => {
    const mini = el.classList.contains("mini");
    el.replaceWith(syncBadge(mini ? "mini" : ""));
  });
}

function areaFilter(cls) {
  return h("select", { class: "sel area-sel " + (cls || ""), value: ui.area, "aria-label": "Bereich filtern",
    onchange: (e) => { ui.area = e.target.value; persistUi(); render(); } },
    h("option", { value: "all" }, "Alle Bereiche"),
    areas().map((a) => h("option", { value: a.id }, a.name)));
}


function runbar() {
  const r = store.state.running;
  if (!r || !r.start) return null;
  const v = byId("vorhaben", r.vorhabenId), t = r.todoId ? byId("todos", r.todoId) : null;
  // Klick auf die Leiste (außer auf Buttons/Links) führt zum Timer in der To-Do-Ansicht
  const toTimer = (e) => {
    if (e.target.closest("button, a")) return;
    if (ui.route === "heute") { const el = document.getElementById("timer"); if (el) el.scrollIntoView({ block: "start" }); return; }
    go("#/heute");
  };
  return h("div", { class: "runbar" + (r.dur ? " countdown" : "") + (r.pausedAt ? " paused" : ""), title: "Zum Timer", role: "link", tabindex: "0",
    onclick: toTimer, onkeydown: (e) => { if (e.key === "Enter") toTimer(e); } },
    h("span", { class: "pulse" }),
    h("div", { class: "run-info" },
      h("div", { class: "run-what clamp1" }, t ? t.title : r.free ? "Timer – Aufgabe trägst du danach ein" : "Stoppuhr am Projekt"),
      v ? h("a", { class: "run-v clamp1", href: v.system ? "#/heute" : "#/v/" + v.id }, vName(v)) : null),
    h("span", { class: "run-time num", id: "runTime" }, runText(r)),
    r.dur && !r.pausedAt ? alarmBadge() : null,
    pauseButton(),
    timerButton({ todoId: r.todoId, vorhabenId: r.vorhabenId, label: "Stopp" }),
    r.dur ? h("span", { class: "run-progress", id: "runBar", style: { width: runPct(r) + "%" } }) : null);
}

/* ── Wecker-Anzeige in der Timer-Leiste: Glocke = Ton ist scharf; sonst „Ton aktivieren“ ── */
function alarmBadge() {
  const armed = audioArmed();
  const perm = notifyPerm();
  const title = (armed ? "Signalton ist scharf" : "Signalton noch nicht aktiv – antippen") +
    (perm === "granted" ? " · Benachrichtigung an" : perm === "denied" ? " · Benachrichtigungen blockiert (siehe Einstellungen)" : " · Benachrichtigung noch nicht erlaubt");
  return h("button", { class: "alarm-badge" + (armed ? " ok" : " warn"), id: "alarmBadge", title, "aria-label": title,
    onclick: (e) => {
      e.stopPropagation();
      const end = countdownEnd();
      ensureAudio(); unlockAudio(); askNotify();
      if (end) scheduleAlarm(end);
      toast(audioArmed() ? "Signalton ist scharf ✓" : "Signalton aktiviert");
      requestRender();
    } }, icon("bell"), armed ? null : h("span", null, "Ton an"));
}

/* ── Countdown abgelaufen: Alarm-Dialog ── */
let alarmClose = null;
function showAlarm(info) {
  const t = info.todoId ? byId("todos", info.todoId) : null;
  const v = byId("vorhaben", info.vorhabenId);
  const what = t ? t.title : v ? vName(v) : "Countdown";
  const min = info.entry ? info.entry.min : (info.dur * 1000 - (info.offsetMs || 0)) / 60000;
  if (alarmClose) alarmClose(); // (sagt auch einen laufenden Ton ab – deshalb vor dem neuen Ton)
  if (info.free) { showFreeAlarm(info); return; }
  // Zwei Wege, damit es sicher klingelt: der vorab geplante Web-Audio-Ton (pünktlich, auch im
  // Hintergrund) und zusätzlich das Audio-Element (klingt auch bei iPhone-Stummschalter).
  // Spielt das Audio-Element, schaltet es den Web-Audio-Ton ab – es klingelt nie doppelt.
  wakeAudio();
  if (!isScheduled() || Date.now() > info.end + 5000) scheduleAlarm(Date.now());
  ringNow();
  vibrate();
  notify("⏰ Zeit ist um", what + (v && t ? " (" + vName(v) + ")" : "") + " – " + fmtHM(min) + " h gebucht");
  const oldTitle = document.title;
  document.title = "⏰ Zeit ist um! · Projektsystem";
  alarmClose = modal({
    title: "⏰ Zeit ist um",
    body: h("div", { class: "alarm" },
      h("div", { class: "alarm-icon" }, icon("bell")),
      h("div", { class: "alarm-what" }, what),
      v && t ? h("div", { class: "muted small" }, vName(v)) : null,
      h("p", { class: "muted small" }, fmtHM(min) + " h wurden gebucht. Der Signalton läuft bis zu " + Math.round(ALARM_SEC / 60) + " Minuten, wenn du ihn nicht ausstellst.")),
    actions: [
      { label: "+30 Min", onClick: (c) => { c(); startTimerUI({ vorhabenId: info.vorhabenId, todoId: info.todoId, dur: 30 * 60 }); toast("Weiter: noch 30 Min – die Zeit wird zusätzlich gebucht"); } },
      t && !t.done ? { label: "Erledigt ✓", onClick: (c) => {
        c();
        const cur = byId("todos", t.id);
        if (cur && !cur.done) toggleTodo(t.id, true);
        render();
        toast("To-Do erledigt");
      } } : null,
      { label: "Alarm aus", primary: true, onClick: (c) => c() },
    ].filter(Boolean),
    onClose: () => { cancelAlarm(); alarmClose = null; document.title = oldTitle; },
  });
}
// Freier Timer abgelaufen: klingeln und gleich fragen, woran gearbeitet wurde
function showFreeAlarm(info) {
  wakeAudio();
  if (!isScheduled() || Date.now() > info.end + 5000) scheduleAlarm(Date.now());
  ringNow();
  vibrate();
  notify("⏰ Zeit ist um", "Timer abgelaufen – trag ein, woran du gearbeitet hast");
  const oldTitle = document.title;
  document.title = "⏰ Zeit ist um! · Projektsystem";
  alarmClose = openFreeAssign(info.pending && info.pending.id, {
    title: "⏰ Zeit ist um – woran hast du gearbeitet?",
    intro: "Der Signalton geht aus, sobald du etwas eintippst oder einen Knopf drückst.",
    onClose: () => { cancelAlarm(); alarmClose = null; document.title = oldTitle; },
  });
  if (!alarmClose) cancelAlarm();
}
function checkCountdown() {
  const end = countdownEnd();
  if (!end || Date.now() < end) return;
  const info = finishCountdown();
  if (!info) return;
  if (Date.now() - info.end < 5 * 60000) showAlarm(info);
  else if (info.free) {
    notify("⏰ Zeit war um", "Timer abgelaufen – trag ein, woran du gearbeitet hast");
    if (info.pending) openFreeAssign(info.pending.id, { title: "Timer war abgelaufen – woran hast du gearbeitet?" });
  } else {
    const min = info.entry ? info.entry.min : info.dur / 60;
    toast("Countdown war während deiner Abwesenheit abgelaufen – " + fmtHM(min) + " h gebucht");
    notify("⏰ Zeit war um", "Countdown abgelaufen – " + fmtHM(min) + " h gebucht");
  }
}

function moreSheet() {
  const back = h("div", { class: "sheet-back", onclick: (e) => { if (e.target === back) back.remove(); } });
  const pick = (fn) => () => { back.remove(); fn(); };
  back.append(h("div", { class: "sheet" },
    NAV.filter((n) => !MOBILE_TABS.includes(n.r)).map((n) => h("button", { class: "sheet-item", onclick: pick(() => go("#/" + n.r)) }, icon(n.ic), n.label)),
    h("button", { class: "sheet-item", onclick: pick(openQuickTimer) }, icon("tracker"), "Timer starten"),
    h("button", { class: "sheet-item", onclick: pick(() => openTimeEntry()) }, icon("clock"), "Zeit nachtragen"),
    h("button", { class: "sheet-item", onclick: pick(openSettings) }, icon("settings"), "Einstellungen"),
    h("button", { class: "sheet-item muted", onclick: () => back.remove() }, "Schließen")));
  document.body.append(back);
}

function viewTitle() {
  if (ui.route === "v") return "Vorhaben";
  return (NAV.find((n) => n.r === ui.route) || {}).label || "";
}

function shell() {
  const navLinks = NAV.map((n) => h("a", { class: "nav-item" + (ui.route === n.r ? " on" : ""), href: "#/" + n.r }, icon(n.ic), h("span", null, n.label)));
  const side = h("aside", { class: "side" },
    h("div", { class: "brand" }, h("span", { class: "brand-mark" }), "Projektsystem"),
    h("nav", { class: "nav", "aria-label": "Ansichten" }, navLinks),
    h("div", { class: "side-sec" }, h("div", { class: "side-lbl" }, "Bereich"), areaFilter()),
    h("button", { class: "btn idea-btn", onclick: openCapture }, icon("idea"), "Idee parken"),
    h("button", { class: "btn idea-btn", onclick: () => openTimeEntry() }, icon("clock"), "Zeit nachtragen"),
    quickTimerButton("btn idea-btn"),
    h("div", { class: "side-foot" },
      h("button", { class: "nav-item small", onclick: openSettings }, icon("settings"), h("span", null, "Einstellungen")),
      syncBadge()));

  const top = h("header", { class: "topbar" },
    ui.route === "v" ? null : h("h1", { class: "view-title" }, viewTitle()),
    h("div", { class: "spacer" }),
    ui.route === "v" ? null : areaFilter("top"),
    syncBadge("mini"));

  const viewFn = VIEWS[ui.route] || VIEWS.tabelle;
  const main = h("main", { class: "main route-" + ui.route, id: "view" }, viewFn());

  const tabs = h("nav", { class: "tabbar", "aria-label": "Ansichten" },
    MOBILE_TABS.map((r) => { const n = NAV.find((x) => x.r === r); return h("a", { class: "tab" + (ui.route === r ? " on" : ""), href: "#/" + r }, icon(n.ic), h("span", null, n.label)); }),
    h("button", { class: "tab", onclick: moreSheet }, icon("more"), h("span", null, "Mehr")));

  const panel = panelView();
  return h("div", { class: "shell" + (panel ? " has-panel" : "") },
    side,
    h("div", { class: "content" }, top, runbar(), pendingBar(), main),
    tabs,
    h("button", { class: "fab", "aria-label": "Idee parken", title: "Idee parken", onclick: openCapture }, icon("idea")),
    panel);
}

function render() {
  pendingRender = false;
  const keep = {};
  ["tablewrap", "board", "timeline"].forEach((c) => { const el = root.querySelector("." + c); if (el) keep[c] = [el.scrollLeft, el.scrollTop]; });
  const panelBody = root.querySelector(".panel-body");
  const panelScroll = panelBody ? panelBody.scrollTop : 0;
  const y = window.scrollY;
  root.replaceChildren(shell());
  Object.entries(keep).forEach(([c, [l, t]]) => { const el = root.querySelector("." + c); if (el) { el.scrollLeft = l; el.scrollTop = t; } });
  const pb = root.querySelector(".panel-body");
  if (pb) pb.scrollTop = panelScroll;
  refreshTableArrows();
  centerActiveChip(root);
  window.scrollTo(0, y);
  document.title = (ui.route === "v" && byId("vorhaben", ui.param) ? vName(byId("vorhaben", ui.param)).slice(0, 40) + " · " : viewTitle() ? viewTitle() + " · " : "") + "Projektsystem";
  if (ui.focusAfter) {
    const el = root.querySelector('[data-focus-key="' + ui.focusAfter + '"]');
    ui.focusAfter = null;
    if (el) el.focus();
  }
}
setRender(render);

subscribe((reason) => {
  if (reason === "sync") { updateSyncBadges(); return; }
  syncAlarm(countdownEnd()); // auf anderem Gerät gestoppt → geplanten Ton absagen
  requestRender();
});

window.addEventListener("hashchange", () => {
  parseRoute();
  ui.panel = null;
  pendingRender = false;
  render();
  window.scrollTo(0, 0);
});

// Uhr für laufenden Timer + Countdown-Ende
setInterval(() => {
  checkCountdown();
  const r = store.state.running;
  if (!r || !r.start) return;
  if (r.dur && !r.pausedAt) {
    wakeAudio();
    const b = document.getElementById("alarmBadge");
    if (b && b.classList.contains("ok") !== audioArmed()) requestRender();
  }
  const rt = document.getElementById("runTime");
  if (rt) rt.textContent = runText(r);
  const ft = document.getElementById("focusTime");
  if (ft) ft.textContent = runClock(r);
  ["runBar", "focusBar"].forEach((id) => { const el = document.getElementById(id); if (el) el.style.width = runPct(r) + "%"; });
}, 1000);

// Nach Neuladen oder auf einem zweiten Gerät: Signalton beim ersten Tippen nachträglich einplanen
// (Browser erlauben Ton erst nach einer Interaktion).
document.addEventListener("pointerdown", () => {
  const end = countdownEnd();
  if (end && Date.now() < end && !isScheduled()) { ensureAudio(); scheduleAlarm(end); }
  wakeAudio();
}, true);
// Zurück im Tab: sofort prüfen (nicht erst beim nächsten Sekundentakt) und Audio wieder anwerfen
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible") return;
  wakeAudio();
  checkCountdown();
});

// Früher automatisch eingefügte, leer gebliebene Leitfragen-Gliederungen entfernen
function cleanupOutlines() {
  let n = 0;
  live("vorhaben").forEach((v) => {
    ["ressourcen", "lernen", "versuch", "uebergabe"].forEach((k) => {
      const html = (v.fields || {})[k];
      if (!html || !onlyHeadings(html)) return;
      const qs = FIELD[k].hints;
      const d = document.createElement("div"); d.innerHTML = html;
      const heads = Array.from(d.querySelectorAll("h3,h4")).map((x) => x.textContent.trim());
      if (heads.length && heads.every((q) => qs.includes(q))) { setField(v.id, k, ""); n++; }
    });
  });
  // Frühere Angaben aus dem Abschluss-Assistenten als Text ins Feld „Sauberer Abschluss“ übernehmen
  live("vorhaben").forEach((v) => {
    const a = v.abschluss || {};
    if ((v.fields || {}).abschluss || !(a.done || a.outcome || a.grund || a.feier)) return;
    const esc = window.TextKit.esc, parts = [];
    if (a.outcome) parts.push("<p><b>Ergebnis:</b> " + esc(a.outcome) + "</p>");
    if (a.grund) parts.push("<p><b>Beendet aus:</b> " + (a.grund === "resistance" ? "Resistance" : "Personal End Point") + "</p>");
    if (a.done) parts.push("<p>Sauberen Abschluss gemacht: Ja</p>");
    if (a.feier) parts.push("<p><b>Gefeiert:</b> " + esc(a.feier) + "</p>");
    setField(v.id, "abschluss", parts.join(""));
    n++;
  });
  // Früherer Einstellungs-Text „Resistance …“ → Teil der Leitfragen zu „Ergebnis“
  const s = settings();
  if (s.resistanceText) {
    const hints = { ...(s.hints || {}) };
    const base = Array.isArray(hints.ergebnis) && hints.ergebnis.length ? hints.ergebnis : defaultHints("ergebnis");
    const lines = s.resistanceText.split(/\n+/).map((x) => x.trim()).filter(Boolean);
    if (lines.length && !base.some((q) => q.includes(lines[0].slice(0, 40)))) hints.ergebnis = [...base, ...lines];
    const { resistanceText, ...rest } = s;
    setSingleton("settings", { ...rest, hints }, { silent: true });
    n++;
  }
  if (n) notifyState();
}

// Start
loadCache();
parseRoute();
render();
initSync().then(() => { ensureDefaultAreas(); ensureSonstiges(); cleanupOutlines(); checkCountdown(); notifyState(); });

// Service Worker: nötig für Benachrichtigungen auf Android und als Home-Bildschirm-App
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => { navigator.serviceWorker.register("/sw.js").catch(() => {}); });
}

// Tastenkürzel: "i" = Idee parken (außerhalb von Eingabefeldern)
document.addEventListener("keydown", (e) => {
  if (e.key !== "i" || e.ctrlKey || e.metaKey || e.altKey) return;
  const a = document.activeElement;
  if (a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return;
  if (document.querySelector(".modal-back")) return;
  e.preventDefault();
  openCapture();
});

export { STATUS_LABEL };
