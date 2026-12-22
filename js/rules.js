// Rules engine: turns a date into the game week, day lines, and weekly status.
// All game weeks start Monday 00:00 UTC. Day labels use U.S. Eastern Time, like the sheet.

import {
  REFERENCE_DATE_UTC,
  GAME_EPOCH_UTC,
  DAY_MS,
  WEEK_MS,
  WEEKLY_DEFAULT,
  SHOWDOWN_NOTES,
  EVENT_LISTS,
  SPECIAL_EVENTS,
} from "./data.js?v=27";

const UTC_WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const etFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "numeric",
  day: "numeric",
  weekday: "short",
  hour: "numeric",
  minute: "numeric",
  hourCycle: "h23",
});

function mod(n, m) {
  return ((n % m) + m) % m;
}

// U.S. Eastern Time wall clock for a UTC instant.
export function etDate(utcMs) {
  const parts = {};
  for (const p of etFormatter.formatToParts(new Date(utcMs))) parts[p.type] = p.value;
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    weekday: parts.weekday,
    hour: Number(parts.hour),
    minute: Number(parts.minute),
  };
}

// n-th Sunday of a month (month 0-based) as a UTC midnight timestamp.
function nthSundayUtc(year, month, n) {
  const first = new Date(Date.UTC(year, month, 1));
  const day = 1 + ((7 - first.getUTCDay()) % 7) + 7 * (n - 1);
  return Date.UTC(year, month, day);
}

// U.S. DST: 2nd Sunday of March 02:00 ET to 1st Sunday of November 02:00 ET.
export function usDstStatus(utcMs) {
  const year = new Date(utcMs).getUTCFullYear();
  const start = nthSundayUtc(year, 2, 2) + 7 * 3600000; // 07:00 UTC
  const end = nthSundayUtc(year, 10, 1) + 6 * 3600000; // 06:00 UTC
  return utcMs >= start && utcMs < end ? "DST" : "Standard";
}

// Monday 00:00 UTC of the game week that holds the instant.
export function weekStartUtc(utcMs) {
  const d = new Date(utcMs);
  const daysSinceMonday = (d.getUTCDay() + 6) % 7;
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - daysSinceMonday);
}

// Game week index, counted from the Monday after the reference date (Nov 25 2024).
export function weekIndex(weekStartMs) {
  return Math.floor((weekStartMs - GAME_EPOCH_UTC) / WEEK_MS);
}

// "+0:30", "-0:30", "+2:00" from an offset in minutes.
export function fmtOffset(minutes) {
  const sign = minutes < 0 ? "-" : "+";
  const abs = Math.abs(minutes);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return `${sign}${h}:${String(m).padStart(2, "0")}`;
}

// One preset day -> list of events. offsetMinutes is from reset; null = name only (Saturday).
function dayEvents(entry, ctx, dayIndex) {
  if (entry.hm == null && !entry.e1 && !entry.e2) {
    return dayIndex === 6 ? [{ offsetMinutes: null, name: ctx.saturdayName, kind: "saturday" }] : [];
  }
  const out = [];
  if (entry.hm != null) out.push({ offsetMinutes: entry.hm, name: ctx.names.hm, kind: "hm" });
  for (const slot of [entry.e1, entry.e2]) {
    if (!slot) continue;
    const offset = slot.offset;
    if (slot.type === "doa") {
      if (ctx.mode === "ACE") {
        out.push({ offsetMinutes: offset, name: ctx.names.doa, kind: "doa" });
        if (!slot.noParty) out.push({ offsetMinutes: offset + 30, name: ctx.names.party, kind: "party" });
      } else {
        out.push({ offsetMinutes: offset, name: ctx.names.dr, kind: "dr" });
      }
    } else if (slot.type === "sonic") {
      out.push({ offsetMinutes: offset, name: ctx.names.sonic, kind: "sonic" });
    } else if (slot.type === "ww") {
      out.push({ offsetMinutes: offset, name: ctx.wwName, kind: "ww" });
    } else {
      out.push({ offsetMinutes: offset, name: slot.name, kind: "custom" });
    }
  }
  return out;
}

function dayText(events) {
  return events
    .map((ev) => (ev.offsetMinutes == null ? ev.name : `Reset ${fmtOffset(ev.offsetMinutes)} ${ev.name}`))
    .join("\n");
}

// "Mon~Wed" for a 3-day event, "All week" for a 7-day event. Uses UTC days, like the sheet.
function eventRangeLabel(startsAt, endsAt, lengthDays) {
  if (lengthDays >= 7) return "All week";
  const first = UTC_WEEKDAYS[new Date(startsAt).getUTCDay()];
  const last = UTC_WEEKDAYS[new Date(endsAt - DAY_MS).getUTCDay()];
  return `${first}~${last}`;
}

