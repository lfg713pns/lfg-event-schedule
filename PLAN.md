# LFG Event Schedule App — Build Plan

Status: Hosted on GitHub Pages at https://lfg713pns.github.io/lfg-event-schedule/ (repo `lfg713pns/lfg-event-schedule`, branch `main`, root folder). Hive Map page added with a "Hive Map" button on the schedule page between "DOA Teams" and "Prev week". `hive-map.html` is a fixed wrapper with a "← Schedule" button; the map itself lives in `hive-map-content.html`. To update the map later, replace only `hive-map-content.html`. Phase 1 done and reviewed. Phase 2 done: schedule page with time views (the "Detailed times" button is now labeled "Detailed UTC"). Phase 5 admin page saves to the repo file `data.json` through the GitHub API (a GitHub token pasted once per device in Admin). Phase 6 DOA Teams page done: teams and members are edited in the admin page (demo save in this browser). Discord reminder link built and live (see "Discord reminder link" below): bridge in `reminder-bridge/bridge.py`, setup steps in `reminder-bridge/SETUP.md`, Admin card in `js/reminder-card.js` + `js/reminders.js`; live site runs the bridge with Tailscale Funnel. Bridge link and token are saved in the repo file `js/bridge-config.js` so every device loads the card without typing (the site is public; the bridge is read-only). Admin has no bridge link or token fields. Admin has a simple password popup (`js/admin-gate.js`, SHA-256 hash in `js/admin-config.js`); it is a screen lock only, not real security. Admin saves go to the repo file `data.json` via the GitHub contents API with a GitHub token kept on each device. Planned later: per-person accounts and a change log.

## Confirmed decisions

1. Special event rotation on ACE weeks: Scavenger Hideout on the week of Dec 21, 2026; Firefly Trial two weeks before and two weeks after.
   Derived rule: on ACE weeks, `MOD(week, 4) = 0` -> Scavenger Hideout; `MOD(week, 4) = 2` -> Firefly Trial. (Same as "swap every ACE week".)
2. 3-day events run from Monday 00:00 UTC to Thursday 00:00 UTC (`Mon~Wed` in UTC).
3. Game week starts Monday 00:00 UTC. This is also the app's week count.
4. Use the alliance GitHub account `lfg713pns` for hosting.
5. Full-week event: Flag Capture (ACE week, with note), Apex (Off week). 3-day events: Scavenger Hideout or Firefly Trial (ACE week), Alliance Trial (Off week).
6. All special events stay data-driven and editable by admin.
7. Mail notes follow the same rules as the B1:B3 formulas: each event carries its own note (e.g. the Flag Capture note), the Showdown note shows on ShowDown weeks, and the `Mon~Wed` line is automatic for events that run Monday to Wednesday.

## Verified rule check (script output)

| Week start (UTC) | Week | ACE/Off | 3-day event | RSS | Showdown |
| --- | --- | --- | --- | --- | --- |
| 2026-12-07 | 106 | ACE | Firefly Trial | Gas | Post-SD |
| 2026-12-14 | 107 | Off | Alliance Trial | Food | Pre-SD |
| 2026-12-21 | 108 | ACE | Scavenger Hideout | Wood | ShowDown |
| 2026-12-28 | 109 | Off | Alliance Trial | Steel | Post-SD |
| 2027-01-04 | 110 | ACE | Firefly Trial | Gas | Pre-SD |

Matches the sheet extract: week 108 = ACE, Wood RSS, ShowDown, and "1 week(s) to SV Diamond Shop".

## Rules engine (from the Apps Script)

