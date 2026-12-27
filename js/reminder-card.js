// Admin card: compare calendar-table events with igel_reminder bot reminders.
// The bridge link and token come from js/bridge-config.js in the repo, so every device uses the same values.

import { getWeek, weekStartUtc, weekIndex } from "./rules.js?v=33";
import {
  loadEvents,
  loadWeekly,
  effectiveWeekly,
  saveWeekly,
  saveWeekOverride,
} from "./store.js?v=33";
import { compareWeek, addToWeekly, removeFromWeekly } from "./reminders.js?v=33";
import { BRIDGE_CONFIG } from "./bridge-config.js?v=33";
import { DAY_MS, WEEK_MS } from "./data.js?v=33";

const KIND_LABEL = {
  hm: "HM",
  sonic: "Sonic",
  doa: "DOA",
  dr: "DR+Party",
  ww: "Water Wars",
  party: "Party",
  saturday: "Saturday event",
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const state = {
  url: "",
  token: "",
  loading: false,
  rules: null,
  fetchedAt: null,
  error: "",
  pending: null, // { key, action: "add" | "remove" }
  message: "",
  messageKind: "ok",
};
let handlers = { onBaseWeeklyChanged: null };

function esc(value) {
  return String(value).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
}

function pad2(n) {
  return String(n).padStart(2, "0");
}

// "Wed, Dec 23, 23:30 UTC"
function fmtUtc(ms) {
  const d = new Date(ms);
  return `${DAYS[d.getUTCDay()]}, ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())} UTC`;
}

// "Mon, Dec 21"
function fmtUtcDay(ms) {
  const d = new Date(ms);
  return `${DAYS[d.getUTCDay()]}, ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

// "Dec 27 – Jan 2" for a start..end range (last day is end - 1 day, UTC).
function fmtRange(week) {
  const first = new Date(week.start);
  const last = new Date(week.end - 86400000);
  return `${MONTHS[first.getUTCMonth()]} ${first.getUTCDate()} – ${MONTHS[last.getUTCMonth()]} ${last.getUTCDate()}`;
}

function bridgeEndpoint(url) {
  const text = String(url || "").trim();
  if (/\/reminders\/?$/.test(text)) return text;
  return `${text.replace(/\/+$/, "")}/reminders`;
}

// Reminder card window: Sunday 00:00 UTC of the current week to next Sunday 00:00 UTC.
// The Admin card shows today and the next 6 days (Sunday to Saturday UTC).
function reminderWindow() {
  const d = new Date();
  const dayStart = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  const start = dayStart - d.getUTCDay() * DAY_MS;
  return { start, end: start + 7 * DAY_MS };
}

// The window covers two game weeks (Monday to Sunday UTC): Sunday of the first week
// and Monday to Saturday of the next week. Each calendar event keeps its own game week.
function windowWeeks() {
  const { start, end } = reminderWindow();
  const events = loadEvents();
  const firstStart = weekStartUtc(start);
  const secondStart = firstStart + WEEK_MS;
  const first = getWeek(firstStart, events, effectiveWeekly(weekIndex(firstStart)));
  const second = getWeek(secondStart, events, effectiveWeekly(weekIndex(secondStart)));
  const inWindow = (ev, d) => {
    if (ev.offsetMinutes == null) return d.utcReset >= start && d.utcReset < end;
    const t = d.utcReset + ev.offsetMinutes * 60000;
    return t >= start && t < end;
  };
  const days = [...first.days, ...second.days]
    .map((d) => ({ ...d, events: d.events.filter((ev) => inWindow(ev, d)) }))
    .filter((d) => d.events.length);
  const merged = { start, end, days, mode: first.mode, resetMode: first.resetMode, wwName: first.wwName };
  return { merged, first, second };
}

// Game week that holds the row's time (for the ACE/Off mode and one-week changes).
function rowGameWeek(row) {
  const t = row.calMs ?? row.botMs;
  const start = weekStartUtc(t);
  return { week: getWeek(start, loadEvents(), effectiveWeekly(weekIndex(start))), wi: weekIndex(start) };
}

function rowLabel(row, week) {
  if (row.calMs != null) return row.name;
  if (row.kind === "ww" && row.name && row.name !== "ww") return row.name;
  if (row.kind === "ww") return week.wwName;
  return KIND_LABEL[row.kind] || row.name || "Unknown reminder";
}

function statusText(row, week) {
  switch (row.state) {
    case "matched":
      return `<span class="rem-state ok">Match</span> rule #${row.ruleNumber}${row.ruleStatus === "paused" ? " (paused)" : ""}`;
    case "skipped":
      return `<span class="rem-state skip">Skipped</span> rule #${row.ruleNumber} is skipped for this date`;
    case "time-differs":
      return `<span class="rem-state diff">Time differs</span> calendar ${esc(fmtUtc(row.calMs))} · rule #${row.ruleNumber} ${esc(fmtUtc(row.botMs))}`;
    case "missing":
      return `<span class="rem-state bad">Missing reminder</span> no bot rule at this time`;
    case "extra":
      return `<span class="rem-state extra">Extra reminder</span> rule #${row.ruleNumber}${row.ruleStatus === "paused" ? " (paused)" : ""} has no calendar event`;
    case "no-reminder":
      return `<span class="rem-state skip">No reminder</span> no bot reminder for this event`;
    default:
      return "";
  }
}

