// Admin page: edit the special-event table, weekly events and DOA Teams.
// Changes save to the repo file data.json through the GitHub API, so every device sees them.

import { getWeek, fmtOffset, weekIndex, weekStartUtc } from "./rules.js?v=32";
import { GAME_EPOCH_UTC, WEEK_MS } from "./data.js?v=32";
import {
  initStore,
  loadEvents,
  saveEvents,
  defaultEventsList as defaultEvents,
  loadTeams,
  saveTeams,
  loadWeekly,
  saveWeekly,
  effectiveWeekly,
  loadGitHubToken,
  saveGitHubToken,
  clearGitHubToken,
  verifyGitHubToken,
} from "./store.js?v=32";
import { validateTeams, normalizeTeams, moveName } from "./doa.js?v=32";
import { initReminderCard, reminderCardHtmlPublic, bindReminderCard } from "./reminder-card.js?v=32";

const app = document.getElementById("app");
const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const ET_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const PRESET_KEYS = ["Standard|ACE", "Standard|Off", "DST|ACE", "DST|Off"];
const pad2 = (n) => String(n).padStart(2, "0");

let githubLogin = "";
let githubError = "";
let saving = false;

await initStore();
let events = loadEvents();
let teams = loadTeams();
let weekly = toAdminWeekly(loadWeekly());
let weeklyKey = "Standard|ACE";
let temp = []; // scratch list for moving names around. Not saved.
let drag = null; // { fromKey, fromMember } while a member is being dragged
let message = "";
let messageKind = "ok";

function esc(value) {
  return String(value).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
}

function startFields(offsetMinutes) {
  const total = Math.max(0, offsetMinutes || 0);
  const day = Math.min(6, Math.floor(total / 1440));
  const rem = total % 1440;
  return { day, time: `${pad2(Math.floor(rem / 60))}:${pad2(rem % 60)}` };
}

function mod(n, m) {
  return ((n % m) + m) % m;
}

// Week number -> date input value (the Monday of that week, UTC).
function weekDateInput(week) {
  if (week == null) return "";
  const d = new Date(GAME_EPOCH_UTC + week * WEEK_MS);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

// Date input value (YYYY-MM-DD) -> week number of the week that holds that date.
function weekFromDateInput(text) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(text || "").trim());
  if (!m) return null;
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Math.floor((ms - GAME_EPOCH_UTC) / WEEK_MS);
}

// Show a date (the Monday of a matching week) for a rotation pattern.
function rotationAnchorDate(cycle, residue) {
  const current = getWeek(Date.now()).week;
  return weekDateInput(current + mod(residue - current, cycle));
}

function options(list, selected) {
  return list
    .map((item) => `<option value="${esc(item.value)}"${item.value === selected ? " selected" : ""}>${esc(item.label)}</option>`)
    .join("");
}

function eventCard(ev, idx) {
  const { day, time } = startFields(ev.offsetMinutes);
  const mode = ev.mode || "Any";
  const cycle = ev.rotation ? ev.rotation.cycle : "";
  const anchorDate = ev.rotation && cycle ? rotationAnchorDate(cycle, ev.rotation.residue) : "";
  const daySelect = DAY_NAMES.map(
    (label, i) => `<option value="${i}"${i === day ? " selected" : ""}>${label}</option>`,
  ).join("");
  const modeSelect = options(
    [
      { value: "ACE", label: "ACE week" },
      { value: "Off", label: "Off week" },
      { value: "Any", label: "Every week" },
    ],
    mode,
  );
  return `<section class="ev-card" data-id="${esc(ev.id || "")}" data-idx="${idx}">
    <header class="ev-head">
      <strong>${esc(ev.name || "New event")}</strong>
      <button type="button" class="danger" data-del="${idx}">Delete</button>
    </header>
    <div class="ev-grid">
      <label>Event name
        <input type="text" data-f="name" value="${esc(ev.name || "")}" />
      </label>
      <label>Week type
        <select data-f="mode">${modeSelect}</select>
      </label>
      <label>Start day (UTC)
        <select data-f="day">${daySelect}</select>
      </label>
      <label>Start time (UTC)
        <input type="time" data-f="time" value="${esc(time)}" />
      </label>
      <label>Length in days
        <input type="number" data-f="len" min="1" max="7" step="1" value="${esc(ev.lengthDays ?? 3)}" />
      </label>
      <label class="check">
        <input type="checkbox" data-f="paused"${ev.paused ? " checked" : ""} /> Paused (hidden on schedule)
      </label>
      <label>Repeat every N weeks <span class="muted small">(blank = every week)</span>
        <input type="number" data-f="cycle" min="1" step="1" value="${esc(cycle)}" />
      </label>
      <label>Pattern date (week of) <span class="muted small">(blank = no repeat pattern)</span>
        <input type="date" data-f="anchor" value="${esc(anchorDate)}" />
      </label>
      <label>Applies from week of <span class="muted small">(blank = always)</span>
        <input type="date" data-f="fromDate" value="${esc(weekDateInput(ev.fromWeek))}" />
      </label>
      <label>Applies to week of <span class="muted small">(blank = no end)</span>
        <input type="date" data-f="toDate" value="${esc(weekDateInput(ev.toWeek))}" />
      </label>
      <label class="wide">Note (mail text only, not shown on the page)
        <textarea data-f="note" rows="2">${esc(ev.note || "")}</textarea>
      </label>
    </div>
  </section>`;
}

