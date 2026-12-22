// Saved lists for the app.
// Demo mode: saves to this browser (localStorage). Swap these functions to the GitHub repo save later.
// The shape of the lists is the same, so only this file must change.

import { SPECIAL_EVENTS, WEEKLY_DEFAULT } from "./data.js?v=27";
import { DEFAULT_DOA_TEAMS } from "./doa.js?v=27";

const EVENTS_KEY = "lfg-special-events-v1";
const TEAMS_KEY = "lfg-doa-teams-v1";
const WEEKLY_KEY = "lfg-weekly-events-v1";
const WEEK_OVERRIDES_KEY = "lfg-week-overrides-v1";
const BRIDGE_URL_KEY = "lfg-bridge-url-v1";
const BRIDGE_TOKEN_KEY = "lfg-bridge-token-v1";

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

// One-week-only calendar changes from the Discord reminder card.
// Map: week index -> a full weekly object for that week. Not saved to the repo yet.
export function loadOverrides() {
  if (typeof localStorage === "undefined") return {};
  try {
    const raw = localStorage.getItem(WEEK_OVERRIDES_KEY);
    if (!raw) return {};
    const map = JSON.parse(raw);
    return map && typeof map === "object" && !Array.isArray(map) ? map : {};
  } catch {
    return {};
  }
}

function saveOverrides(map) {
  if (typeof localStorage === "undefined") return;
  localStorage.setItem(WEEK_OVERRIDES_KEY, JSON.stringify(map));
}

// Weekly data to use for one week: its one-week override, or the saved weekly list.
export function effectiveWeekly(week) {
  const map = loadOverrides();
  const hit = map[String(week)];
  return hit && validWeekly(hit) ? hit : loadWeekly();
}

export function saveWeekOverride(week, w) {
  const map = loadOverrides();
  map[String(week)] = cloneWeekly(w);
  saveOverrides(map);
}

// Discord reminder bridge link and token: kept in this browser only.
export function loadBridgeSettings() {
  if (typeof localStorage === "undefined") return { url: "", token: "" };
  return {
    url: localStorage.getItem(BRIDGE_URL_KEY) || "",
    token: localStorage.getItem(BRIDGE_TOKEN_KEY) || "",
  };
}

export function saveBridgeSettings({ url, token }) {
  if (typeof localStorage === "undefined") return;
  localStorage.setItem(BRIDGE_URL_KEY, String(url || "").trim());
  localStorage.setItem(BRIDGE_TOKEN_KEY, String(token || "").trim());
}
