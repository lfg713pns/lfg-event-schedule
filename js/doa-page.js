// DOA Teams page: show the 5 teams and members, and the ready-to-paste alliance mail text.

import { buildDoaMailText } from "./doa.js?v=32";
import { initStore, loadTeams } from "./store.js?v=32";

const app = document.getElementById("app");

const state = { teams: [], copied: false };

function esc(value) {
  return String(value).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
}

function teamCard(team) {
  const members = team.members.length
    ? `<ul>${team.members.map((m) => `<li>${esc(m)}</li>`).join("")}</ul>`
    : '<p class="muted small">No members.</p>';
  return `<section class="doa-card"><h3>${esc(team.name)}</h3>${members}</section>`;
}

function render() {
  const mailText = buildDoaMailText(state.teams);

  app.innerHTML = `
    <header class="top">
      <div>
        <h1>DOA Teams</h1>
        <p class="muted">${esc(state.teams.length)} teams · Team names and members</p>
      </div>
      <nav class="week-nav">
        <a class="btn-link" href="index.html">← Schedule</a>
      </nav>
    </header>

    <section class="card">
      <h2>Teams</h2>
      <p class="muted small">To change a team name or a member, go to the <a href="admin.html">admin page</a>.</p>
      <div class="doa-grid">${state.teams.map(teamCard).join("")}</div>
    </section>

    <section class="card">
      <div class="card-head">
        <h2>Alliance mail text</h2>
        <div class="view-controls">
          <button type="button" id="copy-mail">${state.copied ? "Copied!" : "Copy mail text"}</button>
        </div>
      </div>
      <p class="muted small">Same text as the sheet formula: one team block per team, members on their own lines, a blank line between teams.</p>
      <pre class="mail-preview" id="mail-text">${esc(mailText)}</pre>
    </section>

    <footer class="muted small">
      <p><a href="index.html">Event schedule</a> · <a href="admin.html">Admin page</a></p>
    </footer>
  `;

  document.getElementById("copy-mail").addEventListener("click", copyMail);
  if (state.copied) document.getElementById("copy-mail").focus();
}

async function copyMail() {
  const text = document.getElementById("mail-text").textContent;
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

app.innerHTML = '<p class="muted">Loading…</p>';
await initStore();
state.teams = loadTeams();
render();