// Team keys are "0".."4"; the Temp area uses the key "temp".
function listOf(key) {
  if (key === "temp") return temp;
  const team = teams[Number(key)];
  return team ? team.members : null;
}

function memberRows(list, key, label) {
  const rows = (list || [])
    .map(
      (member, mi) => `<li class="member-row" data-member="${mi}">
        <span class="drag-handle" draggable="true" data-team="${key}" data-member="${mi}" title="Drag to move" aria-hidden="true">⠿</span>
        <input type="text" data-tf="member" data-team="${key}" data-member="${mi}" value="${esc(member)}" aria-label="Member ${mi + 1} of ${esc(label)}" />
        <button type="button" class="remove" data-remove-team="${key}" data-remove-member="${mi}" title="Remove ${esc(member)}" aria-label="Remove ${esc(member)}">×</button>
      </li>`,
    )
    .join("");
  return rows || '<li class="doa-empty">No members. Add one below.</li>';
}

function teamEditCard(team, idx) {
  return `<section class="doa-edit" data-team-idx="${idx}" data-drop-team="${idx}">
    <label>Team ${idx + 1} name
      <input type="text" data-tf="name" data-team="${idx}" value="${esc(team.name || "")}" />
    </label>
    <div class="muted small">Members (${(team.members || []).length})</div>
    <ul class="doa-members">${memberRows(team.members, String(idx), team.name || `team ${idx + 1}`)}</ul>
    <div class="doa-add-member">
      <input type="text" data-add-input="${idx}" placeholder="Add member" aria-label="Add member to team ${idx + 1}" />
      <button type="button" data-add-btn="${idx}">Add</button>
    </div>
  </section>`;
}

function tempEditCard() {
  return `<section class="doa-edit doa-temp" data-drop-team="temp">
    <div class="doa-temp-head">
      <strong>Temp</strong>
      <span class="muted small">Drop names here to hold them. Temp is not saved.</span>
    </div>
    <div class="muted small">Members (${temp.length})</div>
    <ul class="doa-members">${memberRows(temp, "temp", "Temp")}</ul>
    <div class="doa-add-member">
      <input type="text" data-add-input="temp" placeholder="Add name to Temp" aria-label="Add name to Temp" />
      <button type="button" data-add-btn="temp">Add</button>
    </div>
  </section>`;
}

// ---- Weekly events editor: form data uses offset texts like "+2:00" ----
function parseOffsetText(text) {
  const s = String(text ?? "").trim();
  const m = /^([+-]?)(\d{1,2}):([0-5]\d)$/.exec(s);
  if (!m) return null;
  const mins = Number(m[2]) * 60 + Number(m[3]);
  return m[1] === "-" ? -mins : mins;
}

function slotToAdmin(slot) {
  if (!slot) return { type: "none", offset: "", name: "" };
  const out = { type: slot.type, offset: fmtOffset(slot.offset), name: slot.name || "" };
  if (slot.noParty) out.noParty = true;
  return out;
}