- Reference date: 2024-11-24 00:00:00.
- Week count: `floor((reset_dt - ref) / 7 days)`.
- ACE/Off: even week -> ACE, odd week -> Off.
- Showdown: `MOD(week, 3)` = 0 ShowDown, 1 Post-SD, 2 Pre-SD.
- Prison Trial: `MOD(INT(now) - INT(ref), 3) = 0`.
- SV Diamond Shop: 28-day cycle from day 7. Show event if `MOD(days - 7, 28) <= 6`; otherwise "N week(s) to SV Diamond Shop".
- RSS: Wood, Steel, Gas, Food by `MOD(week, 4)`.
- Alliance War name (WW): Tundra Tussel, Alliance Clash, Reservoir War by `MOD(week, 3)`.
- Day lines: day name + day date (ET label) + offsets from reset. ACE: DOA at +2:00, Party +2:30. Off: DOA + Party.
- Monday line: name "D" becomes "DOA" / "DOA Reset +2:30 Party".
- Saturday: Wasteland King (ACE) or Valiant Conquest (Off); no HM.
- Day presets: schedule_preset Standard and DST blocks, switched by the US DST rule (2nd Sunday Mar to 1st Sunday Nov).
- Sunday mail body = Alliance_Mails B1:B3.

## Special events model (editable table)

Each event: name, week parity (ACE / Off / any), start day, start time (UTC), length in days (3 or 7), rotation group and order, note text (optional, e.g. the Flag Capture note). The `Mon~Wed` line is generated automatically from the start day and length.

Default table:
- Scavenger Hideout: ACE, Mon 00:00 UTC, 3 days, rotation A (week MOD 4 = 0)
- Firefly Trial: ACE, Mon 00:00 UTC, 3 days, rotation A (week MOD 4 = 2)
- Flag Capture: ACE, Mon 00:00 UTC, 7 days, with the Flag Capture note
- Alliance Trial: Off, Mon 00:00 UTC, 3 days
- Apex: Off, Mon 00:00 UTC, 7 days

Admin can pause an event, add an extra event (with its own dates/times), or edit the table when the game changes. Overrides apply from a chosen date forward, or for one week only.

## Data sources

- Game rules and presets: built into the app as editable JSON.
- Live content from Google Sheets via "Publish to web" / anyone-with-link-view:
  - DOA Teams (team names + members): edited in the admin page (no sheet link). A built-in copy is the default.
  - WK Assignments: 4 cells copied as-is from the leader's other spreadsheet. The app reads those 4 cells; the admin sets the sheet link and the 4 cell references in the admin page.
- App reads these on page load; a cached copy is used if the sheet is unreachable.

## Pages

1. Shareable schedule page (public): current week, 3 time views, copy buttons, link to hive map and DOA teams page.
2. Sunday mail page (public or link-only): plain-text alliance mail, copy button.
3. Other alliance mails (after leader sends the remaining cells and their send times).
4. Admin page: GitHub login for leader and delegates; special-event table, pause/add/edit events, overrides, content blocks.
5. DOA Teams page: shows the 5 teams and members; the leader edits team names and members in the admin page.
6. Site menu and moved-page redirect. Not needed: the pages link to each other and the Hive Map lives in one place.

## Time views

- "My time": viewer's own timezone (auto-detected).
- "Pick a timezone": dropdown (ET, PT, CT, UTC, CET, AEDT, SGT, and more).
- "Detailed times" toggle: the first column (offsets) shows full date-times like the sheet UTC-times column (e.g. "Dec 21 Mon, 12:30 AM - HM"). The time column stays as a simple clock time.
- Week boundary and event list always follow UTC Monday 00:00.
- Day labels follow the local date of the chosen timezone.

## Hosting

- DONE: public repo `lfg713pns/lfg-event-schedule`, branch `main`, root folder, GitHub Pages built.
- Live URL: https://lfg713pns.github.io/lfg-event-schedule/
- Pages: `index.html` (schedule), `doa.html` (DOA Teams), `hive-map.html` (Hive Map wrapper with "← Schedule" button), `hive-map-content.html` (map content, loaded in a frame), `admin.html` (Admin).
- Old hive map link moved page: not needed (decision Dec 23, 2026).
- App has no server. All rules run in the browser.

## Build phases