function specialEventsForWeek(week, mode, weekStartMs, list) {
  return list
    .filter((ev) => {
      if (ev.paused) return false;
      if (ev.mode !== "Any" && ev.mode !== mode) return false;
      if (ev.rotation) return mod(week, ev.rotation.cycle) === ev.rotation.residue;
      if (ev.fromWeek != null && week < ev.fromWeek) return false;
      if (ev.toWeek != null && week > ev.toWeek) return false;
      return true;
    })
    .map((ev) => {
      const startsAt = weekStartMs + (ev.offsetMinutes || 0) * 60000;
      const endsAt = startsAt + ev.lengthDays * DAY_MS;
      return {
        id: ev.id,
        name: ev.name,
        startsAt,
        endsAt,
        lengthDays: ev.lengthDays,
        rangeLabel: eventRangeLabel(startsAt, endsAt, ev.lengthDays),
        note: ev.note || "",
      };
    });
}

// Full data for the game week that contains utcMs.
// specialEventsList and weekly default to the built-in tables; the admin page can pass saved lists.
export function getWeek(utcMs, specialEventsList = SPECIAL_EVENTS, weekly = WEEKLY_DEFAULT) {
  const start = weekStartUtc(utcMs);
  const week = weekIndex(start);
  const mode = mod(week, 2) === 0 ? "ACE" : "Off";
  const resetMode = usDstStatus(start);
  const preset = weekly?.presets?.[resetMode]?.[mode] || WEEKLY_DEFAULT.presets[resetMode][mode];
  const names = weekly?.names || WEEKLY_DEFAULT.names;
  const wwIdx = mod(week, 3);
  const wwName = names.ww[wwIdx];
  const showdown = names.showdown[wwIdx];
  const ctx = { mode, wwName, names, saturdayName: names.saturday[mode] };

  const days = [];
  for (let i = 0; i < 7; i++) {
    const utcReset = start + i * DAY_MS;
    const et = etDate(utcReset);
    const label = `${et.weekday}. (${et.month}/${et.day})`;
    const events = dayEvents(preset[i], ctx, i);
    const text = dayText(events);
    days.push({ index: i, utcReset, et, label, events, text, line: `${label} ${text}` });
  }

  const specialEvents = specialEventsForWeek(week, mode, start, specialEventsList);
  const first = days[0].et;
  const last = days[6].et;
  const pad = (n) => String(n).padStart(2, "0");
  const mailRange = `${pad(first.month)}-${pad(first.day)} thru ${pad(last.month)}-${pad(last.day)}`;

  return {
    week,
    start,
    end: start + WEEK_MS,
    mode,
    resetMode,
    rss: names.rss[mod(week, 4)],
    showdown,
    showdownNote: wwIdx === 0 ? SHOWDOWN_NOTES.ShowDown : "",
    wwName,
    days,
    specialEvents,
    eventList: EVENT_LISTS[mode],
    mailTitle: `LFG Event Schedule ${mailRange}`,
  };
}

// Plain text for Copy Schedule, in the same order as the sheet formula:
// title, day blocks (label + reset lines), Special Events of the Week, notes, then RSS.
export function buildScheduleCopy(week, status = getStatus(week.start)) {
  const lines = [week.mailTitle, ""];
  week.days.forEach((d, i) => {
    if (i > 0) lines.push("");
    lines.push(d.label);
    if (d.text) lines.push(d.text);
  });
  lines.push("", "Special Events of the Week");
  for (const ev of week.specialEvents) {
    if (ev.lengthDays >= 7) {
      lines.push(`~${ev.name}${ev.note ? `-${ev.note}` : ""}`);
    } else {
      lines.push(`~${ev.name}  ${ev.rangeLabel}`);
    }
  }
  if (week.showdownNote) lines.push("", week.showdownNote);
  if (status.diamondShop === "SV Diamond Shop") {
    lines.push("", "Super Value Diamond Shop this weekend. Remember to save your diamonds for that");
  }
  lines.push("", `Alliance RSS: ${week.rss}`);
  return lines.join("\n");
}

// Plain text for Copy Game Events, matching the sheet formula N2 + ":" + N4:N10.
export function buildGameEventsCopy(week) {
  return [`${week.eventList.title}:`, ...week.eventList.days].join("\n");
}

// Day-based status cells AA2 (Prison Trial) and AA3 (SV Diamond Shop), using ET dates.
export function getStatus(utcMs = Date.now()) {
  const week = getWeek(utcMs);
  const et = etDate(utcMs);
  const etDay = Date.UTC(et.year, et.month - 1, et.day);
  const daysSinceRef = Math.round((etDay - REFERENCE_DATE_UTC) / DAY_MS);
  const prisonTrial = mod(daysSinceRef, 3) === 0;
  const r = mod(daysSinceRef - 7, 28);
  const diamondShop = r <= 6 ? "SV Diamond Shop" : `${4 - Math.floor(r / 7)} week(s) to\nSV Diamond Shop`;
  return { week, prisonTrial, diamondShop };
}