// Saved weekly data (offset numbers) -> form data (offset texts).
function toAdminWeekly(w) {
  const presets = {};
  for (const key of PRESET_KEYS) {
    const [resetMode, mode] = key.split("|");
    presets[key] = w.presets[resetMode][mode].map((row) => ({
      hm: row.hm == null ? "" : fmtOffset(row.hm),
      e1: slotToAdmin(row.e1),
      e2: slotToAdmin(row.e2),
    }));
  }
  return {
    names: {
      hm: w.names.hm,
      sonic: w.names.sonic,
      doa: w.names.doa,
      party: w.names.party,
      dr: w.names.dr,
      saturday: { ACE: w.names.saturday.ACE, Off: w.names.saturday.Off },
      ww: [...w.names.ww],
      rss: [...w.names.rss],
      showdown: [...w.names.showdown],
    },
    presets,
  };
}

function parseAdminOffset(raw, label, allowBlank) {
  const s = String(raw ?? "").trim();
  if (s === "") return allowBlank ? { value: null } : { error: `${label}: enter an offset like +2:00.` };
  const mins = parseOffsetText(s);
  if (mins == null) return { error: `${label}: "${s}" is not an offset. Use a format like +2:00 or -0:30.` };
  return { value: mins };
}

function fromAdminSlot(slot, label) {
  if (!slot || slot.type === "none") return { value: null };
  const off = parseAdminOffset(slot.offset, `${label} offset`, false);
  if (off.error) return { error: off.error };
  const out = { type: slot.type, offset: off.value };
  if (slot.type === "doa" && slot.noParty) out.noParty = true;
  if (slot.type === "custom") {
    const name = (slot.name || "").trim();
    if (!name) return { error: `${label}: enter the event name.` };
    out.name = name;
  }
  return { value: out };
}

// Form data -> saved weekly data. Returns { weekly } or { error }.
function fromAdminWeekly(w) {
  const n = w.names;
  const names = {
    hm: n.hm.trim(),
    sonic: n.sonic.trim(),
    doa: n.doa.trim(),
    party: n.party.trim(),
    dr: n.dr.trim(),
    saturday: { ACE: n.saturday.ACE.trim(), Off: n.saturday.Off.trim() },
    ww: n.ww.map((x) => x.trim()),
    rss: n.rss.map((x) => x.trim()),
    showdown: n.showdown.map((x) => x.trim()),
  };
  const singles = [
    ["HM", names.hm],
    ["Sonic", names.sonic],
    ["DOA", names.doa],
    ["Party", names.party],
    ["DR+Party", names.dr],
    ["Saturday (ACE week)", names.saturday.ACE],
    ["Saturday (Off week)", names.saturday.Off],
  ];
  const empty = singles.find(([, v]) => !v);
  if (empty) return { error: `${empty[0]} needs a name.` };
  if (names.ww.some((x) => !x)) return { error: "Every Water Wars name needs text." };
  if (names.rss.some((x) => !x)) return { error: "Every RSS name needs text." };
  if (names.showdown.some((x) => !x)) return { error: "Every Showdown name needs text." };

  const presets = {};
  for (const key of PRESET_KEYS) {
    const [resetMode, mode] = key.split("|");
    const rows = [];
    for (let d = 0; d < 7; d++) {
      const row = w.presets[key][d];
      const where = `${resetMode} ${mode} row ${ET_LABELS[d]}`;
      const hm = parseAdminOffset(row.hm, `${where} HM`, true);
      if (hm.error) return { error: hm.error };
      const e1 = fromAdminSlot(row.e1, `${where} event 1`);
      if (e1.error) return { error: e1.error };
      const e2 = fromAdminSlot(row.e2, `${where} event 2`);
      if (e2.error) return { error: e2.error };
      rows.push({ hm: hm.value, e1: e1.value, e2: e2.value });
    }
    if (!presets[resetMode]) presets[resetMode] = {};
    presets[resetMode][mode] = rows;
  }
  return { weekly: { names, presets } };
}

