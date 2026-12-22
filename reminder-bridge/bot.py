"""The Discord layer: slash commands, permissions and posting."""

from __future__ import annotations

import asyncio
import logging
import time
from datetime import datetime
from typing import Awaitable, Callable

import aiohttp
import discord
from discord import app_commands
from discord.ext import tasks

from . import messages, service
from .bridge import start_bridge_from_env
from .db import MAX_MANAGER_ROLES, Database, Scope, Series
from .recurrence import (
    RRULE_GENERATOR_URL,
    ValidationError,
    describe_rule,
    format_offsets,
    search_timezones,
    to_ts,
)
from .scheduler import tick

log = logging.getLogger(__name__)

WELCOME_MESSAGE = "igel_Reminder is here! Set reminders with /reminder"
MAX_SEND_FAILURES = 4  # the first try plus 3 retries on the next loops
MAX_DM_FAILURES = 3  # personal reminders: undelivered DMs in a row before pausing
NOT_HERE_MESSAGE = "This server doesn't have igel_Reminder. Run /reminder in our DM for a personal reminder."
CLEANUP_AFTER_SECONDS = 30 * 24 * 3600
HEALTHY_TICK_AGE = 90  # seconds; three missed 30-second ticks means unhealthy
MAX_DISCONNECTED = 120  # seconds without Discord before the heartbeat stops
DISCORD_LIMIT = 2000

ALLOWED_MENTIONS = discord.AllowedMentions(everyone=True, users=True, roles=True)
NO_MENTIONS = discord.AllowedMentions.none()

REPEAT_CHOICES = [
    app_commands.Choice(name="none (one-time)", value="none"),
    app_commands.Choice(name="daily", value="daily"),
    app_commands.Choice(name="weekly", value="weekly"),
]

PostableChannel = discord.TextChannel | discord.VoiceChannel | discord.Thread
# Raw channel data from Discord (only .id and .mention are used), so the
# filter also works for threads the bot doesn't have cached.
FilterChannel = app_commands.AppCommandChannel | app_commands.AppCommandThread
CHANNEL_FILTER_DM = "`channel` only works in servers. Personal reminders always post here in our DM."


def now_ts() -> int:
    return int(time.time())


def fmt_event(dt: datetime) -> str:
    ts = to_ts(dt)
    return f"{messages.ts_full(ts)} ({messages.ts_relative(ts)})"


def chunk_lines(lines: list[str], limit: int = DISCORD_LIMIT) -> list[str]:
    """Join lines into messages that each fit Discord's 2,000-character limit."""
    chunks, current = [], ""
    for line in lines:
        if current and len(current) + 1 + len(line) > limit:
            chunks.append(current)
            current = line
        else:
            current = f"{current}\n{line}" if current else line
    if current:
        chunks.append(current)
    return chunks


class ConfirmView(discord.ui.View):
    """Two buttons; only the person who ran the command can press them."""

    def __init__(
        self,
        user_id: int,
        confirm_label: str,
        on_confirm: Callable[[discord.Interaction], Awaitable[str]],
        style: discord.ButtonStyle = discord.ButtonStyle.primary,
    ):
        super().__init__(timeout=120)
        self.user_id = user_id
        self.on_confirm = on_confirm
        self.confirm.label = confirm_label
        self.confirm.style = style

    async def interaction_check(self, interaction: discord.Interaction) -> bool:
        if interaction.user.id != self.user_id:
            await interaction.response.send_message("Only the person who ran the command can use these buttons.", ephemeral=True)
            return False
        return True

    @discord.ui.button(label="Confirm")
    async def confirm(self, interaction: discord.Interaction, button: discord.ui.Button):
        self.stop()
        await interaction.response.defer()  # acknowledge the click within 3 seconds
        try:
            text = await self.on_confirm(interaction)
        except ValidationError as e:
            text = str(e)
        await interaction.edit_original_response(content=text, view=None, allowed_mentions=NO_MENTIONS)

    @discord.ui.button(label="Cancel", style=discord.ButtonStyle.secondary)
    async def cancel(self, interaction: discord.Interaction, button: discord.ui.Button):
        self.stop()
        await interaction.response.edit_message(content="Cancelled. Nothing was changed.", view=None)


