# Discord reminder bridge — setup on the bot PC

The bridge is a small read-only web server inside the `igel_reminder` bot process.
It gives the Admin reminder card the bot's rule list for `#event-roll-call`.
Tailscale Funnel gives the bridge a stable HTTPS link.
The bridge never changes the bot database or Discord.

## 1. Add the bridge file to the bot

1. Copy `reminder-bridge/bridge.py` to `igel_reminder/bridge.py` in the bot repo.
   The bot already uses `aiohttp`, so there is no new package.
2. Download `reminder-bridge/bot.py` and put it at `igel_reminder/bot.py` (replace the old file).
   It is the original `bot.py` plus the bridge start and stop code.
3. Set these environment variables for the bot process:

   | Variable | Value |
   | --- | --- |
   | `BRIDGE_TOKEN` | A long random secret (see below). Blank = bridge off. |
   | `BRIDGE_GUILD_ID` | `1334592722392186943` |
   | `BRIDGE_CHANNEL_ID` | `1334873013614547094` (`#event-roll-call`) |
   | `BRIDGE_PORT` | Optional. Default `8787`. |
   | `BRIDGE_HOST` | Optional. Default `127.0.0.1` (keep it; Funnel proxies to it). |

   Make a token (PowerShell):
   `python -c "import secrets; print(secrets.token_urlsafe(32))"`
   or in bash:
   `python3 -c "import secrets; print(secrets.token_urlsafe(32))"`

4. Restart the bot. The log shows `Reminder bridge listening on http://127.0.0.1:8787/reminders`.
   Test it on the bot PC (PowerShell):

   ```powershell
   curl.exe -H "Authorization: Bearer <BRIDGE_TOKEN>" "http://127.0.0.1:8787/reminders"
   ```

   A box with `"ok": true` and `"rules": [...]` means it works.

## 2. Give it a stable HTTPS link with Tailscale Funnel

Do this once on the bot PC:

1. Install Tailscale from https://tailscale.com/download and sign in.
   The PC gets a name like `bot-pc` in your tailnet.
2. Turn on HTTPS and MagicDNS in the Tailscale admin console (DNS page).
3. Start the Funnel on port 8787:

   ```bash
   tailscale funnel 8787
   ```

   To keep it on after reboot: `tailscale funnel --bg 8787`.
4. Show the link and state:

   ```bash
   tailscale funnel status
   ```

   The link looks like `https://bot-pc.<your-tailnet>.ts.net`.
   The Admin card adds `/reminders` itself.
5. Test from any PC:

   ```bash
   curl -H "Authorization: Bearer <BRIDGE_TOKEN>" "https://bot-pc.<your-tailnet>.ts.net/reminders"
   ```

   The open check `https://bot-pc.<your-tailnet>.ts.net/health` returns `{"ok": true}`.

Notes:
- Funnel needs `tailscaled` running on the bot PC. The bot healthcheck still watches the bot itself.
- Keep the bot on `127.0.0.1`. Do not open the port on the router.

## 3. Use it in Admin

1. Open `admin.html` on the site.
2. The card reads the default link and token from `js/bridge-config.js` in the site.
   To change them for all devices, edit that file and push.
   Note: the site is public, so anyone can read that file. The bridge is read-only.
3. The fields in **Discord reminders** still work: values entered and saved there stay
   in that browser only (localStorage) and override the file defaults.
4. The card loads the game week that holds today (Monday 00:00 UTC to Sunday 24:00 UTC).
   Press **Refresh** to load again after changing reminders in Discord.

The card compares exact UTC times. Special events are not checked.
For rows that differ it offers **Add to calendar** and **Remove from calendar**.
Each one asks **This week only** or **All future weeks**:
- This week only: a one-week override in this browser.
- All future weeks: edits the Weekly events template with the same preset
  (Standard/DST and ACE/Off).
