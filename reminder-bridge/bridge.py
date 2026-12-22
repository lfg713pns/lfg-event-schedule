"""Read-only bridge from the igel_reminder bot to the LFG Admin reminder card.

Copy this file to `igel_reminder/bridge.py` in the bot repo. The bot already
uses aiohttp, so there is no new dependency.

The bridge listens on 127.0.0.1 only. Tailscale Funnel (or another HTTPS
tunnel) gives it a public HTTPS link. Every request needs the secret token:

    Authorization: Bearer <BRIDGE_TOKEN>

Endpoints:
    GET /health      -> {"ok": true}  (no token, for tunnel checks)
    GET /reminders?from=<unix>&to=<unix>
        -> {"ok": true, ..., "rules": [...]}

Each rule has: number, message, repeat, timezone, time, offsets, status,
skips (UTC dates, YYYY-MM-DD, in the rule's own zone), channelId and events
(UTC event times in the window, with a skipped flag). The bridge never
writes to the database and never changes Discord.
"""

from __future__ import annotations

import hmac
import logging
import os
import time
from datetime import date, datetime, timezone

from aiohttp import web

from .db import Database, Scope, Series
from .recurrence import describe_rule, events_from, from_ts

log = logging.getLogger(__name__)

DEFAULT_HOST = "127.0.0.1"
DEFAULT_PORT = 8787
DEFAULT_WINDOW_SECONDS = 7 * 24 * 3600
MAX_WINDOW_SECONDS = 31 * 24 * 3600
MAX_EVENTS_PER_RULE = 500

CORS_HEADERS = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Cache-Control": "no-store",
}


def _rule_events(series: Series, start_ts: int, end_ts: int) -> list[dict]:
    """Event times (UTC seconds) in [start_ts, end_ts), including skipped ones."""
    out: list[dict] = []
    start_dt = from_ts(start_ts)
    for event in events_from(series.rrule, series.dtstart, (), start_dt, inclusive=True):
        event_ts = int(event.timestamp())
        if event_ts >= end_ts:
            break
        out.append({"eventAt": event_ts, "skipped": event.date() in series.skips})
        if len(out) >= MAX_EVENTS_PER_RULE:
            break
    return out


def _rule_payload(series: Series, start_ts: int, end_ts: int) -> dict:
    return {
        "number": series.number,
        "message": series.message,
        "repeat": describe_rule(series.rrule),
        "timezone": series.timezone,
        "time": series.dtstart.strftime("%H:%M"),
        "offsets": series.offsets,
        "status": series.status,
        "channelId": series.channel_id,
        "skips": sorted(d.isoformat() for d in series.skips),
        "events": _rule_events(series, start_ts, end_ts),
    }


async def build_payload(
    db: Database, guild_id: int, channel_id: int | None, start_ts: int, end_ts: int
) -> dict:
    """Read the server's reminders for one channel and the rules in the window."""
    scope = Scope.guild(guild_id)
    series_list = await db.list_series(scope, channel_id)
    rules = []
    for series in series_list:
        if series.status == "done" and not series.rrule:
            continue  # finished one-time reminders (for example #12) are ignored
        rules.append(_rule_payload(series, start_ts, end_ts))
    rules.sort(key=lambda r: r["number"])
    return {
        "ok": True,
        "generatedAt": int(time.time()),
        "guildId": str(guild_id),
        "channelId": str(channel_id) if channel_id is not None else None,
        "from": start_ts,
        "to": end_ts,
        "rules": rules,
    }


def _parse_window(request: web.Request) -> tuple[int, int]:
    now = int(time.time())
    try:
        start_ts = int(request.query.get("from", now))
        end_ts = int(request.query.get("to", now + DEFAULT_WINDOW_SECONDS))
    except ValueError:
        raise web.HTTPBadRequest(reason="from and to must be Unix seconds")
    if end_ts <= start_ts:
        raise web.HTTPBadRequest(reason="to must be after from")
    if end_ts - start_ts > MAX_WINDOW_SECONDS:
        raise web.HTTPBadRequest(reason="window is too long (max 31 days)")
    return start_ts, end_ts


def build_app(db: Database, *, token: str, guild_id: int, channel_id: int | None) -> web.Application:
    app = web.Application()

    async def health(_: web.Request) -> web.Response:
        return web.json_response({"ok": True}, headers=CORS_HEADERS)

    async def reminders(request: web.Request) -> web.Response:
        given = request.headers.get("Authorization", "")
        prefix = "Bearer "
        supplied = given[len(prefix):] if given.startswith(prefix) else ""
        if not supplied or not hmac.compare_digest(supplied.encode(), token.encode()):
            return web.json_response({"ok": False, "error": "unauthorized"}, status=401, headers=CORS_HEADERS)
        try:
            start_ts, end_ts = _parse_window(request)
        except web.HTTPBadRequest as e:
            return web.json_response({"ok": False, "error": str(e.reason)}, status=400, headers=CORS_HEADERS)
        payload = await build_payload(db, guild_id, channel_id, start_ts, end_ts)
        return web.json_response(payload, headers=CORS_HEADERS)

    async def options(_: web.Request) -> web.Response:
        return web.Response(status=204, headers=CORS_HEADERS)

    app.router.add_get("/health", health)
    app.router.add_get("/reminders", reminders)
    app.router.add_route("OPTIONS", "/reminders", options)
    return app


async def start_bridge(
    db: Database, *, token: str, guild_id: int, channel_id: int | None = None,
    host: str = DEFAULT_HOST, port: int = DEFAULT_PORT,
) -> web.AppRunner:
    """Start the bridge inside the bot's asyncio loop. Returns the runner."""
    app = build_app(db, token=token, guild_id=guild_id, channel_id=channel_id)
    runner = web.AppRunner(app, access_log=None)
    await runner.setup()
    site = web.TCPSite(runner, host, port)
    await site.start()
    log.info("Reminder bridge listening on http://%s:%d/reminders", host, port)
    return runner


async def start_bridge_from_env(db: Database) -> web.AppRunner | None:
    """Start the bridge when BRIDGE_TOKEN is set. Returns None when it is off."""
    token = os.environ.get("BRIDGE_TOKEN", "").strip()
    if not token:
        log.info("Reminder bridge is off (BRIDGE_TOKEN is not set)")
        return None
    guild_text = os.environ.get("BRIDGE_GUILD_ID", "").strip()
    if not guild_text.isdigit():
        log.warning("Reminder bridge is off (BRIDGE_GUILD_ID is not set)")
        return None
    channel_text = os.environ.get("BRIDGE_CHANNEL_ID", "").strip()
    channel_id = int(channel_text) if channel_text.isdigit() else None
    host = os.environ.get("BRIDGE_HOST", DEFAULT_HOST).strip() or DEFAULT_HOST
    try:
        port = int(os.environ.get("BRIDGE_PORT", DEFAULT_PORT))
    except ValueError:
        port = DEFAULT_PORT
    return await start_bridge(
        db, token=token, guild_id=int(guild_text), channel_id=channel_id, host=host, port=port
    )
