// Discord reminder card logic: match bot reminders to calendar-table events.
// Pure functions only; the admin page does the fetching and saving.

import { DAY_MS } from "./data.js?v=28";

// Message text (keyword map, see PLAN.md) -> reminder kind.
// kinds: hm, sonic, doa, party, dr, ww, custom, saturday
export function classifyReminder(message) {
  const text = String(message || "")
    .replace(/<@[!&]?\d+>|<#\d+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (/\bHM in \{countdown\}/i.test(text)) return { kind: "hm" };
  if (/\bDR\+Party at \{time\}/i.test(text)) return { kind: "dr" };
  if (/\bSonic at \{time\}/i.test(text)) return { kind: "sonic" };
  if (/\bDOA in \{countdown\}/i.test(text)) return { kind: "doa", coversParty: true };
  const ww = /\b(Reservoir War|Alliance Clash|Tundra Tussel|Tundra) in \{countdown\}/i.exec(text);
  if (ww) {
    const raw = ww[1];
    const name = /^tundra$/i.test(raw) ? "Tundra Tussel" : raw;
    return { kind: "ww", name };
  }
  return null;
}

// Water Wars names include the keyword, e.g. "Tundra Tussel" contains "Tundra".
function wwNameMatches(keyword, calendarName) {
  const k = String(keyword || "").toLowerCase();
  const c = String(calendarName || "").toLowerCase();
  return k !== "" && (c === k || c.includes(k) || k.includes(c));
}

// Events in the calendar table for one week.
// Saturday events (Wasteland King, Valiant Conquest) and custom events are not checked.
// optional is true for events that normally have no reminder:
// Party after DOA, Friday Sonic after Water Wars.
// They are still listed in the card; the leader can remove them from the calendar or ignore them.
// A bot reminder for an optional event still matches it.
export function calendarReminderEvents(week) {
  const out = [];
  for (const d of week.days) {
    for (const ev of d.events) {
      if (ev.kind === "custom" || ev.kind === "saturday") continue;
      const instant = ev.offsetMinutes == null ? null : d.utcReset + ev.offsetMinutes * 60000;
      const optional = ev.kind === "party" || (ev.kind === "sonic" && d.index === 4);
      out.push({ instant, dayIndex: d.index, kind: ev.kind, name: ev.name, optional });
    }
  }
  return out;
}

// Compare one week of calendar events with the bot rules.
// rules: [{ number, message, status, events: [{ eventAt, skipped }] }] (eventAt = UTC seconds)
// Returns rows sorted by time, plus the no-reminder-needed events.
export function compareWeek(week, rules) {
  const start = week.start;
  const end = week.end;
  const calEvents = calendarReminderEvents(week);
  const botEvents = [];
  for (const rule of rules || []) {
    const info = classifyReminder(rule.message);
    for (const e of rule.events || []) {
      const ms = Number(e.eventAt) * 1000;
      if (!(ms >= start && ms < end)) continue;
      botEvents.push({
        rule,
        kind: info ? info.kind : null,
        wwKeyword: info && info.kind === "ww" ? info.name : null,
        ms,
        skipped: !!e.skipped,
        used: false,
      });
    }
  }

  const rows = [];
  for (const cal of calEvents) {
    let candidates = botEvents.filter(
      (b) =>
        !b.used &&
        b.kind === cal.kind &&
        (cal.kind !== "ww" || wwNameMatches(b.wwKeyword, cal.name)),
    );
    // Optional events match only the same UTC time, so a weekly Sonic reminder
    // on another day is not shown as "time differs" for the Friday Sonic.
    if (cal.optional) candidates = candidates.filter((b) => b.ms === cal.instant);
    const exact = candidates.find((b) => b.ms === cal.instant);
    if (exact) {
      exact.used = true;
      rows.push({
        key: `cal-${cal.instant}-${cal.kind}`,
        state: exact.skipped ? "skipped" : "matched",
        kind: cal.kind,
        name: cal.name,
        calMs: cal.instant,
        botMs: exact.ms,
        ruleNumber: exact.rule.number,
        ruleStatus: exact.rule.status,
        message: exact.rule.message,
      });
      continue;
    }
    if (candidates.length) {
      let nearest = candidates[0];
      for (const b of candidates) {
        if (Math.abs(b.ms - cal.instant) < Math.abs(nearest.ms - cal.instant)) nearest = b;
      }
      nearest.used = true;
      rows.push({
        key: `cal-${cal.instant}-${cal.kind}`,
        state: "time-differs",
        kind: cal.kind,
        name: cal.name,
        calMs: cal.instant,
        botMs: nearest.ms,
        ruleNumber: nearest.rule.number,
        ruleStatus: nearest.rule.status,
        message: nearest.rule.message,
      });
      continue;
    }
    rows.push({
      key: `cal-${cal.instant}-${cal.kind}`,
      state: cal.optional ? "no-reminder" : "missing",
      kind: cal.kind,
      name: cal.name,
      calMs: cal.instant,
      botMs: null,
      ruleNumber: null,
      ruleStatus: null,
      message: "",
    });
  }

  // Bot events that no calendar event matched.
  const matchedExtra = new Set();
  for (const b of botEvents) {
    if (b.used || matchedExtra.has(b)) continue;
    rows.push({
      key: `bot-${b.rule.number}-${b.ms}`,
      state: b.skipped ? "skipped" : "extra",
      kind: b.kind,
      name: b.kind === "ww" && b.wwKeyword ? b.wwKeyword : b.kind || "Unknown reminder",
      calMs: null,
      botMs: b.ms,
      ruleNumber: b.rule.number,
      ruleStatus: b.rule.status,
      message: b.rule.message,
    });
  }

  const order = (ms) => (ms == null ? Number.MAX_SAFE_INTEGER : ms);
  rows.sort((a, b) => order(a.botMs ?? a.calMs) - order(b.botMs ?? b.calMs) || a.name.localeCompare(b.name));

  return { rows };
}

// ---- Calendar edits for Add to calendar / Remove from calendar ----

function cloneWeekly(w) {
  return JSON.parse(JSON.stringify(w));
}

// Row (0 = Monday 00:00 UTC reset .. 6) and offset from reset for an instant.
// Late times (22:00 UTC or later) belong to the next reset row as a negative
// offset, the same way the sheet writes -0:30 (before the reset).
export function rowAndOffset(weekStartMs, instantMs) {
  const diff = instantMs - weekStartMs;
  let row = Math.floor(diff / DAY_MS);
  let offsetMinutes = Math.round((diff - row * DAY_MS) / 60000);
  if (offsetMinutes >= 1320 && row < 6) {
    row += 1;
    offsetMinutes -= 1440;
  }
  return { row, offsetMinutes };
}

function slotKind(slot, mode) {
  if (!slot) return null;
  if (slot.type === "doa") return mode === "ACE" ? "doa" : "dr";
  if (slot.type === "sonic") return "sonic";
  if (slot.type === "ww") return "ww";
  return "custom";
}

// Add the calendar event for `kind` at `instant`, or move it there if the row
// already has that kind. opts: { mode, resetMode, weekStart, instant, kind }.
export function addToWeekly(weekly, opts) {
  const { mode, resetMode, weekStart, instant, kind } = opts;
  const w = cloneWeekly(weekly);
  const rows = w.presets?.[resetMode]?.[mode];
  if (!rows) return { error: "Weekly events data is missing." };
  const { row, offsetMinutes } = rowAndOffset(weekStart, instant);
  if (row < 0 || row > 6) return { error: "That time is outside the week." };
  const r = rows[row];
  if (kind === "hm") {
    r.hm = offsetMinutes;
    return { weekly: w };
  }
  if (!["sonic", "doa", "dr", "ww"].includes(kind)) {
    return { error: `Cannot add this event type to the weekly template.` };
  }
  const slotType = kind === "sonic" ? "sonic" : kind === "ww" ? "ww" : "doa";
  for (const key of ["e1", "e2"]) {
    if (slotKind(r[key], mode) === kind) {
      r[key] = { type: slotType, offset: offsetMinutes };
      return { weekly: w };
    }
  }
  for (const key of ["e1", "e2"]) {
    if (!r[key]) {
      r[key] = { type: slotType, offset: offsetMinutes };
      return { weekly: w };
    }
  }
  return { error: "Both event slots on that day are full. Edit the Weekly events below." };
}

// Remove the calendar event for `kind` at `instant`.
export function removeFromWeekly(weekly, opts) {
  const { mode, resetMode, weekStart, instant, kind } = opts;
  const w = cloneWeekly(weekly);
  const rows = w.presets?.[resetMode]?.[mode];
  if (!rows) return { error: "Weekly events data is missing." };
  const { row, offsetMinutes } = rowAndOffset(weekStart, instant);
  if (row < 0 || row > 6) return { error: "That time is outside the week." };
  const r = rows[row];
  if (kind === "hm") {
    if (r.hm !== offsetMinutes) return { error: "No HM at that time in the weekly template." };
    r.hm = null;
    return { weekly: w };
  }
  if (kind === "party") {
    if (mode !== "ACE") return { error: "No Party in an Off week." };
    for (const key of ["e1", "e2"]) {
      const slot = r[key];
      if (slot && slot.type === "doa" && !slot.noParty && slot.offset + 30 === offsetMinutes) {
        slot.noParty = true;
        return { weekly: w };
      }
    }
    return { error: "No matching Party at that time in the weekly template." };
  }
  for (const key of ["e1", "e2"]) {
    const slot = r[key];
    if (slot && slotKind(slot, mode) === kind && slot.offset === offsetMinutes) {
      r[key] = null;
      return { weekly: w };
    }
  }
  return { error: "No matching event at that time in the weekly template." };
}