1. Data and rules engine: week/ACE/RSS/Showdown/SV/special events; verify against sheet output for several weeks. DONE (`js/data.js`, `js/rules.js`, `test/rules.test.mjs`).
2. Schedule page. DONE (`index.html`, `js/app.js`, `css/styles.css`): calendar table like the sheet (offsets, event list day, time, status), My time (default) / Detailed times toggle / timezone dropdown, copy button, RSS and Special Events rows. Rows are the 7 local dates of the chosen timezone and each event sits on its local date row. Highlight: events column = current UTC game day; offsets and time columns = today in the chosen timezone. The top info tags were removed (the table shows the same data). Detailed times toggle puts UTC date-times in the first (offsets) column, like the sheet UTC-times column (e.g. "Dec 21 Mon, 12:30 AM - HM"); it always uses UTC, whatever timezone is selected. The time column keeps simple clock times in the selected timezone.
3. Sunday mail generator. DONE by the existing "Copy Schedule" and "Copy Game Events" buttons (no separate page needed).
4. Other alliance mails. The only left item is WK Assignments (same as Phase 6 WK item).
5. Admin page. DONE: `admin.html` + `js/admin.js` (special-event table: edit, pause, add, delete, rotation, from/to week, note; Weekly events editor: names for HM, Sonic, DOA, Party, DR+Party, Water Wars (mod 3), RSS (mod 4), Showdown (mod 3), Saturday ACE/Off, and the 4 time-slot presets (Standard/DST × ACE/Off) edited day by day; DOA Teams editor). Saves go to the repo file `data.json` through the GitHub contents API with a GitHub token pasted once per device in Admin (`js/store.js`). All pages load `data.json` on start (built-in defaults if the file is missing). Per-person accounts and a change log are still open (needs a server or a proxy).
6. DOA Teams page + Google Sheet content pull (WK assignments). DOA Teams DONE: `doa.html`, `js/doa.js`, `js/doa-page.js` show the 5 teams and the mail text from the sheet formula (`Team <name>:` + members, blank line between teams). The admin page has a separate DOA Teams section to edit team names and members: member rows with edit, add, remove, and drag to move a member to another team, to a scratch Temp area (not saved, not in the mail text), or change the order; save and reset (reset goes back to the last saved list, not the built-in copy); saved lists live in the browser for now (see `js/store.js`). The schedule page has a clear DOA Teams link at the top. WK assignments still open.
7. Site menu, moved page, hosting and handover notes. Menu and moved page not needed. Handover notes DONE in `HANDOVER.md`.

## Open items from the leader

- WK Assignments source spreadsheet: link and the 4 cell references (or publish it to web) when we build Phase 6.
- Other Alliance Mails cells: park for now. The only remaining mail content is WK Assignments.
- Admin delegates: they need GitHub accounts. The leader can add them in admin later.
- Admin saves go to the repo file `data.json` (shared by all devices). The GitHub token stays on each device. See `HANDOVER.md`.
## Discord reminder link (planning)

Goal: an Admin card that shows one week of calendar events next to the `igel_reminder` bot reminders for `#event-roll-call`.

