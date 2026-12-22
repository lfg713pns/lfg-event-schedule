import { getWeek, getStatus, fmtOffset } from "./rules.js?v=18";
import { DAY_MS, WEEK_MS } from "./data.js?v=18";
import { loadEvents, loadWeekly } from "./store.js?v=18";

const app = document.getElementById("app");

// Timezones for the dropdown.
const ZONES = [
  { id: "America/New_York", label: "ET (New York)" },
  { id: "America/Chicago", label: "CT (Chicago)" },
  { id: "America/Denver", label: "MT (Denver)" },
  { id: "America/Los_Angeles", label: "PT (Los Angeles)" },
  { id: "UTC", label: "UTC" },
  { id: "Europe/London", label: "UK (London)" },
  { id: "Europe/Berlin", label: "CET (Berlin)" },
  { id: "Asia/Kolkata", label: "IST (India)" },
  { id: "Asia/Singapore", label: "SGT (Singapore)" },
  { id: "Asia/Tokyo", label: "JST (Tokyo)" },
  { id: "Australia/Sydney", label: "AEST (Sydney)" },
  { id: "Pacific/Auckland", label: "NZ (Auckland)" },
];

const ZONE_SHORT = {
  "America/New_York": "ET",
  "America/Chicago": "CT",
  "America/Denver": "MT",
  "America/Los_Angeles": "PT",
  UTC: "UTC",
  "Europe/London": "UK",
  "Europe/Berlin": "CET",
  "Asia/Kolkata": "IST",
  "Asia/Singapore": "SGT",
  "Asia/Tokyo": "JST",
  "Australia/Sydney": "AEST",
  "Pacific/Auckland": "NZ",
};

const myZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

// view: "local" (my time) or "zone" (picked timezone). detailed: first column shows full date-times.
const state = { anchor: Date.now(), view: "local", zone: ZONES[0].id, detailed: false, copied: false };

const pad = (n) => String(n).padStart(2, "0");

function esc(value) {
  return String(value).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
}

function shortZone(id) {
  return ZONE_SHORT[id] || id;
}

const partsIn = (ms, zone, opts) => {
  const out = {};
  for (const p of new Intl.DateTimeFormat("en-US", { timeZone: zone, ...opts }).formatToParts(new Date(ms))) out[p.type] = p.value;
  return out;
};

// UTC date (ms at 00:00 UTC) of the local calendar date in a timezone.
function localDateMs(ms, zone) {
  const p = partsIn(ms, zone, { year: "numeric", month: "2-digit", day: "2-digit" });
  return Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day));
}

// Day label of a local date (UTC midnight of that date), e.g. "Sun. (12/20)".
function dayLabel(localMs) {
  const d = new Date(localMs);
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  return `${days[d.getUTCDay()]}. (${d.getUTCMonth() + 1}/${d.getUTCDate()})`;
}

function fmtUtc(ms, withTime = false) {
  const d = new Date(ms);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  let s = `${days[d.getUTCDay()]}, ${months[d.getUTCMonth()]} ${d.getUTCDate()}`;
  if (withTime) s += `, ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`;
  return s;
}

// Clock time in a timezone, e.g. "7:30 PM".
function fmtClock(ms, zone) {
  return new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "numeric", minute: "2-digit", hour12: true }).format(new Date(ms));
}

// Detailed line like the sheet "UTC times" column, e.g. "Dec 21 Mon, 12:30 AM".
function fmtDetail(ms, zone) {
  const p = partsIn(ms, zone, { month: "short", day: "numeric", weekday: "short", hour: "numeric", minute: "2-digit", hour12: true });
  return `${p.month} ${p.day} ${p.weekday}, ${pad(Number(p.hour))}:${p.minute} ${p.dayPeriod}`;
}

