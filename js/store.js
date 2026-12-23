// Saved data for the app, kept in the repo file data.json so every device sees the same lists.
// The site reads data.json on page load. Admin saves it back to the repo with the GitHub API.
// When data.json is missing (or offline), the built-in defaults from data.js / doa.js are used.

import { SPECIAL_EVENTS, WEEKLY_DEFAULT } from "./data.js?v=31";
import { DEFAULT_DOA_TEAMS } from "./doa.js?v=31";

const DATA_FILE = "data.json";
const REPO = "lfg713pns/lfg-event-schedule";
const REPO_BRANCH = "main";
const API_URL = `https://api.github.com/repos/${REPO}/contents/${DATA_FILE}`;

const GITHUB_TOKEN_KEY = "lfg-github-token-v1";
const BRIDGE_URL_KEY = "lfg-bridge-url-v1";
const BRIDGE_TOKEN_KEY = "lfg-bridge-token-v1";

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function storageAvailable() {
  return typeof localStorage !== "undefined";
}

// ---- Built-in defaults ----

function defaultEvents() {
  return SPECIAL_EVENTS.map((ev) => ({
    ...ev,
    rotation: ev.rotation ? { ...ev.rotation } : null,
  }));
}

function defaultTeams() {
  return DEFAULT_DOA_TEAMS.map((t) => ({ name: t.name, members: [...t.members] }));
}

function builtinWeekly() {
  return clone(WEEKLY_DEFAULT);
}

function validWeekly(w) {
  if (!w || !w.names || !w.presets) return false;
  return ["Standard", "DST"].every((r) => ["ACE", "Off"].every((m) => Array.isArray(w.presets?.[r]?.[m]) && w.presets[r][m].length === 7));
}

function validEvents(list) {
  return Array.isArray(list) && list.every((ev) => ev && typeof ev.name === "string");
}

function validTeams(list) {
  return Array.isArray(list) && list.length > 0 && list.every((t) => t && typeof t.name === "string" && Array.isArray(t.members));
}

function validOverrides(map) {
  return !!map && typeof map === "object" && !Array.isArray(map);
}

// ---- In-memory data (filled from data.json or defaults) ----

let data = null;

function ensure() {
  if (!data) {
    data = { events: defaultEvents(), teams: defaultTeams(), weekly: builtinWeekly(), overrides: {} };
  }
  return data;
}

// Load data.json from the site. Safe to call once at page start.
export async function initStore() {
  const base = { events: defaultEvents(), teams: defaultTeams(), weekly: builtinWeekly(), overrides: {} };
  if (typeof fetch !== "function" || typeof window === "undefined") {
    data = base;
    return;
  }
  try {
    const res = await fetch(`${DATA_FILE}?t=${Date.now()}`, { cache: "no-store" });
    if (res.ok) {
      const raw = await res.json();
      if (raw && typeof raw === "object") {
        if (validEvents(raw.events)) base.events = raw.events;
        if (validTeams(raw.teams)) base.teams = raw.teams;
        if (validWeekly(raw.weekly)) base.weekly = raw.weekly;
        if (validOverrides(raw.overrides)) base.overrides = raw.overrides;
      }
    }
  } catch {
    // Offline or file missing: use the built-in defaults.
  }
  data = base;
}

// ---- GitHub token (stored on this device only) ----

export function loadGitHubToken() {
  if (!storageAvailable()) return "";
  try {
    return localStorage.getItem(GITHUB_TOKEN_KEY) || "";
  } catch {
    return "";
  }
}

export function saveGitHubToken(token) {
  if (!storageAvailable()) return;
  localStorage.setItem(GITHUB_TOKEN_KEY, String(token || "").trim());
}

export function clearGitHubToken() {
  if (!storageAvailable()) return;
  localStorage.removeItem(GITHUB_TOKEN_KEY);
}

function ghHeaders(token) {
  return {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "Content-Type": "application/json",
  };
}

