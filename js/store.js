// Saved lists for the app.
// Demo mode: saves to this browser (localStorage). Swap these functions to the GitHub repo save later.
// The shape of the lists is the same, so only this file must change.

import { SPECIAL_EVENTS, WEEKLY_DEFAULT } from "./data.js?v=18";
import { DEFAULT_DOA_TEAMS } from "./doa.js?v=18";

const EVENTS_KEY = "lfg-special-events-v1";
const TEAMS_KEY = "lfg-doa-teams-v1";
const WEEKLY_KEY = "lfg-weekly-events-v1";

function cloneDefaults() {
  return SPECIAL_EVENTS.map((ev) => ({
    ...ev,
    rotation: ev.rotation ? { ...ev.rotation } : null,
  }));
}

export function defaultEvents() {
  return cloneDefaults();
}

// Saved event list, or the built-in list when nothing is saved or localStorage is missing (Node tests).
export function loadEvents() {
  if (typeof localStorage === "undefined") return cloneDefaults();
  try {
    const raw = localStorage.getItem(EVENTS_KEY);
    if (!raw) return cloneDefaults();
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) return cloneDefaults();
    return list;
  } catch {
    return cloneDefaults();
  }
}

export function saveEvents(list) {
  if (typeof localStorage === "undefined") return;
  localStorage.setItem(EVENTS_KEY, JSON.stringify(list));
}

export function resetEvents() {
  if (typeof localStorage === "undefined") return;
  localStorage.removeItem(EVENTS_KEY);
}

export function hasSavedEvents() {
  if (typeof localStorage === "undefined") return false;
  return localStorage.getItem(EVENTS_KEY) != null;
}

// DOA Teams: 5 teams with names and members.
export function defaultTeams() {
  return DEFAULT_DOA_TEAMS.map((t) => ({ name: t.name, members: [...t.members] }));
}

export function loadTeams() {
  if (typeof localStorage === "undefined") return defaultTeams();
  try {
    const raw = localStorage.getItem(TEAMS_KEY);
    if (!raw) return defaultTeams();
    const list = JSON.parse(raw);
    if (!Array.isArray(list) || !list.length) return defaultTeams();
    return list;
  } catch {
    return defaultTeams();
  }
}

export function saveTeams(list) {
  if (typeof localStorage === "undefined") return;
  localStorage.setItem(TEAMS_KEY, JSON.stringify(list));
}

export function hasSavedTeams() {
  if (typeof localStorage === "undefined") return false;
  return localStorage.getItem(TEAMS_KEY) != null;
}

// Weekly events: names and time slots for the events that repeat every week.
function cloneWeekly(w) {
  return JSON.parse(JSON.stringify(w));
}

function validWeekly(w) {
  if (!w || !w.names || !w.presets) return false;
  return ["Standard", "DST"].every((r) => ["ACE", "Off"].every((m) => Array.isArray(w.presets?.[r]?.[m]) && w.presets[r][m].length === 7));
}

export function defaultWeekly() {
  return cloneWeekly(WEEKLY_DEFAULT);
}

export function loadWeekly() {
  if (typeof localStorage === "undefined") return defaultWeekly();
  try {
    const raw = localStorage.getItem(WEEKLY_KEY);
    if (!raw) return defaultWeekly();
    const w = JSON.parse(raw);
    return validWeekly(w) ? w : defaultWeekly();
  } catch {
    return defaultWeekly();
  }
}

export function saveWeekly(w) {
  if (typeof localStorage === "undefined") return;
  localStorage.setItem(WEEKLY_KEY, JSON.stringify(w));
}

export function hasSavedWeekly() {
  if (typeof localStorage === "undefined") return false;
  return localStorage.getItem(WEEKLY_KEY) != null;
}