function actionsHtml(row, week) {
  const label = rowLabel(row, week);
  const canAdd = row.botMs != null && ["hm", "sonic", "doa", "dr", "ww"].includes(row.kind);
  const canRemove = row.calMs != null && ["hm", "sonic", "doa", "dr", "ww", "party"].includes(row.kind);
  const showAdd = canAdd && (row.state === "extra" || row.state === "time-differs");
  const showRemove =
    canRemove && ["missing", "time-differs", "skipped", "no-reminder"].includes(row.state);
  if (!showAdd && !showRemove) return "";

  const pendingAction =
    state.pending && state.pending.key === row.key ? state.pending.action : null;
  const prompt = (action, text) => {
    if (pendingAction !== action) return "";
    return `<div class="rem-prompt">
      <span class="small">${esc(text)}</span>
      <button type="button" data-rem-choice="week" data-rem-key="${esc(row.key)}" data-rem-action="${action}">This week only</button>
      <button type="button" data-rem-choice="future" data-rem-key="${esc(row.key)}" data-rem-action="${action}">All future weeks</button>
      <button type="button" data-rem-choice="cancel" data-rem-key="${esc(row.key)}">Cancel</button>
    </div>`;
  };

  const buttons = [];
  if (showAdd) {
    buttons.push(
      `<button type="button" data-rem-act="add" data-rem-key="${esc(row.key)}">Add ${esc(label)} to calendar</button>`,
    );
  }
  if (showRemove) {
    buttons.push(
      `<button type="button" data-rem-act="remove" data-rem-key="${esc(row.key)}">Remove ${esc(label)} from calendar</button>`,
    );
  }
  return `<div class="rem-actions">${buttons.join("")}
    ${prompt("add", "Add this event to the calendar for:")}
    ${prompt("remove", "Remove this event from the calendar for:")}
  </div>`;
}

function reminderCardHtml() {
  const { merged, first, second } = windowWeeks();
  const settingsNote =
    "The bridge is read-only.";
  const msg = state.message
    ? `<div class="banner ${state.messageKind === "err" ? "warn" : "ok"}">${esc(state.message)}</div>`
    : "";

  let body = "";
  if (state.error) {
    body += `<div class="banner warn">${esc(state.error)}</div>`;
  } else if (state.loading) {
    body += `<p class="muted">Loading reminders from the bridge…</p>`;
  } else if (!state.rules) {
    body += `<p class="muted">${state.url && state.token ? "Press Refresh to load the bot reminders." : "The bridge link and token are not set in js/bridge-config.js."}</p>`;
  } else {
    const { rows } = compareWeek(merged, state.rules);
    const count = (s) => rows.filter((r) => r.state === s).length;
    const summary = [
      `${count("matched")} match`,
      `${count("time-differs")} time differs`,
      `${count("missing")} missing`,
      `${count("extra")} extra`,
      `${count("skipped")} skipped`,
      `${count("no-reminder")} no reminder`,
    ].join(" · ");
    const fetched = state.fetchedAt
      ? `<span class="muted small">Loaded ${esc(new Date(state.fetchedAt).toLocaleTimeString())} from the bot</span>`
      : "";
    body += `
      <p class="muted small">${esc(fmtRange(merged))} (UTC, Sunday to Saturday) · ${esc(first.mode)} week (${esc(fmtRange(first))}), ${esc(second.mode)} week (${esc(fmtRange(second))}) · ${esc(summary)} · ${fetched}</p>
      ${
        rows.length
          ? `<div class="table-wrap"><table class="cal rem-table">
              <thead><tr><th>Time (UTC)</th><th>Event</th><th>Reminder check</th><th></th></tr></thead>
              <tbody>${rows
                .map(
                  (row) => {
                    const rw = rowGameWeek(row).week;
                    return `<tr class="rem-row rem-${row.state}">
                    <td>${esc(fmtUtc(row.calMs ?? row.botMs))}</td>
                    <td>${esc(rowLabel(row, rw))}</td>
                    <td>${statusText(row, rw)}</td>
                    <td>${actionsHtml(row, rw)}</td>
                  </tr>`;
                  },
                )
                .join("")}</tbody>
            </table></div>`
          : `<p class="muted">No calendar events in these days need a reminder check.</p>`
      }
    `;
  }

  return `<section class="card" id="reminder-card">
    <div class="card-head">
      <h2>Discord reminders</h2>
      <div class="view-controls">
        <button type="button" id="bridge-refresh-btn"${state.loading ? " disabled" : ""}>Refresh</button>
      </div>
    </div>
    <p class="muted small">Compare today and the next 6 days (Sunday to Saturday UTC) of the calendar table with the igel_reminder bot reminders in #event-roll-call. The bot list is the master for reminders. Special events are not checked. ${esc(settingsNote)}</p>
    ${msg}
    ${body}
  </section>`;
}