// "Dec 27" for a local date.
function fmtLocalDate(localMs) {
  const d = new Date(localMs);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${months[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

// Text for a group of events: row label, then one line per event.
function eventText(e, row, zone) {
  if (e.named) return e.name;
  return `${fmtClock(e.instant, zone)} ${e.name}`;
}

// Detailed column: UTC date-time of each event, like the sheet "UTC times" column.
// This column always uses UTC, whatever timezone is selected for the other columns.
function detailText(e, row) {
  if (e.named) return `${fmtLocalDate(row.utcResetMs)}. 10:00 AM~${fmtLocalDate(row.utcResetMs + DAY_MS)}. 10:00 AM ${e.name}`;
  return `${fmtDetail(e.instant, "UTC")} - ${e.name}`;
}

// Active timezone for the current view.
function activeZone() {
  return state.view === "local" ? myZone : state.zone;
}

function zoneLabel(id) {
  if (id === myZone) return `my time (${shortZone(myZone)})`;
  const found = ZONES.find((z) => z.id === id);
  return found ? found.label : id;
}

// Rows are the 7 local dates of the week in the zone.
// Each event goes to the row of its local date. The name-only Saturday event stays on the last row.
function buildRows(week, zone) {
  const startLocal = localDateMs(week.start, zone);
  const rows = Array.from({ length: 7 }, (_, i) => {
    const localMs = startLocal + i * DAY_MS;
    // UTC date of the game-day reset for this row (used by the detailed UTC column).
    return { localMs, utcResetMs: week.start + i * DAY_MS, label: dayLabel(localMs), entries: [] };
  });
  for (const d of week.days) {
    for (const ev of d.events) {
      if (ev.offsetMinutes == null) {
        rows[6].entries.push({ name: ev.name, named: true });
        continue;
      }
      const instant = d.utcReset + ev.offsetMinutes * 60000;
      let idx = Math.round((localDateMs(instant, zone) - startLocal) / DAY_MS);
      if (idx < 0 || idx > 6) idx = d.index;
      rows[idx].entries.push({ name: ev.name, offsetMinutes: ev.offsetMinutes, instant });
    }
  }
  return rows;
}

function specialWhen(ev, zone) {
  if (zone === "UTC") return `${fmtUtc(ev.startsAt, true)} → ${fmtUtc(ev.endsAt, true)}`;
  const p = (ms) => {
    const x = partsIn(ms, zone, { weekday: "short", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    return `${x.weekday}, ${x.month}/${x.day}, ${x.hour}:${x.minute}`;
  };
  return `${p(ev.startsAt)} → ${p(ev.endsAt)}`;
}

function copyText(week, zone) {
  const rows = buildRows(week, zone);
  const lines = [
    `LFG Event Schedule — Week ${week.week} (${week.mode} week)`,
    `${week.rss} RSS · ${week.showdown} · ${week.wwName}`,
    `Times and day labels use ${zoneLabel(zone)}.`,
    "",
  ];
  for (const r of rows) {
    lines.push(r.label);
    for (const e of r.entries) lines.push(`  ${eventText(e, r, zone)}`);
  }
  if (week.specialEvents.length) {
    lines.push("", `Special Events: ${week.specialEvents.map((ev) => ev.name).join(", ")}`);
    for (const ev of week.specialEvents) {
      if (ev.note) lines.push(`  ${ev.name}: ${ev.note}`);
    }
  }
  if (week.showdownNote) lines.push("", week.showdownNote);
  lines.push("", `${week.eventList.title}:`);
  for (const day of week.eventList.days) lines.push(day);
  return lines.join("\n");
}

async function copySchedule(text) {
  try {
    await navigator.clipboard.writeText(text);
    state.copied = true;
    render();
    setTimeout(() => {
      state.copied = false;
      render();
    }, 1500);
  } catch (err) {
    console.error("Copy failed", err);
  }
}

function render() {
  const week = getWeek(state.anchor, loadEvents(), loadWeekly());
  const weekStatus = getStatus(week.start);
  const nowMs = Date.now();
  const zone = activeZone();
  const rows = buildRows(week, zone);

  // Game day (UTC based) that holds "now", for the events column.
  const inThisWeek = nowMs >= week.start && nowMs < week.end;
  const gameTodayIdx = inThisWeek ? Math.floor((nowMs - week.start) / DAY_MS) : -1;

  // Row whose local date in the chosen zone is today, for the offsets and time columns.
  const localDiff = Math.round((localDateMs(nowMs, zone) - rows[0].localMs) / DAY_MS);
  const localTodayIdx = localDiff >= 0 && localDiff <= 6 ? localDiff : -1;

  const lastReset = week.end - DAY_MS;
  const rangeTitle = `${fmtUtc(week.start)} – ${fmtUtc(lastReset)}, ${new Date(lastReset).getUTCFullYear()} (UTC week)`;

  const colCount = 4;

  const dayRows = rows
    .map((r, i) => {
      const offsetLines = state.detailed
        ? r.entries.map((e) => detailText(e, r))
        : r.entries.map((e) => (e.named ? e.name : `Reset ${fmtOffset(e.offsetMinutes)} ${e.name}`));

      const timeLines = r.entries
        .map((e) => eventText(e, r, zone))
        .map((line) => {
          const m = /^(\d{1,2}:\d{2} [AP]M) (.*)$/.exec(line);
          if (m) return `<div class="tline"><span class="ttime">${esc(m[1])}</span> ${esc(m[2])}</div>`;
          return `<div class="tline">${esc(line)}</div>`;
        })
        .join("");

      const localHl = i === localTodayIdx ? " hl-local" : "";
      const gameHl = i === gameTodayIdx ? " hl-game" : "";

      const statusCell =
        i === 0
          ? `<td class="status-col" rowspan="3">
              <div class="status-strong">${esc(week.showdown)}</div>
              <div class="muted small">${esc(weekStatus.diamondShop).replace(/\n/g, "<br>")}</div>
            </td>`
          : "";

      return `<tr class="day-row">
        <td class="offset-col${localHl}">${offsetLines.map((l) => `<div>${esc(l)}</div>`).join("")}</td>
        <td class="events-col${gameHl}"><div>${esc(week.eventList.days[i]).replace(/\n/g, "<br>")}</div></td>
        <td class="time-col${localHl}">
          <div class="tlabel">${esc(r.label)}</div>
          ${timeLines}
        </td>
        ${statusCell}
      </tr>`;
    })
    .join("");

  const specialNames = week.specialEvents.length ? week.specialEvents.map((ev) => ev.name).join(", ") : "None";

  const offsetHeader = state.detailed
    ? `<th class="offset-col">UTC — detailed times</th>`
    : `<th class="offset-col">Offsets from reset</th>`;
  const timeHeader = `<th class="time-col">${esc(shortZone(zone))} — reset ${esc(fmtClock(week.start, zone))}</th>`;

  const specialHtml = week.specialEvents
    .map((ev) => {
      return `<li><strong>${esc(ev.name)}</strong> <span class="tag">${esc(ev.rangeLabel)}</span><div class="muted">${esc(
        specialWhen(ev, zone),
      )}</div></li>`;
    })
    .join("");

  const optionsHtml = ZONES.map(
    (z) => `<option value="${esc(z.id)}"${state.view === "zone" && state.zone === z.id ? " selected" : ""}>${esc(z.label)}</option>`,
  ).join("");

  app.innerHTML = `
    <header class="top">
      <div>
        <h1>LFG Event Schedule</h1>
        <p class="muted">Week ${week.week} · ${esc(rangeTitle)}</p>
      </div>
      <div class="header-actions">
        <a class="btn-link doa-link" href="doa.html">DOA Teams</a>
        <a class="btn-link doa-link" href="hive-map.html">Hive Map</a>
        <nav class="week-nav" aria-label="Week navigation">
          <button type="button" data-nav="-1">← Prev week</button>
          <button type="button" data-nav="0">This week</button>
          <button type="button" data-nav="1">Next week →</button>
        </nav>
      </div>
    </header>

    <section class="card">
      <div class="card-head">
        <h2>Week calendar</h2>
        <div class="view-controls" role="group" aria-label="Time view">
          <button type="button" data-view="local" class="${state.view === "local" ? "active" : ""}">My time</button>
          <button type="button" id="detail-btn" class="${state.detailed ? "active" : ""}">Detailed times</button>
          <select id="zone-select" aria-label="Pick a timezone" class="${state.view === "zone" ? "active" : ""}">
            <option value="">Pick a timezone…</option>
            ${optionsHtml}
          </select>
        </div>
      </div>
      <p class="muted small">Times and day labels use ${esc(zoneLabel(zone))}. The events column follows the game day (UTC Monday 00:00).</p>
      <p class="legend small">
        <span class="swatch hl-game"></span> Current game day (UTC)
        <span class="swatch hl-local"></span> Today in ${esc(shortZone(zone))}
      </p>
      <div class="table-wrap">
        <table class="cal">
          <thead>
            <tr>
              ${offsetHeader}
              <th class="events-col">${esc(week.eventList.title)}</th>
              ${timeHeader}
              <th class="status-col">Status</th>
            </tr>
          </thead>
          <tbody>${dayRows}</tbody>
          <tfoot>
            <tr class="meta-row">
              <th>RSS</th>
              <td colspan="${colCount - 1}">${esc(week.rss)}</td>
            </tr>
            <tr class="meta-row">
              <th>Special Events</th>
              <td colspan="${colCount - 1}">${esc(specialNames)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      <div class="copy-row">
        <button type="button" id="copy-btn">${state.copied ? "Copied!" : "Copy schedule"}</button>
      </div>
    </section>

    <section class="card">
      <h2>Special events</h2>
      <ul class="special">${specialHtml || '<li class="muted">No special events.</li>'}</ul>
    </section>

    <footer class="muted small">
      <p><a href="doa.html">DOA Teams</a> · <a href="admin.html">Admin page</a></p>
    </footer>
  `;

  app.querySelectorAll("[data-nav]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const step = Number(btn.dataset.nav);
      state.anchor = step === 0 ? Date.now() : week.start + step * WEEK_MS;
      state.copied = false;
      render();
    });
  });

  app.querySelectorAll("[data-view]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.view = btn.dataset.view;
      state.copied = false;
      render();
    });
  });

  const detailBtn = document.getElementById("detail-btn");
  detailBtn.addEventListener("click", () => {
    state.detailed = !state.detailed;
    state.copied = false;
    render();
    document.getElementById("detail-btn").focus();
  });

  const select = document.getElementById("zone-select");
  select.addEventListener("change", () => {
    if (!select.value) {
      state.view = "local";
    } else {
      state.view = "zone";
      state.zone = select.value;
    }
    state.copied = false;
    render();
    document.getElementById("zone-select").focus();
  });

  document.getElementById("copy-btn").addEventListener("click", () => copySchedule(copyText(week, zone)));

  if (state.copied) document.getElementById("copy-btn").focus();
}

render();