class ReminderBot(discord.Client):
    def __init__(self, db: Database, test_guild_id: int | None = None, healthcheck_url: str | None = None):
        # Only the guilds intent: no privileged intents, no message content.
        super().__init__(intents=discord.Intents(guilds=True))
        self.db = db
        self.test_guild_id = test_guild_id
        self.healthcheck_url = healthcheck_url
        self.last_good_tick: float | None = None  # time.monotonic() of the last tick that finished cleanly
        self.started_at = time.monotonic()
        self.disconnected_since: float | None = None  # set while the Discord gateway is down
        self.tree = app_commands.CommandTree(self)
        self.tree.add_command(ReminderGroup(self))

    # ------------------------------------------------------------ lifecycle

    async def setup_hook(self) -> None:
        await self.db.open()
        self.bridge_runner = await start_bridge_from_env(self.db)
        # Load the time zone list once now, so autocomplete answers quickly.
        await asyncio.to_thread(search_timezones, "")
        # Commands are registered globally: DMs and user installs only see
        # global commands. If a test server ID is set, clear the server-only
        # copies the first version registered there, so nothing shows twice.
        if self.test_guild_id:
            guild = discord.Object(id=self.test_guild_id)
            self.tree.clear_commands(guild=guild)
            await self.tree.sync(guild=guild)
        await self.tree.sync()
        log.info("Slash commands synced globally")
        self.scheduler_loop.start()
        self.cleanup_loop.start()
        if self.healthcheck_url:
            self.heartbeat_loop.start()

    async def close(self) -> None:
        self.scheduler_loop.cancel()
        self.cleanup_loop.cancel()
        self.heartbeat_loop.cancel()
        if getattr(self, "bridge_runner", None) is not None:
            await self.bridge_runner.cleanup()
        await super().close()
        await self.db.close()

    async def on_connect(self) -> None:
        if self.disconnected_since is not None:
            log.info("Reconnected to Discord after %.0f s", time.monotonic() - self.disconnected_since)
        self.disconnected_since = None

    async def on_resumed(self) -> None:
        await self.on_connect()

    async def on_disconnect(self) -> None:
        if self.disconnected_since is None:
            self.disconnected_since = time.monotonic()
            log.warning("Lost the connection to Discord; reconnecting")

    def gateway_healthy(self) -> bool:
        """Connected to Discord, or only briefly disconnected (reconnects are normal)."""
        if self.is_closed():
            return False
        if self.disconnected_since is None:
            return True
        return time.monotonic() - self.disconnected_since < MAX_DISCONNECTED

    async def on_ready(self) -> None:
        log.info("Logged in as %s (%s) in %d server(s)", self.user, self.user.id, len(self.guilds))
        for guild in self.guilds:
            await self.db.guild_seen(guild.id)
        await self.db.mark_missing_guilds_left({g.id for g in self.guilds}, now_ts())

    async def on_guild_join(self, guild: discord.Guild) -> None:
        if not await self.db.guild_joined(guild.id):
            return
        channel = guild.system_channel
        if channel is None or not channel.permissions_for(guild.me).send_messages:
            return
        try:
            await channel.send(WELCOME_MESSAGE)
            await self.db.mark_welcomed(guild.id)
        except discord.HTTPException:
            log.warning("Could not post the welcome message in %s", guild.id)

    async def on_guild_remove(self, guild: discord.Guild) -> None:
        await self.db.guild_left(guild.id, now_ts())

    # ------------------------------------------------------------ scheduler

    @tasks.loop(seconds=30)
    async def scheduler_loop(self) -> None:
        try:
            for due in await tick(self.db, now_ts()):
                await self.deliver(due)
            self.last_good_tick = time.monotonic()
        except Exception:
            log.exception("Scheduler tick failed")

    def scheduler_healthy(self) -> bool:
        """True if the scheduler finished a tick recently (it runs every 30 s)."""
        return self.last_good_tick is not None and time.monotonic() - self.last_good_tick < HEALTHY_TICK_AGE

    @tasks.loop(seconds=60)
    async def heartbeat_loop(self) -> None:
        """Ping the health check URL, but only while reminders are being
        processed and the bot is connected to Discord. If the bot crashes,
        freezes, loses Discord or the scheduler keeps failing, the pings stop
        and Healthchecks.io sends an alert."""
        if not self.scheduler_healthy():
            starting_up = self.last_good_tick is None and time.monotonic() - self.started_at < HEALTHY_TICK_AGE
            if not starting_up:  # the first tick may simply not have finished yet
                log.warning("Scheduler hasn't completed a tick recently; skipping health check ping")
            return
        if not self.gateway_healthy():
            log.warning("Not connected to Discord; skipping health check ping")
            return
        try:
            timeout = aiohttp.ClientTimeout(total=10)
            async with aiohttp.ClientSession(timeout=timeout) as session:
                async with session.get(self.healthcheck_url) as resp:
                    if resp.status >= 400:
                        log.warning("Health check ping returned HTTP %s", resp.status)
        except Exception as e:  # never let monitoring take the bot down
            log.warning("Health check ping failed: %s", e)

    @heartbeat_loop.before_loop
    async def _heartbeat_wait(self) -> None:
        await self.wait_until_ready()

    @scheduler_loop.before_loop
    async def _wait_ready(self) -> None:
        await self.wait_until_ready()

    @tasks.loop(hours=24)
    async def cleanup_loop(self) -> None:
        gone = await self.db.purge_left_guilds(now_ts() - CLEANUP_AFTER_SECONDS)
        if gone:
            log.info("Deleted data for %d server(s) the bot left over 30 days ago", len(gone))

    async def _get_channel(self, channel_id: int):
        channel = self.get_channel(channel_id)
        if channel is None:
            channel = await self.fetch_channel(channel_id)
        return channel

    async def deliver(self, due) -> None:
        series, send, plan = due.series, due.send, due.plan
        if series.scope_kind == "dm":
            return await self.deliver_dm(due)
        try:
            channel = await self._get_channel(series.channel_id)
            await channel.send(messages.render(series.message, send.event_at), allowed_mentions=ALLOWED_MENTIONS)
        except (discord.HTTPException, discord.ClientException, AttributeError) as e:
            failures = await self.db.record_failure(series.id)
            log.warning("Reminder #%s failed to send (%d/%d): %s", series.id, failures, MAX_SEND_FAILURES, e)
            if failures >= MAX_SEND_FAILURES:
                await self.db.set_status(series.id, "paused")
                await self.notify_paused(series, e)
            return
        event_at, offset, _ = plan.position
        await self.db.save_progress(series.id, event_at, offset, plan.next_send_at, plan.status)

    async def deliver_dm(self, due) -> None:
        """Personal reminders: a DM that can't be delivered is skipped quietly.
        After 3 failures in a row the reminder pauses until its owner resumes it."""
        series, send, plan = due.series, due.send, due.plan
        event_at, offset, _ = plan.position
        try:
            user = self.get_user(series.owner_user_id) or await self.fetch_user(series.owner_user_id)
            await user.send(messages.render(series.message, send.event_at), allowed_mentions=NO_MENTIONS)
        except (discord.HTTPException, discord.ClientException) as e:
            failures = await self.db.record_dm_failure(series.id, event_at, offset, plan.next_send_at, plan.status)
            log.info("DM reminder #%s not delivered (%d in a row): %s", series.id, failures, e)
            if failures >= MAX_DM_FAILURES:
                await self.db.set_status(series.id, "paused")
                log.info("DM reminder #%s paused after %d failed deliveries", series.id, failures)
            return
        await self.db.save_progress(series.id, event_at, offset, plan.next_send_at, plan.status)

    async def notify_paused(self, series: Series, error: Exception) -> None:
        guild = self.get_guild(series.guild_id)
        if guild is None:
            return
        reason = "the channel no longer exists" if isinstance(error, discord.NotFound) else "I don't have permission to post there"
        text = (
            f"Your reminder #{series.number} in **{guild.name}** was paused because I couldn't post in "
            f"<#{series.channel_id}> ({reason}). Fix that, then use `/reminder resume id:{series.number}`, "
            f"or move it with `/reminder edit id:{series.number} channel:`."
        )
        for user_id in (series.created_by, guild.owner_id):
            try:
                member = await guild.fetch_member(user_id)
                await member.send(text)
                return
            except discord.HTTPException:
                continue
        log.warning("Could not DM anyone about paused reminder #%s", series.id)

    # ------------------------------------------------------------ helpers

    async def is_manager(self, member: discord.Member) -> bool:
        if member.guild_permissions.manage_guild:
            return True
        roles = set(await self.db.manager_roles(member.guild.id))
        return any(r.id in roles for r in member.roles)

    async def creators_left(self, guild: discord.Guild, user_ids: set[int]) -> set[int]:
        left = set()
        for uid in user_ids:
            if guild.get_member(uid):
                continue
            try:
                await guild.fetch_member(uid)
            except discord.NotFound:
                left.add(uid)
            except discord.HTTPException:
                pass
        return left