function slotTypeOptions(selected) {
  return options(
    [
      { value: "none", label: "None" },
      { value: "sonic", label: "Sonic" },
      { value: "doa", label: "DOA / DR+Party" },
      { value: "ww", label: "Water Wars" },
      { value: "custom", label: "Custom name" },
    ],
    selected,
  );
}

function weeklyEditorHtml() {
  const names = weekly.names;
  const nameField = (wn, label, value) =>
    `<label>${esc(label)}<input type="text" data-wn="${wn}" value="${esc(value)}" /></label>`;
  const rows = weekly.presets[weeklyKey];
  const slotHtml = (d, slot, num) => `<div class="we-slot">
    <select data-wa="edit" data-wk="${weeklyKey}" data-wd="${d}" data-slot="e${num}" data-prop="type" aria-label="${ET_LABELS[d]} event ${num} type">${slotTypeOptions(slot.type)}</select>
    <input type="text" class="we-off" data-wa="edit" data-wk="${weeklyKey}" data-wd="${d}" data-slot="e${num}" data-prop="offset" value="${esc(slot.offset)}" placeholder="+2:00" aria-label="${ET_LABELS[d]} event ${num} offset"${slot.type === "none" ? " disabled" : ""} />
    <input type="text" data-wa="edit" data-wk="${weeklyKey}" data-wd="${d}" data-slot="e${num}" data-prop="name" value="${esc(slot.name)}" placeholder="Event name" aria-label="${ET_LABELS[d]} event ${num} name"${slot.type === "custom" ? "" : " disabled"} />
  </div>`;
  const presetOptions = options(
    [
      { value: "Standard|ACE", label: "Standard time — ACE week" },
      { value: "Standard|Off", label: "Standard time — Off week" },
      { value: "DST|ACE", label: "DST time — ACE week" },
      { value: "DST|Off", label: "DST time — Off week" },
    ],
    weeklyKey,
  );
  return `
    <h3 class="weekly-group-title">Event names</h3>
    <div class="weekly-names">
      ${nameField("hm", "HM", names.hm)}
      ${nameField("sonic", "Sonic", names.sonic)}
      ${nameField("doa", "DOA (ACE week)", names.doa)}
      ${nameField("party", "Party (ACE week, +0:30)", names.party)}
      ${nameField("dr", "DR+Party (Off week)", names.dr)}
      ${nameField("sat-ACE", "Saturday event (ACE week)", names.saturday.ACE)}
      ${nameField("sat-Off", "Saturday event (Off week)", names.saturday.Off)}
    </div>
    <h3 class="weekly-group-title">Water Wars names (rotate 1 → 2 → 3)</h3>
    <div class="weekly-names">
      ${nameField("ww-0", "Name 1", names.ww[0])}
      ${nameField("ww-1", "Name 2", names.ww[1])}
      ${nameField("ww-2", "Name 3", names.ww[2])}
    </div>
    <h3 class="weekly-group-title">RSS names (rotate 1 → 2 → 3 → 4)</h3>
    <div class="weekly-names">
      ${names.rss.map((v, i) => nameField(`rss-${i}`, `Name ${i + 1}`, v)).join("")}
    </div>
    <h3 class="weekly-group-title">Showdown names (rotate 1 → 2 → 3)</h3>
    <div class="weekly-names">
      ${names.showdown.map((v, i) => nameField(`sd-${i}`, `Name ${i + 1}`, v)).join("")}
    </div>
    <h3 class="weekly-group-title">Weekly time slots</h3>
    <div class="we-preset-bar">
      <label>Preset
        <select id="weekly-preset-select">${presetOptions}</select>
      </label>
      <span class="muted small">Rows follow the ET day of the reset, like the sheet (Monday 00:00 UTC reset is the Sunday row). Offsets are from reset: +2:00, -0:30. HM blank = no HM that day.</span>
    </div>
    <div class="we-grid">
      <div class="we-row we-head"><div>Day</div><div>HM</div><div>Event 1</div><div>Event 2</div></div>
      ${rows
        .map(
          (row, d) => `<div class="we-row">
            <div class="we-day">${ET_LABELS[d]}</div>
            <input type="text" class="we-off" data-wa="edit" data-wk="${weeklyKey}" data-wd="${d}" data-slot="hm" data-prop="hm" value="${esc(row.hm)}" placeholder="none" aria-label="${ET_LABELS[d]} HM offset" />
            ${slotHtml(d, row.e1, 1)}
            ${slotHtml(d, row.e2, 2)}
          </div>`,
        )
        .join("")}
    </div>`;
}