Confirmed (Dec 22, 2026):
- Live read-only bridge inside the bot process on the leader's PC. Tailscale Funnel gives the bridge a stable HTTPS link. The bridge checks a secret token. Admin reads the link and token from the repo file `js/bridge-config.js`.
- The bot list is the master for reminders. Admin offers only **Add to calendar** and **Remove from calendar**. No automatic sync. The leader changes reminders in Discord by hand.
- Server ID `1334592722392186943`, `#event-roll-call` channel ID `1334873013614547094`. Bot PC is always on; healthcheck alerts the leader when the bot is down.
- Repeats every 2 weeks map to ACE or Off week (week parity).
- Leader is the only user for now. One shared token is enough.
- Lead use is on Sunday. The card opens on the game week that contains today (Mon 00:00 UTC to Sun 24:00 UTC). Example: Sunday Dec 27 -> week Mon Dec 21 to Sun Dec 27.
- Each Add or Remove asks: **This week only** or **All future weeks**. "All future" edits the Weekly events template. "This week only" makes a one-week override (or a one-off add).
- `/reminder upcoming` shows a rule number (`#7`) and a Discord timestamp in the viewer's zone, but no message text. The bridge reads each rule's message text, recurrence, skips and next fire times from the bot's service/database, and returns UTC times.
- Compare by exact UTC time (date + time). The bot time and the calendar time agree for the same event. Example week 108: #15 fires Wed Dec 23 23:30 UTC = Thursday HM at -0:30; #14 fires Thu Dec 24 02:00 UTC = Thursday DOA; #8 fires Tue Dec 29 02:00 UTC = Off-week Tuesday DR+Party; #10 fires Mon Dec 28 02:00 UTC = Monday Sonic. Do not compare day labels.
- A skipped date in a bot rule (#7 has `1 skipped`) must come from the bridge and shows as skipped, not as missing.
- Keyword map (message text -> calendar event):
  - `HM in {countdown}` -> HM (rules #7, #9, #12, #15)
  - `DR+Party at {time}` -> DR+Party (#8)
  - `Sonic at {time}` -> Sonic (#10)
  - `DOA in {countdown}, and party after.` -> DOA; Party after DOA is covered by this reminder (#14)
  - `Reservoir War in {countdown}` -> Water Wars on Reservoir War weeks (#11)
  - `Tundra in {countdown}` -> Water Wars on Tundra Tussel weeks (#16)
  - `Alliance Clash in {countdown}` -> Water Wars on Alliance Clash weeks (#17, every 3 weeks on Fri at 01:00 UTC)
- Only events in the calendar table count (HM, Sonic, DOA, Party, DR+Party, Water Wars, Wasteland King, Valiant Conquest). Special events (Scavenger Hideout, Firefly Trial, Flag Capture, Alliance Trial, Apex) and other game events are ignored. Do not show them in the card.
- Saturday events (Wasteland King on ACE weeks, Valiant Conquest on Off weeks) are not needed and are not listed in the card.
- Events that normally have no reminder: Party after DOA, Sonic after Water Wars on Friday. They are not hidden. The card lists them as **No reminder** and lets the leader remove them from the calendar (This week only / All future weeks) or ignore them. A Friday Sonic reminder added in Discord (for example, a Reservoir Tournament week) matches the calendar Friday Sonic. Optional events match only the same UTC time; a Sonic reminder at another time shows as Extra.
- Bot-skipped dates also offer Remove from calendar, so the leader can sync the calendar or ignore them.
- Known gaps: none. Every calendar-table event that needs a reminder has a bot rule (#7, #8, #9, #10, #11, #14, #15, #16, #17). #12 is finished one-time and ignored.
- Comparison states: matched, time differs, missing (calendar event has no reminder), extra (reminder has no calendar event), skipped (bot skipped that date), no reminder.

Built (Dec 22, 2026):
- Bridge: `reminder-bridge/bridge.py` (copy to `igel_reminder/bridge.py`). aiohttp server on 127.0.0.1:8787, `GET /reminders?from=&to=` with `Authorization: Bearer <BRIDGE_TOKEN>`, CORS for the site. Returns each rule in `#event-roll-call`: number, message, repeat, time, offsets, status, skips, events with UTC `eventAt` and a `skipped` flag. Read-only. Finished one-time rules (#12) are left out.
- Setup: `reminder-bridge/SETUP.md` (bot.py hook, env vars, Tailscale Funnel steps, Admin use).
- Admin card: `js/reminder-card.js` + `js/reminders.js`. Link and token come from `js/bridge-config.js` in the repo. There are no fields for them in Admin. Shows today and the next 6 days (Sunday to Saturday UTC), which can cover two game weeks; each date uses its own game week's preset and ACE/Off mode, and This week only edits the game week that holds that date. Compares exact UTC times for calendar-table events only. States: Match, Time differs, Missing reminder, Extra reminder, Skipped, No reminder (Saturday events and custom events are not listed).
- Actions: Extra and Time differs offer **Add to calendar**; Missing, Time differs, Skipped and No reminder offer **Remove from calendar**. Removing Party sets `noParty` on its DOA slot; the Weekly events editor keeps that flag. Each asks **This week only** (one-week override in localStorage) or **All future weeks** (edits the saved Weekly events template for the active Standard/DST and ACE/Off preset).
- Tests: `test/reminders.test.mjs` (keyword map, week 108 all match, skipped, differs/missing/extra, Off week 109, weekly add/remove).

## Confirmed

- Week numbers stay in the background logic only. The UI shows no week number. Admin uses dates for event start/end and repeat pattern instead of week-number inputs.
- `lfg713pns` is the alliance GitHub account.
- Sunday mail content is fully determined by the B1:B3 formulas; no open questions on notes.