async function ghError(res) {
  let detail = "";
  try {
    const body = await res.json();
    if (body && body.message) detail = body.message;
  } catch {
    // Not JSON.
  }
  if (res.status === 401) return "GitHub did not accept the token. Check the token.";
  if (res.status === 403) return `GitHub refused the save (${detail || "no permission"}). Check that the token can write Contents.`;
  if (res.status === 404) return "The repo or file was not found. Check that the token can access lfg713pns/lfg-event-schedule.";
  return `GitHub answered with HTTP ${res.status}${detail ? `: ${detail}` : ""}.`;
}

// Check the token and return the GitHub login name.
export async function verifyGitHubToken(token) {
  const res = await fetch("https://api.github.com/user", {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json" },
    cache: "no-store",
  });
  if (!res.ok) throw new Error(await ghError(res));
  const user = await res.json();
  return user.login || "GitHub user";
}

function toBase64(text) {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

// Write data.json to the repo. Throws an Error with a short message on failure.
async function publish() {
  const token = loadGitHubToken();
  if (!token) throw new Error("Add your GitHub token in Admin first.");
  const d = ensure();
  const payload = JSON.stringify(
    { events: d.events, teams: d.teams, weekly: d.weekly, overrides: d.overrides },
    null,
    2,
  );
  const content = toBase64(`${payload}\n`);
  for (let attempt = 0; attempt < 2; attempt++) {
    let sha = null;
    const head = await fetch(`${API_URL}?ref=${REPO_BRANCH}&t=${Date.now()}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json" },
      cache: "no-store",
    });
    if (head.ok) {
      sha = (await head.json()).sha || null;
    } else if (head.status !== 404) {
      throw new Error(await ghError(head));
    }
    const body = { message: "Update site data from Admin", content, branch: REPO_BRANCH };
    if (sha) body.sha = sha;
    const res = await fetch(API_URL, { method: "PUT", headers: ghHeaders(token), body: JSON.stringify(body) });
    if (res.ok) return;
    if (res.status === 409 && attempt === 0) continue;
    throw new Error(await ghError(res));
  }
  throw new Error("The file changed on the server twice. Try again.");
}

// ---- Special events ----

export function defaultEventsList() {
  return defaultEvents();
}

export function loadEvents() {
  return clone(ensure().events);
}

// Save the event list to the repo (and memory). Resolves when the repo is updated.
export async function saveEvents(list) {
  ensure().events = clone(list);
  await publish();
}

// ---- DOA Teams ----

export function defaultTeamsList() {
  return defaultTeams();
}

export function loadTeams() {
  return clone(ensure().teams);
}

export async function saveTeams(list) {
  ensure().teams = clone(list);
  await publish();
}

// ---- Weekly events ----

export function defaultWeekly() {
  return builtinWeekly();
}

export function loadWeekly() {
  return clone(ensure().weekly);
}

export async function saveWeekly(w) {
  ensure().weekly = clone(w);
  await publish();
}

// ---- One-week-only calendar changes from the Discord reminder card ----
// Map: week index -> a full weekly object for that week.

export function loadOverrides() {
  return clone(ensure().overrides);
}

// Weekly data to use for one week: its one-week override, or the saved weekly list.
export function effectiveWeekly(week) {
  const hit = ensure().overrides[String(week)];
  return clone(hit && validWeekly(hit) ? hit : ensure().weekly);
}

export async function saveWeekOverride(week, w) {
  ensure().overrides[String(week)] = clone(w);
  await publish();
}

// ---- Discord reminder bridge link and token: kept in this browser only ----

export function loadBridgeSettings() {
  if (!storageAvailable()) return { url: "", token: "" };
  return {
    url: localStorage.getItem(BRIDGE_URL_KEY) || "",
    token: localStorage.getItem(BRIDGE_TOKEN_KEY) || "",
  };
}

export function saveBridgeSettings({ url, token }) {
  if (!storageAvailable()) return;
  localStorage.setItem(BRIDGE_URL_KEY, String(url || "").trim());
  localStorage.setItem(BRIDGE_TOKEN_KEY, String(token || "").trim());
}