function collect() {
  const out = [];
  app.querySelectorAll(".ev-card").forEach((card, idx) => {
    const q = (name) => card.querySelector(`[data-f="${name}"]`);
    const name = q("name").value.trim();
    if (!name) return;
    const day = Number(q("day").value);
    const t = (q("time").value || "00:00").split(":");
    const hh = Number(t[0]) || 0;
    const mm = Number(t[1]) || 0;
    const len = Math.max(1, Math.min(7, Math.round(Number(q("len").value) || 1)));
    const cycleRaw = q("cycle").value.trim();
    const anchorRaw = q("anchor").value.trim();
    let rotation = null;
    if (cycleRaw !== "") {
      const cycle = Math.max(1, Math.round(Number(cycleRaw) || 1));
      const anchorWeek = weekFromDateInput(anchorRaw);
      rotation = { cycle, residue: anchorWeek == null ? 0 : mod(anchorWeek, cycle) };
    }
    const fromRaw = q("fromDate").value.trim();
    const toRaw = q("toDate").value.trim();
    out.push({
      id: card.dataset.id || `ev-${Date.now()}-${idx}`,
      name,
      mode: q("mode").value,
      rotation,
      offsetMinutes: day * 1440 + hh * 60 + mm,
      lengthDays: len,
      note: q("note").value.trim(),
      paused: q("paused").checked,
      fromWeek: weekFromDateInput(fromRaw),
      toWeek: weekFromDateInput(toRaw),
    });
  });
  return out;
}

// Keep unsaved event edits on the page before a redraw. Team edits go straight into `teams`.
function syncDrafts() {
  events = collect();
}

function previewText(evList) {
  const wk = loadWeekly();
  const nowStart = weekStartUtc(Date.now());
  const thisWeek = getWeek(Date.now(), evList, effectiveWeekly(weekIndex(nowStart)));
  const nextStart = nowStart + 7 * 86400000;
  const nextWeek = getWeek(nextStart, evList, effectiveWeekly(weekIndex(nextStart)));
  const names = (w) => (w.specialEvents.length ? w.specialEvents.map((e) => e.name).join(", ") : "None");
  return `This week (${thisWeek.mode}): ${names(thisWeek)} · Next week (${nextWeek.mode}): ${names(nextWeek)}`;
}

function githubFormHtml() {
  return `<div class="bridge-settings">
      <label>GitHub token
        <input type="password" id="gh-token" placeholder="github_pat_… or ghp_…" autocomplete="off" spellcheck="false" />
      </label>
      <button type="button" id="gh-save-btn">Save token</button>
    </div>
    <p class="muted small">Make a token at <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">github.com/settings/personal-access-tokens/new</a>. Choose only the repo lfg713pns/lfg-event-schedule, set Contents to Read and write, then generate it and paste it here. The token stays on this device, not on the site. Steps: HANDOVER.md.</p>`;
}

function githubBoxHtml() {
  const token = loadGitHubToken();
  if (token && githubLogin) {
    return `<div class="banner ok">Saving to the site is on. Signed in as <strong>${esc(githubLogin)}</strong>. Press Save on a section to save it for everyone; the site updates in about 1 minute. <button type="button" id="gh-signout-btn">Sign out</button></div>`;
  }
  if (token && githubError) {
    return `<div class="banner warn">${esc(githubError)} <button type="button" id="gh-signout-btn">Remove token</button></div>${githubFormHtml()}`;
  }
  return `<div class="banner">Changes save to the site's data file in GitHub, so everyone sees them. Sign in with a GitHub token to turn saving on.</div>${githubFormHtml()}`;
}

async function saveForEveryone(work, okMessage) {
  if (saving) return;
  if (!loadGitHubToken()) {
    message = "Sign in with a GitHub token first (box at the top), then save again. Nothing was saved.";
    messageKind = "err";
    render();
    return;
  }
  saving = true;
  try {
    await work();
    message = okMessage;
    messageKind = "ok";
  } catch (err) {
    message = `Could not save: ${err.message}`;
    messageKind = "err";
  }
  saving = false;
  render();
}

