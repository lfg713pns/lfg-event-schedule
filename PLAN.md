# LFG Event Schedule App — Build Plan

Status: Hosted on GitHub Pages at https://lfg713pns.github.io/lfg-event-schedule/ (repo `lfg713pns/lfg-event-schedule`, branch `main`, root folder). Hive Map page added with a "Hive Map" button on the schedule page between "DOA Teams" and "Prev week". `hive-map.html` is a fixed wrapper with a "← Schedule" button; the map itself lives in `hive-map-content.html`. To update the map later, replace only `hive-map-content.html`. Phase 1 done and reviewed. Phase 2 done: schedule page with time views. Phase 5 admin page started (demo save in the browser only; GitHub login + repo save later). Phase 6 DOA Teams page done: teams and members are edited in the admin page (demo save in this browser). Discord reminder review is tabled for after hosting.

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
6. Site menu and moved-page redirect for the old hive map link.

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
- Old hive map link gets a small "moved" page (not built yet).
- App has no server. All rules run in the browser.

## Build phases

1. Data and rules engine: week/ACE/RSS/Showdown/SV/special events; verify against sheet output for several weeks. DONE (`js/data.js`, `js/rules.js`, `test/rules.test.mjs`).
2. Schedule page. DONE (`index.html`, `js/app.js`, `css/styles.css`): calendar table like the sheet (offsets, event list day, time, status), My time (default) / Detailed times toggle / timezone dropdown, copy button, RSS and Special Events rows. Rows are the 7 local dates of the chosen timezone and each event sits on its local date row. Highlight: events column = current UTC game day; offsets and time columns = today in the chosen timezone. The top info tags were removed (the table shows the same data). Detailed times toggle puts UTC date-times in the first (offsets) column, like the sheet UTC-times column (e.g. "Dec 21 Mon, 12:30 AM - HM"); it always uses UTC, whatever timezone is selected. The time column keeps simple clock times in the selected timezone.
3. Sunday mail generator.
4. Other alliance mails.
5. Admin page with GitHub login. PARTLY DONE: `admin.html` + `js/admin.js` (special-event table: edit, pause, add, delete, rotation, from/to week, note; Weekly events editor: names for HM, Sonic, DOA, Party, DR+Party, Water Wars (mod 3), RSS (mod 4), Showdown (mod 3), Saturday ACE/Off, and the 4 time-slot presets (Standard/DST × ACE/Off) edited day by day; DOA Teams editor; demo save to localStorage in `js/store.js`). GitHub login and save to repo come next (chosen: GitHub login with one-time code + save to repo; repo does not exist yet).
6. DOA Teams page + Google Sheet content pull (WK assignments). DOA Teams DONE: `doa.html`, `js/doa.js`, `js/doa-page.js` show the 5 teams and the mail text from the sheet formula (`Team <name>:` + members, blank line between teams). The admin page has a separate DOA Teams section to edit team names and members: member rows with edit, add, remove, and drag to move a member to another team, to a scratch Temp area (not saved, not in the mail text), or change the order; save and reset (reset goes back to the last saved list, not the built-in copy); saved lists live in the browser for now (see `js/store.js`). The schedule page has a clear DOA Teams link at the top. WK assignments still open.
7. Site menu, moved page, hosting and handover notes.

## Open items from the leader

- WK Assignments source spreadsheet: link and the 4 cell references (or publish it to web) when we build Phase 6.
- Other Alliance Mails cells: park for now. The only remaining mail content is WK Assignments.
- Admin delegates: they need GitHub accounts. The leader can add them in admin later.
- Discord link for the `igel_reminder` bot: TABLED until after GitHub hosting. Decisions: bot's `/reminder upcoming channel #event-roll-call count 12` list is the master. Admin only offers **add to calendar** and **remove from calendar**; the leader changes reminders in Discord manually. No automatic sync. Reminder repeats every 2 weeks map to ACE or Off weeks (week parity). Bot runs on leader's desktop PC, always on, with a healthcheck alert. Server ID `1334592722392186943`, `#event-roll-call` channel ID `1334873013614547094`. Because the bot is on a home PC and Admins can use any device, the review needs a bridge reachable from the web (for example a tunnel with a secret token) or a hosted bot. Reminder wording is matched to calendar events with a keyword map; events with no reminder (Party after DOA, Sonic after water wars) get a "no reminder needed" flag.

## Confirmed

- Week numbers stay in the background logic only. The UI shows no week number. Admin uses dates for event start/end and repeat pattern instead of week-number inputs.
- `lfg713pns` is the alliance GitHub account.
- Sunday mail content is fully determined by the B1:B3 formulas; no open questions on notes.
