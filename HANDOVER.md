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
   - Open the **Discord reminders** card. It compares the calendar with the bot reminders
     for today and the next 6 days (Sunday to Saturday UTC). On Sunday (UTC) it shows
     the coming week.
   - For a row that differs, press **Add to calendar** or **Remove from calendar**.
     Then pick **This week only** or **All future weeks**.
   - Change reminders in Discord by hand. The bot list is the master.
   - Press **Refresh** in the card after you change reminders in Discord.
4. If the game changes an event, edit it in Admin and press **Save** on that section.

## How saving works (GitHub token)

Admin saves to the file `data.json` in the repo. The site reads that file on every page load,
so all devices see the same schedule, weekly events, DOA Teams and one-week changes.
GitHub Pages rebuilds after a save, so the change shows up in about 1 minute.

To turn saving on, Admin asks for a GitHub token. Do this once on your device:

1. Go to https://github.com/settings/personal-access-tokens/new (sign in as `lfg713pns`).
2. Token name: `LFG site`. Pick an expiry date (for example 1 year).
3. Repository access: **Only select repositories** → `lfg713pns/lfg-event-schedule`.
4. Permissions → **Contents**: **Read and write**. Leave the rest as is.
5. Generate the token and copy it.
6. In Admin, paste it in **GitHub token** and press **Save token**. Admin shows
   "Signed in as …" when it works.

Notes:
- The token is a key. It stays on the device where you paste it, never in the repo.
- Press **Sign out** in Admin to remove the token from that device.
- When the token expires, make a new one and paste it again.
- A classic token with the `public_repo` scope also works.
- The built-in lists in `js/data.js` and `js/doa.js` are only used when `data.json` is
  missing. **Reset to built-in** in Admin and Save puts the built-in list in `data.json`.

## Discord reminder bridge

The Admin card gets the bot rule list from a small read-only bridge inside the bot.
Setup steps: `reminder-bridge/SETUP.md`.

- Bridge file: `igel_reminder/bridge.py` on the bot PC, loaded by `igel_reminder/bot.py`.
- Listens on `127.0.0.1:8787` only. Tailscale Funnel gives the HTTPS link.
- Link: `https://jamie-homepc.tail8089c4.ts.net`
- The link and token are saved in the repo file `js/bridge-config.js`. Every device uses
  them. Admin has no bridge link or token fields.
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

## Updating the site

1. Edit the files in this repo.
2. If you changed any JS or CSS file, raise the version tag on every page and import
   (currently `?v=32` → `?v=33`). This makes browsers load the new files.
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
| `js/store.js` | Load `data.json` and save it to GitHub |
| `data.json` | Saved data: special events, weekly events, DOA Teams, one-week changes (made by Admin) |
| `js/admin-gate.js`, `js/admin-config.js` | Password popup and its hash |
| `js/reminders.js` | Compare calendar and bot reminders, add/remove rules |
| `js/reminder-card.js` | Admin Discord reminder card |
| `js/bridge-config.js` | Bridge link and token for all devices (in the repo) |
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
- Admin uses one shared GitHub token. Per-person accounts and a change log are planned.
- There is no list of saved one-week changes in Admin. Edit the week again or use
  **All future weeks** to change the weekly events.