function render() {
  const banner = githubBoxHtml();
  const msg = message ? `<div class="banner ${messageKind === "err" ? "warn" : "ok"}">${esc(message)}</div>` : "";
  const thisWeek = getWeek(Date.now(), loadEvents(), effectiveWeekly(weekIndex(weekStartUtc(Date.now()))));
  app.innerHTML = `
    <header class="top">
      <div>
        <h1>Admin — Special Events and DOA Teams</h1>
        <p class="muted">Edit when the game changes. This week: ${esc(thisWeek.mode)} week.</p>
      </div>
      <nav class="week-nav">
        <a class="btn-link" href="doa.html">DOA Teams</a>
        <a class="btn-link" href="index.html">← Schedule</a>
      </nav>
    </header>
    ${banner}
    ${msg}
    <section class="card">
      <div class="card-head">
        <h2>Event table</h2>
        <div class="view-controls">
          <button type="button" id="add-btn">Add event</button>
          <button type="button" id="reset-btn">Reset to built-in</button>
          <button type="button" id="save-btn" class="primary">Save changes</button>
        </div>
      </div>
      <p class="muted small">Saved list: ${esc(previewText(events))}</p>
      <div class="ev-list">${events.map((ev, i) => eventCard(ev, i)).join("") || '<p class="muted">No events. Add one.</p>'}</div>
    </section>
    <section class="card">
      <div class="card-head">
        <h2>Weekly events</h2>
        <div class="view-controls">
          <button type="button" id="reset-weekly-btn">Reset</button>
          <button type="button" id="save-weekly-btn" class="primary">Save weekly events</button>
        </div>
      </div>
      <p class="muted small">Edit the names and times for the events that repeat every week (Sonic, DR/DOA, Party, water wars, RSS, Showdown ...). The Event table above is for events that run for part of a week. <strong>Reset</strong> discards unsaved edits and goes back to the last saved list.</p>
      ${weeklyEditorHtml()}
    </section>
    <section class="card">
      <div class="card-head">
        <h2>DOA Teams</h2>
        <div class="view-controls">
          <button type="button" id="reset-doa-btn">Reset</button>
          <button type="button" id="save-doa-btn" class="primary">Save DOA Teams</button>
        </div>
      </div>
      <p class="muted small">Always 5 teams. Edit a team name or a member name in its box. Drag the ⠿ handle to move a member to another team, to Temp, or to change the order. Press × to remove a member, or type a name and press Add. The Temp area holds names while you move them around; it is not saved. <strong>Reset</strong> discards unsaved edits and goes back to the last saved list.</p>
      <div class="doa-edit-list">${teams.map((t, i) => teamEditCard(t, i)).join("")}${tempEditCard()}</div>
    </section>
    ${reminderCardHtmlPublic()}
  `;

  app.querySelector("#add-btn").addEventListener("click", () => {
    syncDrafts();
    events.push({
      id: `ev-${Date.now()}`,
      name: "",
      mode: "ACE",
      rotation: null,
      offsetMinutes: 0,
      lengthDays: 3,
      note: "",
      paused: false,
      fromWeek: null,
      toWeek: null,
    });
    render();
  });

  app.querySelector("#reset-btn").addEventListener("click", () => {
    events = defaultEvents();
    message = "Back to the built-in event table. Press Save changes to save it for everyone.";
    messageKind = "ok";
    render();
  });

  app.querySelector("#save-btn").addEventListener("click", () => {
    syncDrafts();
    const names = new Set();
    for (const ev of events) {
      const key = ev.name.toLowerCase();
      if (names.has(key)) {
        message = `Two events have the name "${ev.name}". Use different names.`;
        messageKind = "err";
        render();
        return;
      }
      names.add(key);
      if (ev.fromWeek != null && ev.toWeek != null && ev.fromWeek > ev.toWeek) {
        message = `Event "${ev.name}": "Applies from week of" is after "Applies to week of".`;
        messageKind = "err";
        render();
        return;
      }
    }
    saveForEveryone(() => saveEvents(events), "Event table saved for everyone. The schedule page updates in about 1 minute.");
  });

  app.querySelector("#reset-doa-btn").addEventListener("click", () => {
    events = collect();
    teams = loadTeams();
    temp = [];
    message = "Unsaved DOA Teams changes discarded. Back to the last saved list.";
    messageKind = "ok";
    render();
  });

  app.querySelectorAll("[data-wn]").forEach((input) => {
    input.addEventListener("input", () => {
      const k = input.dataset.wn;
      const n = weekly.names;
      if (k.startsWith("sat-")) n.saturday[k.slice(4)] = input.value;
      else if (k.startsWith("ww-")) n.ww[Number(k.slice(3))] = input.value;
      else if (k.startsWith("rss-")) n.rss[Number(k.slice(4))] = input.value;
      else if (k.startsWith("sd-")) n.showdown[Number(k.slice(3))] = input.value;
      else n[k] = input.value;
    });
  });

  app.querySelectorAll('[data-wa="edit"]').forEach((el) => {
    const apply = () => {
      const row = weekly.presets[el.dataset.wk][Number(el.dataset.wd)];
      const slotKey = el.dataset.slot;
      const prop = el.dataset.prop;
      if (slotKey === "hm") {
        row.hm = el.value;
        return;
      }
      const slot = row[slotKey];
      if (prop === "type") {
        slot.type = el.value;
        if (slot.type !== "doa") delete slot.noParty;
        if (slot.type === "none") {
          slot.offset = "";
          slot.name = "";
        }
        events = collect();
        render();
        return;
      }
      slot[prop] = el.value;
    };
    if (el.tagName === "SELECT") el.addEventListener("change", apply);
    else el.addEventListener("input", apply);
  });

  document.getElementById("weekly-preset-select").addEventListener("change", (e) => {
    weeklyKey = e.target.value;
    events = collect();
    render();
  });

  app.querySelector("#reset-weekly-btn").addEventListener("click", () => {
    events = collect();
    weekly = toAdminWeekly(loadWeekly());
    weeklyKey = "Standard|ACE";
    message = "Unsaved weekly event changes discarded. Back to the last saved list.";
    messageKind = "ok";
    render();
  });

  app.querySelector("#save-weekly-btn").addEventListener("click", () => {
    events = collect();
    const result = fromAdminWeekly(weekly);
    if (result.error) {
      message = result.error;
      messageKind = "err";
      render();
      return;
    }
    saveForEveryone(async () => {
      await saveWeekly(result.weekly);
      weekly = toAdminWeekly(loadWeekly());
    }, "Weekly events saved for everyone. The schedule page updates in about 1 minute.");
  });

  app.querySelectorAll('[data-tf="name"]').forEach((input) => {
    input.addEventListener("input", () => {
      teams[Number(input.dataset.team)].name = input.value;
    });
  });

  app.querySelectorAll('[data-tf="member"]').forEach((input) => {
    input.addEventListener("input", () => {
      const list = listOf(input.dataset.team);
      if (list) list[Number(input.dataset.member)] = input.value;
    });
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") e.preventDefault();
    });
  });

  function addMember(key) {
    const box = app.querySelector(`[data-add-input="${key}"]`);
    const list = listOf(key);
    if (!box || !list) return;
    const name = box.value.trim();
    if (!name) return;
    events = collect();
    list.push(name);
    render();
    const nextBox = app.querySelector(`[data-add-input="${key}"]`);
    if (nextBox) nextBox.focus();
  }

  app.querySelectorAll("[data-add-btn]").forEach((btn) => {
    btn.addEventListener("click", () => addMember(btn.dataset.addBtn));
  });

  app.querySelectorAll("[data-add-input]").forEach((box) => {
    box.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        addMember(box.dataset.addInput);
      }
    });
  });

  app.querySelectorAll(".remove").forEach((btn) => {
    btn.addEventListener("click", () => {
      const list = listOf(btn.dataset.removeTeam);
      if (!list) return;
      events = collect();
      list.splice(Number(btn.dataset.removeMember), 1);
      render();
    });
  });

  // Drag a member row by its handle: drop on a team card to add it at the end,
  // or on a member row to put it before that row.
  app.querySelectorAll(".drag-handle").forEach((handle) => {
    handle.addEventListener("dragstart", (e) => {
      const row = handle.closest(".member-row");
      drag = { fromKey: handle.dataset.team, fromMember: Number(handle.dataset.member) };
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", "member");
      if (row) row.classList.add("dragging");
    });
    handle.addEventListener("dragend", () => {
      drag = null;
      app.querySelectorAll(".dragging").forEach((el) => el.classList.remove("dragging"));
      app.querySelectorAll(".drop-before").forEach((el) => el.classList.remove("drop-before"));
      app.querySelectorAll(".drop-hover").forEach((el) => el.classList.remove("drop-hover"));
    });
  });

  app.querySelectorAll(".doa-edit").forEach((card) => {
    const toKey = card.dataset.dropTeam;
    card.addEventListener("dragover", (e) => {
      if (!drag) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      card.classList.add("drop-hover");
      const row = e.target.closest ? e.target.closest(".member-row") : null;
      app.querySelectorAll(".member-row.drop-before").forEach((el) => {
        if (el !== row) el.classList.remove("drop-before");
      });
      if (row && card.contains(row)) row.classList.add("drop-before");
    });
    card.addEventListener("dragleave", (e) => {
      if (!card.contains(e.relatedTarget)) {
        card.classList.remove("drop-hover");
        card.querySelectorAll(".drop-before").forEach((el) => el.classList.remove("drop-before"));
      }
    });
    card.addEventListener("drop", (e) => {
      if (!drag) return;
      e.preventDefault();
      const row = e.target.closest ? e.target.closest(".member-row") : null;
      const toMember = row && card.contains(row) && row.dataset.member != null ? Number(row.dataset.member) : null;
      const from = drag;
      drag = null;
      const target = listOf(toKey);
      if (!target) return;
      events = collect();
      moveName(listOf(from.fromKey), from.fromMember, target, toMember);
      render();
    });
  });

  app.querySelector("#save-doa-btn").addEventListener("click", () => {
    syncDrafts();
    const error = validateTeams(teams);
    if (error) {
      message = error;
      messageKind = "err";
      render();
      return;
    }
    teams = normalizeTeams(teams);
    saveForEveryone(() => saveTeams(teams), "DOA Teams saved for everyone. Temp is not saved. The DOA Teams page updates in about 1 minute.");
  });

  app.querySelectorAll("[data-del]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = Number(btn.dataset.del);
      syncDrafts();
      const gone = events[idx];
      events.splice(idx, 1);
      message = gone ? `Removed "${gone.name}" from the list. Press Save changes to keep it.` : "";
      messageKind = "ok";
      render();
    });
  });

  const ghSave = document.getElementById("gh-save-btn");
  if (ghSave) {
    ghSave.addEventListener("click", async () => {
      const token = document.getElementById("gh-token").value.trim();
      if (!token) {
        message = "Paste a GitHub token first.";
        messageKind = "err";
        render();
        return;
      }
      message = "Checking the token with GitHub…";
      messageKind = "ok";
      try {
        const login = await verifyGitHubToken(token);
        saveGitHubToken(token);
        githubLogin = login;
        githubError = "";
        message = `Signed in as ${login}. Saving to the site is on.`;
        messageKind = "ok";
      } catch (err) {
        githubLogin = "";
        githubError = `Could not use that token: ${err.message}`;
        message = "";
      }
      render();
    });
  }
  const ghOut = document.getElementById("gh-signout-btn");
  if (ghOut) {
    ghOut.addEventListener("click", () => {
      clearGitHubToken();
      githubLogin = "";
      githubError = "";
      message = "GitHub token removed from this device.";
      messageKind = "ok";
      render();
    });
  }

  bindReminderCard(() => {
    events = collect();
    weekly = toAdminWeekly(loadWeekly());
  });
}

async function checkToken() {
  const token = loadGitHubToken();
  if (!token) return;
  try {
    githubLogin = await verifyGitHubToken(token);
    githubError = "";
  } catch (err) {
    githubLogin = "";
    githubError = `The saved GitHub token does not work: ${err.message}`;
  }
  render();
}

initReminderCard();
render();
checkToken();