class EditMessageModal(discord.ui.Modal):
    """Pop-up with the reminder's current message, ready to change."""

    def __init__(self, group: "ReminderGroup", scope: Scope, series: Series):
        super().__init__(title=f"Edit reminder #{series.number}", timeout=900)
        self.group = group
        self.scope = scope
        self.number = series.number
        self.text = discord.ui.TextInput(
            label="Message",
            style=discord.TextStyle.paragraph,
            default=series.message,
            max_length=messages.MAX_MESSAGE_LENGTH,
            required=True,
        )
        self.add_item(self.text)

    async def on_submit(self, interaction: discord.Interaction) -> None:
        await self.group.save_message_edit(interaction, self.scope, self.number, self.text.value)

    async def on_error(self, interaction: discord.Interaction, error: Exception) -> None:
        log.exception("Saving the message from the pop-up failed", exc_info=error)
        try:
            await self.group._reply(interaction, "Something went wrong. Please try again.")
        except discord.HTTPException:
            pass


async def timezone_autocomplete(interaction: discord.Interaction, current: str) -> list[app_commands.Choice[str]]:
    return [app_commands.Choice(name=n, value=n) for n in search_timezones(current)]


TIMEZONE_HELP = "Time zone, e.g. UTC or America/New_York (default: the server's, or yours in DMs)"