function rerenderCard() {
  const el = document.getElementById("reminder-card");
  if (!el) return false;
  const wrap = document.createElement("div");
  wrap.innerHTML = reminderCardHtml();
  const next = wrap.firstElementChild;
  el.replaceWith(next);
  bindCard(next);
  return true;
}

function settingsReady() {
  return !!(state.url && state.token);
}

async function loadReminders() {
  if (!settingsReady()) {
    state.error = "The bridge link and token are not set in js/bridge-config.js.";
    rerenderCard();
    return;
  }
  state.loading = true;
  state.error = "";
  state.pending = null;
  rerenderCard();
  const { start, end } = reminderWindow();
  try {
    const target = new URL(bridgeEndpoint(state.url));
    target.searchParams.set("from", String(Math.floor(start / 1000)));
    target.searchParams.set("to", String(Math.floor(end / 1000)));
    const res = await fetch(target.toString(), {
      headers: { Authorization: `Bearer ${state.token}`, Accept: "application/json" },
      cache: "no-store",
    });
    if (res.status === 401) throw new Error("the bridge refused the token");
    if (!res.ok) throw new Error(`the bridge answered with HTTP ${res.status}`);
    const data = await res.json();
    if (!data || !Array.isArray(data.rules)) throw new Error("the bridge answer is not valid");
    state.rules = data.rules;
    state.fetchedAt = Date.now();
  } catch (err) {
    state.rules = null;
    state.error = `Could not load reminders: ${err.message}. Check the link, the bot PC and Tailscale.`;
  }
  state.loading = false;
  rerenderCard();
}

function findRow(key) {
  if (!state.rules) return null;
  const { merged } = windowWeeks();
  return compareWeek(merged, state.rules).rows.find((r) => r.key === key) || null;
}

async function applyChoice(key, action, choice) {
  state.pending = null;
  const row = findRow(key);
  if (!row) return;
  const { week, wi } = rowGameWeek(row);
  const isAdd = action === "add";
  if (isAdd && !["hm", "sonic", "doa", "dr", "ww"].includes(row.kind)) {
    state.message = "This reminder has no known event type in the keyword map. Add it to the calendar by hand.";
    state.messageKind = "err";
    rerenderCard();
    return;
  }
  const opts = {
    mode: week.mode,
    resetMode: week.resetMode,
    weekStart: week.start,
    instant: isAdd ? row.botMs : row.calMs,
    kind: row.kind,
  };
  const base = choice === "week" ? effectiveWeekly(wi) : loadWeekly();
  const result = isAdd ? addToWeekly(base, opts) : removeFromWeekly(base, opts);
  if (result.error) {
    state.message = result.error;
    state.messageKind = "err";
    rerenderCard();
    return;
  }
  const label = rowLabel(row, week);
  const when = opts.instant == null ? "" : isAdd ? ` at ${fmtUtc(opts.instant)}` : ` (${fmtUtc(opts.instant)})`;
  try {
    if (choice === "week") {
      await saveWeekOverride(wi, result.weekly);
      state.message = `${isAdd ? "Added" : "Removed"} ${label}${when} for this week only. Saved for everyone; the site updates in about 1 minute.`;
    } else {
      await saveWeekly(result.weekly);
      state.message = `${isAdd ? "Added" : "Removed"} ${label}${when} in the Weekly events template (all future weeks with this preset). Saved for everyone; the site updates in about 1 minute.`;
      if (handlers.onBaseWeeklyChanged) handlers.onBaseWeeklyChanged();
    }
    state.messageKind = "ok";
  } catch (err) {
    state.message = `Could not save: ${err.message}`;
    state.messageKind = "err";
  }
  rerenderCard();
}

function bindCard(el) {
  if (!el) return;
  el.querySelector("#bridge-refresh-btn").addEventListener("click", () => loadReminders());
  el.querySelectorAll("[data-rem-act]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.pending = { key: btn.dataset.remKey, action: btn.dataset.remAct };
      state.message = "";
      rerenderCard();
    });
  });
  el.querySelectorAll("[data-rem-choice]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const choice = btn.dataset.remChoice;
      if (choice === "cancel") {
        state.pending = null;
        rerenderCard();
        return;
      }
      applyChoice(btn.dataset.remKey, btn.dataset.remAction, choice);

    });
  });
}

export function initReminderCard() {
  state.url = BRIDGE_CONFIG.url || "";
  state.token = BRIDGE_CONFIG.token || "";
}

export function reminderCardHtmlPublic() {
  return reminderCardHtml();
}

export function bindReminderCard(onBaseWeeklyChanged) {
  handlers.onBaseWeeklyChanged = onBaseWeeklyChanged || null;
  const el = document.getElementById("reminder-card");
  bindCard(el);
  if (el && settingsReady() && state.rules === null && !state.loading && !state.error) {
    loadReminders();
  }
}
