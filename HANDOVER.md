# LFG Event Schedule — Handover Notes

Short guide for the alliance leader and anyone who helps run the site.

## What the site is

- A static web site. No server and no database. All rules run in the browser.
- Hosted free on GitHub Pages from the repo `lfg713pns/lfg-event-schedule`, branch `main`, root folder.
- Live link: https://lfg713pns.github.io/lfg-event-schedule/

Pages:

| Page | Link | Who uses it |
| --- | --- | --- |
| Schedule | `index.html` | Everyone |
| DOA Teams | `doa.html` | Everyone |
| Hive Map | `hive-map.html` | Everyone |
| Admin | `admin.html` | Leader (password) |

## Weekly routine (leader)

1. Open the live link. It always shows the game week that holds today
   (Monday 00:00 UTC to Sunday 24:00 UTC).
2. Use **Copy Schedule** or **Copy Game Events** to get text for Discord.
3. On Sunday, open **Admin**:
   - Enter the password. Tick **Keep me unlocked on this device** to skip it next time.
   - Open the **Discord reminders** card. It compares the calendar with the bot reminders.
   - For a row that differs, press **Add to calendar** or **Remove from calendar**.
     Then pick **This week only** or **All future weeks**.
   - Change reminders in Discord by hand. The bot list is the master.
   - Press **Refresh** in the card after you change reminders in Discord.
4. If the game changes an event, edit it in Admin and press **Save changes**.

## Important: what saves only in this browser

Admin saves to the browser storage (localStorage) only. It is not saved to the repo yet.

These do NOT move to another device or another browser:

- Special events edits (pause, add, delete, rotation, note)
- Weekly events edits (names, times, the 4 presets)
- DOA Teams edits (team names and members)
- One-week changes from **This week only**
- The bridge link and token typed in Admin (defaults in `js/bridge-config.js` still load on new devices)
- The Admin unlock ("Keep me unlocked on this device")

All of these stay on the device where you made them. On a new device, the site shows the
built-in defaults, unless the defaults were changed in the code.

To make an edit for everyone, change the default in the code and push (see below):

| Data | File |
| --- | --- |
| Special events | `js/data.js` → `SPECIAL_EVENTS` |
| Weekly events and time slots | `js/data.js` → `WEEKLY_DEFAULT` |
| DOA Teams | `js/doa.js` → `DEFAULT_DOA_TEAMS` |

Admin saves to the repo (one save for all devices) is planned, not built.

## Discord reminder bridge

The Admin card gets the bot rule list from a small read-only bridge inside the bot.
Setup steps: `reminder-bridge/SETUP.md`.

- Bridge file: `igel_reminder/bridge.py` on the bot PC, loaded by `igel_reminder/bot.py`.
- Listens on `127.0.0.1:8787` only. Tailscale Funnel gives the HTTPS link.
- Link: `https://jamie-homepc.tail8089c4.ts.net`
- Open check: `/health` returns `{"ok": true}`. Data check: `/reminders?from=&to=` needs the token.
- The bridge never changes the bot database or Discord. It only reads.
- The bot PC must be on, the bot must run, and the Funnel must stay up
  (`tailscale funnel status` shows it; `tailscale funnel --bg 8787` turns it on again).
- The bridge reads its settings at bot start. After a change, restart the bot.

Bridge env vars (set them in the PowerShell window that starts the bot):

| Variable | Value |
| --- | --- |
| `BRIDGE_TOKEN` | The same token as in `js/bridge-config.js` |
| `BRIDGE_GUILD_ID` | `1334592722392186943` |
| `BRIDGE_CHANNEL_ID` | `1334873013614547094` (`#event-roll-call`) |
| `BRIDGE_PORT` | Optional, default `8787` |

Start the bot from the `igel-reminder` folder: `py -m igel_reminder`

### Change the bridge token

The site is public, so anyone can read `js/bridge-config.js`. The bridge is read-only,
so the risk is low. To rotate the token:

1. Make a new token: `python -c "import secrets; print(secrets.token_urlsafe(32))"`.
2. Put it in `BRIDGE_TOKEN` on the bot PC. Restart the bot.
3. Put the same token in `js/bridge-config.js` and push.
4. If a device has an old token saved in Admin, clear it there (the file default then applies).

## Updating the site

1. Edit the files in this repo.
2. If you changed any JS or CSS file, raise the version tag on every page and import
   (currently `?v=30` → `?v=31`). This makes browsers load the new files.
3. Run `npm test`. All tests must pass.
4. Commit and push to `main`.
5. Wait about 1–2 minutes. GitHub Pages builds on its own.
   Check the live link.

## Files

| Path | What it does |
| --- | --- |
| `index.html`, `js/app.js`, `css/styles.css` | Schedule page |
| `doa.html`, `js/doa.js`, `js/doa-page.js` | DOA Teams page and mail text |
| `hive-map.html`, `hive-map-content.html` | Hive Map page (fixed wrapper + map content) |
| `admin.html`, `js/admin.js` | Admin page: special events, weekly events, DOA Teams, reminder card |
| `js/data.js` | Built-in rules data: special events, weekly events, presets, zones |
| `js/rules.js` | Rules engine: week, ACE/Off, RSS, Showdown, SV, copy text |
| `js/store.js` | Save and load lists (browser storage for now) |
| `js/admin-gate.js`, `js/admin-config.js` | Password popup and its hash |
| `js/reminders.js` | Compare calendar and bot reminders, add/remove rules |
| `js/reminder-card.js` | Admin Discord reminder card |
| `js/bridge-config.js` | Default bridge link and token for all devices |
| `reminder-bridge/` | Bridge code (`bridge.py`), bot copy (`bot.py`), setup steps (`SETUP.md`) |
| `test/` | Automatic tests (`npm test`) |
| `PLAN.md` | Full plan, rules, and decisions |

## Admin password

Password: `pns713lfg`

The popup is a screen lock only, not real security. The site is public and the password
hash in `js/admin-config.js` can be seen. To change the password, replace the SHA-256
hash in that file.

## Known gaps

- WK Assignments: the app must read 4 cells from the leader's other spreadsheet.
  Needed: the sheet link and the 4 cell references.
- Admin saves only in this browser. Save to the repo, per-person accounts, and a
  change log are planned.
- No way to undo a "This week only" change in the UI; clear site data to reset it.