class ReminderGroup(app_commands.Group):
    def __init__(self, bot: ReminderBot):
        super().__init__(
            name="reminder",
            description="Set and manage reminders",
            # Servers with the bot, the DM with the bot, and (via user install)
            # anywhere the user is. Discord can't limit contexts per install type.
            allowed_contexts=app_commands.AppCommandContext(guild=True, dm_channel=True, private_channel=False),
            allowed_installs=app_commands.AppInstallationType(guild=True, user=True),
        )
        self.bot = bot

    @property
    def db(self) -> Database:
        return self.bot.db

    async def on_error(self, interaction: discord.Interaction, error: app_commands.AppCommandError) -> None:
        log.exception("Command failed", exc_info=error)
        text = "Something went wrong. Please try again."
        try:
            if interaction.response.is_done():
                await interaction.followup.send(text, ephemeral=True)
            else:
                await interaction.response.send_message(text, ephemeral=True)
        except discord.HTTPException:
            pass  # the interaction expired; the error is already logged

    # ------------------------------------------------------------ helpers

    async def _reply(self, interaction: discord.Interaction, text: str, view: discord.ui.View | None = None) -> None:
        """Private reply. Commands defer first (Discord allows only 3 seconds
        for the first answer), so this normally sends follow-ups."""
        chunks = chunk_lines(text.split("\n")) or [""]
        for i, chunk in enumerate(chunks):
            kwargs = {"ephemeral": True, "allowed_mentions": NO_MENTIONS}
            if view is not None and i == len(chunks) - 1:
                kwargs["view"] = view
            if interaction.response.is_done():
                await interaction.followup.send(chunk, **kwargs)
            else:
                await interaction.response.send_message(chunk, **kwargs)

    async def _scope(self, interaction: discord.Interaction, defer: bool = True) -> Scope | None:
        """Which reminders this command works on. In a server the bot isn't in
        (a user-installed command), reply and return None.

        Every command calls this first, so it also defers the response: the
        bot then has 15 minutes instead of 3 seconds to answer. (Opening a
        pop-up must be the first answer, so that path passes defer=False.)"""
        if defer and not interaction.response.is_done():
            await interaction.response.defer(ephemeral=True, thinking=True)
        if interaction.guild_id is None:
            return Scope.dm(interaction.user.id)
        if self.bot.get_guild(interaction.guild_id) is None:
            await self._reply(interaction, NOT_HERE_MESSAGE)
            return None
        return Scope.guild(interaction.guild_id)

    async def _manager_scope(self, interaction: discord.Interaction, defer: bool = True) -> Scope | None:
        """Like _scope, but in a server also requires a reminder manager."""
        scope = await self._scope(interaction, defer)
        if scope is None or scope.is_dm:
            return scope
        if await self.bot.is_manager(interaction.user):
            return scope
        await self._reply(interaction, "Only members with Manage Server or a reminder manager role can do that.")
        return None

    def _check_bot_channel(self, channel: PostableChannel, message: str) -> list[str]:
        """Raise if the bot can't post there; return warnings otherwise."""
        perms = channel.permissions_for(channel.guild.me)
        if not (perms.view_channel and perms.send_messages):
            raise ValidationError(f"I can't post in {channel.mention}. Give me View Channel and Send Messages there.")
        if messages.mentions_everyone(message) and not perms.mention_everyone:
            return [f"Note: I don't have Mention Everyone in {channel.mention}, so @everyone and @here won't ping."]
        return []

    @staticmethod
    def _where(series: Series) -> str:
        return "in your DMs" if series.scope_kind == "dm" else f"in <#{series.channel_id}>"

    def _saved_text(self, title: str, saved: service.Saved, warnings: list[str]) -> str:
        s = saved.series
        lines = [
            f"{title} **#{s.number}** {self._where(s)}: {describe_rule(s.rrule)} at "
            f"{s.dtstart:%H:%M} {s.timezone}, before {format_offsets(s.offsets)} min.",
        ]
        if s.status == "paused":
            lines.append("It's paused; use `/reminder resume` to start it again.")
        if saved.next_events:
            lines.append("Next events:")
            lines += [f"{i}. {fmt_event(e)}" for i, e in enumerate(saved.next_events, 1)]
        else:
            lines.append("There are no more events, so it's finished.")
        if saved.removed_skips:
            lines.append("Removed skips that no longer match an event: " + ", ".join(map(str, saved.removed_skips)))
        if s.scope_kind == "dm" and (messages.mentions_everyone(s.message) or "<@" in s.message):
            lines.append("Note: mentions in personal reminders are shown as text and don't ping anyone.")
        return "\n".join(lines + warnings)

    def _resolve_channel(self, interaction: discord.Interaction, channel) -> PostableChannel:
        channel = channel or interaction.channel
        if not isinstance(channel, (discord.TextChannel, discord.VoiceChannel, discord.Thread)):
            raise ValidationError("Pick a text channel with `channel:`.")
        return channel

    def _edit_checks(self, interaction, scope: Scope, existing: Series, channel, message: str | None):
        """Channel and mention checks for an edit: returns (warnings, can_mention_everyone)."""
        if scope.is_dm:
            if channel is not None:
                raise ValidationError("`channel` only works in servers.")
            return [], True  # mentions don't ping in DMs
        target = channel or interaction.guild.get_channel_or_thread(existing.channel_id)
        if target is None:
            raise ValidationError("The reminder's channel no longer exists. Pick a new one with `channel:`.")
        warnings = self._check_bot_channel(target, message or existing.message)
        return warnings, target.permissions_for(interaction.user).mention_everyone

    async def _open_message_editor(self, interaction: discord.Interaction, number: int) -> None:
        """`/reminder edit id:N` alone: open a pop-up with the current message.
        A pop-up has to be the first answer, so nothing is deferred here."""
        scope = await self._manager_scope(interaction, defer=False)
        if scope is None:
            return
        series = await self.db.get_series(scope, number)
        if series is None:
            return await self._reply(interaction, service.not_found_text(scope, number))
        await interaction.response.send_modal(EditMessageModal(self, scope, series))

    async def save_message_edit(self, interaction: discord.Interaction, scope: Scope, number: int, text: str) -> None:
        """Called when the pop-up's Save is pressed."""
        await interaction.response.defer(ephemeral=True, thinking=True)
        try:
            existing = await self.db.get_series(scope, number)
            if existing is None:
                raise ValidationError(service.not_found_text(scope, number))
            warnings, can_mention = self._edit_checks(interaction, scope, existing, None, text)
            saved = await service.edit(
                self.db, scope=scope, number=number, message=text, can_mention_everyone=can_mention, now=now_ts()
            )
        except ValidationError as e:
            await self._reply(interaction, f"{e}\nNothing was saved. Here's the text you typed, so you can copy it:")
            await interaction.followup.send(f"```\n{text}\n```", ephemeral=True, allowed_mentions=NO_MENTIONS)
            return
        await self._reply(interaction, self._saved_text("Updated reminder", saved, warnings))

    # ------------------------------------------------------------ commands

    @app_commands.command(name="create", description="Create a one-time or repeating reminder")
    @app_commands.describe(
        message="What to post. Mentions go here. {time} = event time, {countdown} = time until it",
        date="First event date, YYYY-MM-DD (in the reminder's time zone)",
        time="Event time, 24-hour HH:MM (in the reminder's time zone)",
        channel="Where to post (default: this channel; not used in DMs)",
        repeat="Leave empty for a one-time reminder",
        every="Every N days or weeks (default 1)",
        days="Weekdays for weekly, e.g. Mon,Wed,Fri (default: the start date's weekday)",
        rrule=f"Advanced: raw RRULE instead of repeat/every/days. Generator: {RRULE_GENERATOR_URL}",
        before="Minutes before the event to post, e.g. 60,15,0 (default 0)",
        timezone=TIMEZONE_HELP,
    )
    @app_commands.choices(repeat=REPEAT_CHOICES)
    @app_commands.autocomplete(timezone=timezone_autocomplete)
    async def create(
        self,
        interaction: discord.Interaction,
        message: str,
        date: str,
        time: str,
        channel: discord.TextChannel | None = None,
        repeat: app_commands.Choice[str] | None = None,
        every: app_commands.Range[int, 1, 365] | None = None,
        days: str | None = None,
        rrule: str | None = None,
        before: str | None = None,
        timezone: str | None = None,
    ):
        scope = await self._manager_scope(interaction)
        if scope is None:
            return
        try:
            warnings: list[str] = []
            if scope.is_dm:
                if channel is not None:
                    raise ValidationError("`channel` only works in servers. Personal reminders post here in our DM.")
                channel_id, can_mention = interaction.channel_id, True  # mentions don't ping in DMs
            else:
                target = self._resolve_channel(interaction, channel)
                warnings = self._check_bot_channel(target, message)
                channel_id = target.id
                can_mention = target.permissions_for(interaction.user).mention_everyone
            saved = await service.create(
                self.db,
                scope=scope,
                channel_id=channel_id,
                user_id=interaction.user.id,
                message=message,
                date_text=date,
                time_text=time,
                repeat=repeat.value if repeat else None,
                every=every,
                days=days,
                rrule=rrule,
                before=before,
                timezone=timezone,
                can_mention_everyone=can_mention,
                now=now_ts(),
            )
        except ValidationError as e:
            return await self._reply(interaction, str(e))
        await self._reply(interaction, self._saved_text("Created reminder", saved, warnings))

    @app_commands.command(name="list", description="List reminders (this server's, or your personal ones in DMs)")
    @app_commands.describe(channel="Only reminders that post in this channel (servers only)")
    async def list_(self, interaction: discord.Interaction, channel: FilterChannel | None = None):
        scope = await self._scope(interaction)
        if scope is None:
            return
        if channel is not None and scope.is_dm:
            return await self._reply(interaction, CHANNEL_FILTER_DM)
        all_series = await self.db.list_series(scope, channel.id if channel else None)
        if not all_series:
            if channel is not None:
                return await self._reply(interaction, f"No reminders post in {channel.mention}.")
            return await self._reply(interaction, "No reminders yet. Create one with `/reminder create`.")
        left = set()
        if not scope.is_dm:
            left = await self.bot.creators_left(interaction.guild, {s.created_by for s in all_series})
        now = now_ts()
        lines = []
        for s in all_series:
            parts = [f"**#{s.number}**"]
            if not scope.is_dm:
                parts.append(f"<#{s.channel_id}>")
            parts.append(f"{describe_rule(s.rrule)} at {s.dtstart:%H:%M} {s.timezone}")
            if s.offsets != [0]:
                parts.append(f"before {format_offsets(s.offsets)}")
            nxt = service.next_event(s, now) if s.status != "done" else None
            parts.append(f"next {messages.ts_full(to_ts(nxt))}" if nxt else "no more events")
            if s.skips:
                parts.append(f"{len(s.skips)} skipped")
            if s.status == "paused":
                parts.append("**Paused**")
            if s.status == "done":
                parts.append("**Finished**")
            if s.created_by in left:
                parts.append("**Creator left**")
            lines.append(" · ".join(parts))
            lines.append(f"> {messages.truncate(s.message)}")
        for chunk in chunk_lines(lines):
            await interaction.followup.send(chunk, ephemeral=True, allowed_mentions=NO_MENTIONS)

    @app_commands.command(name="upcoming", description="Show the next events, numbered for /reminder skip")
    @app_commands.describe(
        id="Reminder ID (leave empty for all)",
        count="How many (default 5, max 25)",
        channel="Only reminders that post in this channel (servers only)",
    )
    async def upcoming(
        self,
        interaction: discord.Interaction,
        id: int | None = None,
        count: app_commands.Range[int, 1, 25] = 5,
        channel: FilterChannel | None = None,
    ):
        scope = await self._scope(interaction)
        if scope is None:
            return
        if channel is not None and scope.is_dm:
            return await self._reply(interaction, CHANNEL_FILTER_DM)
        if channel is not None and id is not None:
            return await self._reply(interaction, "Use either `id` or `channel`, not both.")
        now = now_ts()
        try:
            if id is not None:
                series, events, skipped = await service.upcoming_for_series(
                    self.db, scope=scope, number=id, count=count, now=now
                )
                lines = [f"Next events for **#{series.number}** ({describe_rule(series.rrule)}, {series.timezone}):"]
                if series.status != "active":
                    lines[0] += f" (currently {'paused' if series.status == 'paused' else 'finished'})"
                lines += [f"{i}. {fmt_event(e)}" for i, e in enumerate(events, 1)] or ["No more events."]
                if skipped:
                    lines.append("Skipped: " + ", ".join(map(str, skipped)))
            else:
                events, skipped = await service.upcoming_for_scope(
                    self.db, scope=scope, count=count, now=now, channel_id=channel.id if channel else None
                )
                if scope.is_dm:
                    lines = ["Your next personal reminders:"]
                elif channel is not None:
                    lines = [f"Next events in {channel.mention}:"]
                else:
                    lines = ["Next events in this server:"]
                empty = f"No reminders post in {channel.mention}." if channel is not None else "Nothing scheduled."
                lines += [f"{i}. **#{s.number}** {fmt_event(e)}" for i, (s, e) in enumerate(events, 1)] or [empty]
                if skipped:
                    lines.append("Skipped: " + ", ".join(f"#{s.number} {d}" for s, d in skipped))
        except ValidationError as e:
            return await self._reply(interaction, str(e))
        await self._reply(interaction, "\n".join(lines))

    @app_commands.command(name="edit", description="Change a reminder; all future events follow")
    @app_commands.describe(
        id="Reminder ID. Give only the ID to edit the message in a pop-up",
        message="New text",
        channel="New channel (servers only)",
        date="New start date, YYYY-MM-DD",
        time="New time, HH:MM (keeps the repeat rhythm)",
        repeat="New repeat type (none makes it one-time); give every/days with it",
        every="Every N days or weeks",
        days="Weekdays for weekly, e.g. Mon,Wed,Fri (default: the start date's weekday)",
        rrule=f"Advanced: raw RRULE. Generator: {RRULE_GENERATOR_URL}",
        before="Minutes before the event to post, e.g. 60,15,0",
        timezone="New time zone; keeps the same clock time, read in the new zone",
    )
    @app_commands.choices(repeat=REPEAT_CHOICES)
    @app_commands.autocomplete(timezone=timezone_autocomplete)
    async def edit(
        self,
        interaction: discord.Interaction,
        id: int,
        message: str | None = None,
        channel: discord.TextChannel | None = None,
        date: str | None = None,
        time: str | None = None,
        repeat: app_commands.Choice[str] | None = None,
        every: app_commands.Range[int, 1, 365] | None = None,
        days: str | None = None,
        rrule: str | None = None,
        before: str | None = None,
        timezone: str | None = None,
    ):
        if all(v is None for v in (message, channel, date, time, repeat, every, days, rrule, before, timezone)):
            return await self._open_message_editor(interaction, id)
        scope = await self._manager_scope(interaction)
        if scope is None:
            return
        try:
            existing = await self.db.get_series(scope, id)
            if existing is None:
                raise ValidationError(service.not_found_text(scope, id))
            warnings, can_mention = self._edit_checks(interaction, scope, existing, channel, message)
            kwargs = dict(
                scope=scope,
                number=id,
                message=message,
                channel_id=channel.id if channel else None,
                date_text=date,
                time_text=time,
                repeat=repeat.value if repeat else None,
                every=every,
                days=days,
                rrule=rrule,
                before=before,
                timezone=timezone,
                can_mention_everyone=can_mention,
            )
            preview = await service.edit(self.db, now=now_ts(), save=False, **kwargs)
        except ValidationError as e:
            return await self._reply(interaction, str(e))

        if not preview.needs_confirm:
            saved = await service.edit(self.db, now=now_ts(), **kwargs)
            return await self._reply(interaction, self._saved_text("Updated reminder", saved, warnings))

        async def do_save(_: discord.Interaction) -> str:
            saved = await service.edit(self.db, now=now_ts(), **kwargs)
            return self._saved_text("Updated reminder", saved, warnings)

        text = self._saved_text("This will change reminder", preview, warnings) + "\nSave this change?"
        await self._reply(interaction, text, ConfirmView(interaction.user.id, "Save", do_save))

    @app_commands.command(name="skip", description="Delete specific events but keep the reminder")
    @app_commands.describe(id="Reminder ID", dates="Dates (YYYY-MM-DD) or numbers from /reminder upcoming, comma-separated")
    async def skip(self, interaction: discord.Interaction, id: int, dates: str):
        scope = await self._manager_scope(interaction)
        if scope is None:
            return
        try:
            skipped = await service.skip(self.db, scope=scope, number=id, dates=dates, now=now_ts())
        except service.OneTimeSkip:
            async def do_delete(_: discord.Interaction) -> str:
                await service.delete(self.db, scope=scope, number=id)
                return f"Deleted reminder #{id}."

            view = ConfirmView(interaction.user.id, "Delete", do_delete, discord.ButtonStyle.danger)
            return await self._reply(interaction, f"Reminder #{id} is a one-time reminder. Delete it?", view)
        except ValidationError as e:
            return await self._reply(interaction, str(e))
        await self._reply(interaction, f"Skipped {', '.join(map(str, skipped))} for reminder #{id}. Use `/reminder unskip` to undo.")

    @app_commands.command(name="unskip", description="Restore skipped events")
    @app_commands.describe(id="Reminder ID", dates="Skipped dates to restore (YYYY-MM-DD), comma-separated")
    async def unskip(self, interaction: discord.Interaction, id: int, dates: str):
        scope = await self._manager_scope(interaction)
        if scope is None:
            return
        try:
            restored = await service.unskip(self.db, scope=scope, number=id, dates=dates, now=now_ts())
        except ValidationError as e:
            return await self._reply(interaction, str(e))
        await self._reply(interaction, f"Restored {', '.join(map(str, restored))} for reminder #{id}.")

    @app_commands.command(name="pause", description="Stop a reminder without deleting it")
    @app_commands.describe(id="Reminder ID")
    async def pause(self, interaction: discord.Interaction, id: int):
        scope = await self._manager_scope(interaction)
        if scope is None:
            return
        try:
            await service.pause(self.db, scope=scope, number=id)
        except ValidationError as e:
            return await self._reply(interaction, str(e))
        await self._reply(interaction, f"Paused reminder #{id}. Use `/reminder resume id:{id}` to restart it.")

    @app_commands.command(name="resume", description="Restart a paused reminder (missed events aren't sent)")
    @app_commands.describe(id="Reminder ID")
    async def resume(self, interaction: discord.Interaction, id: int):
        scope = await self._manager_scope(interaction)
        if scope is None:
            return
        try:
            saved = await service.resume(self.db, scope=scope, number=id, now=now_ts())
        except ValidationError as e:
            return await self._reply(interaction, str(e))
        await self._reply(interaction, self._saved_text("Resumed reminder", saved, []))

    @app_commands.command(name="delete", description="Delete a reminder and all its future events")
    @app_commands.describe(id="Reminder ID")
    async def delete(self, interaction: discord.Interaction, id: int):
        scope = await self._manager_scope(interaction)
        if scope is None:
            return
        series = await self.db.get_series(scope, id)
        if series is None:
            where = "among your personal reminders" if scope.is_dm else "in this server"
            return await self._reply(interaction, f"There's no reminder #{id} {where}.")

        async def do_delete(_: discord.Interaction) -> str:
            await service.delete(self.db, scope=scope, number=id)
            return f"Deleted reminder #{id}."

        view = ConfirmView(interaction.user.id, "Delete", do_delete, discord.ButtonStyle.danger)
        text = f"Delete reminder #{id} ({describe_rule(series.rrule)})?\n> {messages.truncate(series.message)}"
        await self._reply(interaction, text, view)

    @app_commands.command(name="settings", description="Default time zone and manager roles")
    @app_commands.describe(
        timezone="Default time zone for new reminders (the server's, or yours in DMs)",
        add_role="Role that may manage reminders (servers only)",
        remove_role="Role to remove (servers only)",
    )
    @app_commands.autocomplete(timezone=timezone_autocomplete)
    async def settings(
        self,
        interaction: discord.Interaction,
        timezone: str | None = None,
        add_role: discord.Role | None = None,
        remove_role: discord.Role | None = None,
    ):
        scope = await self._scope(interaction)
        if scope is None:
            return
        notes = []
        if scope.is_dm:
            if add_role is not None or remove_role is not None:
                notes.append("Manager roles only exist in servers.")
        elif not interaction.user.guild_permissions.manage_guild:
            return await self._reply(interaction, "Only members with Manage Server can change these settings.")

        if timezone is not None:
            try:
                zone = await service.set_default_timezone(self.db, scope, timezone)
                notes.append(f"Default time zone is now {zone}. Existing reminders keep their own zone.")
            except ValidationError as e:
                notes.append(str(e))

        if not scope.is_dm:
            guild_id = scope.id
            if add_role is not None:
                roles = await self.db.manager_roles(guild_id)
                if add_role.id in roles:
                    notes.append(f"{add_role.mention} is already a manager role.")
                elif len(roles) >= MAX_MANAGER_ROLES:
                    notes.append(f"A server can have at most {MAX_MANAGER_ROLES} manager roles. Remove one first.")
                else:
                    await self.db.add_manager_role(guild_id, add_role.id)
                    notes.append(f"Added {add_role.mention}.")
            if remove_role is not None:
                if await self.db.remove_manager_role(guild_id, remove_role.id):
                    notes.append(f"Removed {remove_role.mention}.")
                else:
                    notes.append(f"{remove_role.mention} wasn't a manager role.")
            roles = await self.db.manager_roles(guild_id)
            current = ", ".join(f"<@&{r}>" for r in roles) or "none"
            notes.append(
                f"Manager roles ({len(roles)}/{MAX_MANAGER_ROLES}): {current}. "
                "Members with Manage Server can always manage reminders."
            )
        zone_now = await self.db.default_timezone(scope)
        notes.append(f"{'Your' if scope.is_dm else 'Server'} default time zone: {zone_now}.")
        await self._reply(interaction, "\n".join(notes))
