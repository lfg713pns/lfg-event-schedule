import { test } from "node:test";
import assert from "node:assert/strict";
import { getWeek } from "../js/rules.js";
import { WEEKLY_DEFAULT } from "../js/data.js";
import {
  classifyReminder,
  compareWeek,
  calendarReminderEvents,
  addToWeekly,
  removeFromWeekly,
  rowAndOffset,
} from "../js/reminders.js";

const utc = (y, m, d, h = 0, min = 0) => Date.UTC(y, m - 1, d, h, min);
const sec = (ms) => Math.floor(ms / 1000);

// Bot rules for week 108 (Dec 21-27 2026), built from the real rule list.
function week108Rules() {
  return [
    {
      number: 7,
      message: "@everyone HM in {countdown}",
      status: "active",
      events: [
        [utc(2026, 12, 21, 0, 30), false],
        [utc(2026, 12, 22, 0, 30), false],
        [utc(2026, 12, 23, 0, 30), false],
        [utc(2026, 12, 25, 0, 30), false],
        [utc(2026, 12, 26, 0, 30), false],
      ].map(([ms, skipped]) => ({ eventAt: sec(ms), skipped })),
    },
    {
      number: 15,
      message: "@everyone HM in {countdown}",
      status: "active",
      events: [{ eventAt: sec(utc(2026, 12, 23, 23, 30)), skipped: false }],
    },
    {
      number: 10,
      message: "@everyone Sonic at {time}",
      status: "active",
      events: [{ eventAt: sec(utc(2026, 12, 21, 2, 0)), skipped: false }],
    },
    {
      number: 14,
      message: "@everyone DOA in {countdown}, and party after.",
      status: "active",
      events: [
        { eventAt: sec(utc(2026, 12, 22, 2, 0)), skipped: false },
        { eventAt: sec(utc(2026, 12, 24, 2, 0)), skipped: false },
      ],
    },
    {
      number: 16,
      message: "@everyone Tundra in {countdown}",
      status: "active",
      events: [{ eventAt: sec(utc(2026, 12, 25, 1, 0)), skipped: false }],
    },
    {
      number: 8,
      message: "@everyone DR+Party at {time}",
      status: "active",
      events: [], // next fires Tue Dec 29 02:00 UTC (Off week)
    },
    {
      number: 11,
      message: "@everyone Reservoir War in {countdown}",
      status: "active",
      events: [],
    },
    {
      number: 17,
      message: "@everyone Alliance Clash in {countdown}",
      status: "active",
      events: [],
    },
  ];
}

test("keyword map classifies the bot message texts", () => {
  assert.deepEqual(classifyReminder("@everyone HM in {countdown}"), { kind: "hm" });
  assert.deepEqual(classifyReminder("@everyone DR+Party at {time}"), { kind: "dr" });
  assert.deepEqual(classifyReminder("@everyone Sonic at {time}"), { kind: "sonic" });
  assert.equal(classifyReminder("@everyone DOA in {countdown}, and party after.").kind, "doa");
  assert.deepEqual(classifyReminder("@everyone Reservoir War in {countdown}"), {
    kind: "ww",
    name: "Reservoir War",
  });
  assert.deepEqual(classifyReminder("@everyone Alliance Clash in {countdown}"), {
    kind: "ww",
    name: "Alliance Clash",
  });
  assert.deepEqual(classifyReminder("@everyone Tundra in {countdown}"), {
    kind: "ww",
    name: "Tundra Tussel",
  });
  assert.equal(classifyReminder("Hello there"), null);
});

test("week 108: every calendar-table event matches the bot times", () => {
  const week = getWeek(utc(2026, 12, 21));
  const cal = calendarReminderEvents(week);
  assert.equal(cal.length, 13);
  const optional = cal.filter((e) => e.optional).map((e) => e.name);
  assert.deepEqual(optional, ["Party", "Party", "Sonic"]);

  const { rows } = compareWeek(week, week108Rules());
  assert.equal(rows.length, 13);
  assert.equal(rows.filter((r) => r.state === "matched").length, 10);
  assert.equal(rows.filter((r) => r.state === "no-reminder").length, 3);
  assert.equal(rows.filter((r) => r.state === "time-differs").length, 0);
  assert.equal(rows.filter((r) => r.state === "extra").length, 0);
  assert.equal(rows.filter((r) => r.state === "missing").length, 0);
  assert.deepEqual(
    rows.filter((r) => r.state === "no-reminder").map((r) => r.name).sort(),
    ["Party", "Party", "Sonic"].sort(),
  );
  // Saturday events (Wasteland King / Valiant Conquest) are not checked.
  assert.equal(rows.filter((r) => r.kind === "saturday").length, 0);
  // Thursday HM -0:30 is Wed Dec 23 23:30 UTC, rule #15.
  const thuHm = rows.find((r) => r.kind === "hm" && r.calMs === utc(2026, 12, 23, 23, 30));
  assert.equal(thuHm.ruleNumber, 15);
  // Saturday HM at 00:30 UTC, rule #7.
  const satHm = rows.find((r) => r.kind === "hm" && r.calMs === utc(2026, 12, 26, 0, 30));
  assert.equal(satHm.ruleNumber, 7);
});

test("a skipped bot date shows as skipped, not missing", () => {
  const week = getWeek(utc(2026, 12, 21));
  const rules = week108Rules();
  rules[0].events[1].skipped = true; // Tue Dec 22 00:30 HM
  const { rows } = compareWeek(week, rules);
  const tueHm = rows.find((r) => r.kind === "hm" && r.calMs === utc(2026, 12, 22, 0, 30));
  assert.equal(tueHm.state, "skipped");
  assert.equal(tueHm.ruleNumber, 7);
  assert.equal(rows.filter((r) => r.state === "missing").length, 0);
});

test("time differs, missing and extra rows", () => {
  const week = getWeek(utc(2026, 12, 21));
  const rules = week108Rules();
  // Move Tue HM 21:00 -> 01:30 UTC.
  rules[0].events[1].eventAt = sec(utc(2026, 12, 22, 1, 30));
  // Drop the Tundra War reminder: calendar Water Wars event is missing.
  rules.splice(4, 1);
  // Extra reminder with no calendar event.
  rules.push({
    number: 99,
    message: "@everyone Sonic at {time}",
    status: "active",
    events: [{ eventAt: sec(utc(2026, 12, 23, 3, 0)), skipped: false }],
  });
  const { rows } = compareWeek(week, rules);
  const diff = rows.find((r) => r.state === "time-differs");
  assert.equal(diff.kind, "hm");
  assert.equal(diff.calMs, utc(2026, 12, 22, 0, 30));
  assert.equal(diff.botMs, utc(2026, 12, 22, 1, 30));
  assert.equal(diff.ruleNumber, 7);

  const missing = rows.find((r) => r.state === "missing");
  assert.equal(missing.kind, "ww");
  assert.equal(missing.name, "Tundra Tussel");

  const extra = rows.find((r) => r.state === "extra");
  assert.equal(extra.kind, "sonic");
  assert.equal(extra.ruleNumber, 99);

  // Water Wars keyword must match the week name: Reservoir War rule is extra on a Tundra week.
  const wrongName = week108Rules().filter((r) => r.number !== 16);
  wrongName.push({
    number: 11,
    message: "@everyone Reservoir War in {countdown}",
    status: "active",
    events: [{ eventAt: sec(utc(2026, 12, 25, 1, 0)), skipped: false }],
  });
  const res = compareWeek(week, wrongName);
  assert.equal(res.rows.filter((r) => r.state === "missing" && r.kind === "ww").length, 1);
  assert.equal(res.rows.filter((r) => r.state === "extra" && r.kind === "ww").length, 1);
});

test("Off week 109: DR+Party rules match the calendar (no DOA row)", () => {
  const week = getWeek(utc(2026, 12, 28));
  assert.equal(week.mode, "Off");
  const rules = [
    {
      number: 8,
      message: "@everyone DR+Party at {time}",
      status: "active",
      events: [
        { eventAt: sec(utc(2026, 12, 29, 2, 0)), skipped: false },
        { eventAt: sec(utc(2026, 12, 31, 2, 0)), skipped: false },
      ],
    },
    {
      number: 10,
      message: "@everyone Sonic at {time}",
      status: "active",
      events: [{ eventAt: sec(utc(2026, 12, 28, 2, 0)), skipped: false }],
    },
    {
      number: 7,
      message: "@everyone HM in {countdown}",
      status: "active",
      events: [
        utc(2026, 12, 28, 0, 30),
        utc(2026, 12, 29, 0, 30),
        utc(2026, 12, 30, 0, 30),
        utc(2027, 1, 1, 0, 30),
        utc(2027, 1, 2, 0, 30),
      ].map((ms) => ({ eventAt: sec(ms), skipped: false })),
    },
    {
      number: 9,
      message: "@everyone HM in {countdown}",
      status: "active",
      events: [{ eventAt: sec(utc(2026, 12, 31, 0, 30)), skipped: false }],
    },
    {
      number: 17,
      message: "@everyone Alliance Clash in {countdown}",
      status: "active",
      events: [{ eventAt: sec(utc(2027, 1, 1, 1, 0)), skipped: false }],
    },
  ];
  const { rows } = compareWeek(week, rules);
  assert.equal(rows.filter((r) => r.state === "matched").length, 10);
  assert.equal(rows.filter((r) => r.state === "no-reminder").length, 1);
  assert.equal(rows.filter((r) => r.kind === "saturday").length, 0);
  assert.equal(rows.filter((r) => r.kind === "dr").length, 2);
  assert.equal(rows.filter((r) => r.kind === "ww").length, 1);
  assert.equal(rows.filter((r) => r.kind === "hm").length, 6);
});

test("a bot reminder for the Friday Sonic matches the calendar Friday Sonic", () => {
  const week = getWeek(utc(2026, 12, 21));
  const rules = week108Rules();
  // Example: Reservoir Tournament week. Add a Friday Sonic reminder at 02:00 UTC.
  rules.push({
    number: 98,
    message: "@everyone Sonic at {time}",
    status: "active",
    events: [{ eventAt: sec(utc(2026, 12, 25, 2, 0)), skipped: false }],
  });
  const { rows } = compareWeek(week, rules);
  const friSonic = rows.find((r) => r.kind === "sonic" && r.calMs === utc(2026, 12, 25, 2, 0));
  assert.equal(friSonic.state, "matched");
  assert.equal(friSonic.ruleNumber, 98);
  assert.equal(rows.filter((r) => r.state === "extra").length, 0);
  assert.equal(rows.filter((r) => r.state === "no-reminder").length, 2);
});

test("a Friday Sonic reminder at another time shows as extra, not time differs", () => {
  const week = getWeek(utc(2026, 12, 21));
  const rules = week108Rules();
  rules.push({
    number: 98,
    message: "@everyone Sonic at {time}",
    status: "active",
    events: [{ eventAt: sec(utc(2026, 12, 25, 3, 0)), skipped: false }],
  });
  const { rows } = compareWeek(week, rules);
  const friSonic = rows.find((r) => r.kind === "sonic" && r.calMs === utc(2026, 12, 25, 2, 0));
  assert.equal(friSonic.state, "no-reminder");
  const extra = rows.find((r) => r.state === "extra");
  assert.equal(extra.ruleNumber, 98);
  assert.equal(extra.botMs, utc(2026, 12, 25, 3, 0));
});

test("rowAndOffset finds the reset row and offset in minutes", () => {
  const start = utc(2026, 12, 21);
  assert.deepEqual(rowAndOffset(start, utc(2026, 12, 23, 23, 30)), { row: 3, offsetMinutes: -30 });
  assert.deepEqual(rowAndOffset(start, utc(2026, 12, 22, 2, 0)), { row: 1, offsetMinutes: 120 });

  // Remove the Thursday HM (-0:30) from the Thursday row.
  const base = JSON.parse(JSON.stringify(WEEKLY_DEFAULT));
  const res = removeFromWeekly(base, {
    mode: "ACE",
    resetMode: "Standard",
    weekStart: start,
    instant: utc(2026, 12, 23, 23, 30),
    kind: "hm",
  });
  assert.ok(res.weekly);
  assert.equal(res.weekly.presets.Standard.ACE[3].hm, null);
});

test("add and remove calendar events in the weekly template", () => {
  const start = utc(2026, 12, 21);
  const base = JSON.parse(JSON.stringify(WEEKLY_DEFAULT));
  const opts = { mode: "ACE", resetMode: "Standard", weekStart: start };

  // Remove Wednesday HM (row 2, +0:30).
  let res = removeFromWeekly(base, { ...opts, instant: utc(2026, 12, 23, 0, 30), kind: "hm" });
  assert.ok(res.weekly);
  assert.equal(res.weekly.presets.Standard.ACE[2].hm, null);
  assert.equal(base.presets.Standard.ACE[2].hm, 30, "input weekly is not changed");
  let w = getWeek(start, undefined, res.weekly);
  assert.equal(w.days[2].events.length, 0);

  // Add it back at +1:00.
  res = addToWeekly(res.weekly, { ...opts, instant: utc(2026, 12, 23, 1, 0), kind: "hm" });
  assert.equal(res.weekly.presets.Standard.ACE[2].hm, 60);
  w = getWeek(start, undefined, res.weekly);
  assert.equal(w.days[2].events[0].offsetMinutes, 60);
  assert.equal(w.days[2].events[0].name, "HM");

  // Remove Monday Sonic (row 0, e1).
  res = removeFromWeekly(base, { ...opts, instant: utc(2026, 12, 21, 2, 0), kind: "sonic" });
  assert.equal(res.weekly.presets.Standard.ACE[0].e1, null);

  // Off week: add DR+Party on Tuesday 02:00 UTC (row 1, e1 doa).
  res = removeFromWeekly(base, {
    mode: "Off",
    resetMode: "Standard",
    weekStart: utc(2026, 12, 28),
    instant: utc(2026, 12, 29, 2, 0),
    kind: "dr",
  });
  assert.equal(res.weekly.presets.Standard.Off[1].e1, null);
  res = addToWeekly(res.weekly, {
    mode: "Off",
    resetMode: "Standard",
    weekStart: utc(2026, 12, 28),
    instant: utc(2026, 12, 29, 2, 0),
    kind: "dr",
  });
  assert.deepEqual(res.weekly.presets.Standard.Off[1].e1, { type: "doa", offset: 120 });

  // Removing an event that is not there gives an error.
  res = removeFromWeekly(base, { ...opts, instant: utc(2026, 12, 23, 0, 30), kind: "ww" });
  assert.ok(res.error);
});

test("remove Party after DOA", () => {
  const start = utc(2026, 12, 21);
  const base = JSON.parse(JSON.stringify(WEEKLY_DEFAULT));
  const opts = { mode: "ACE", resetMode: "Standard", weekStart: start };

  // Party after Tuesday DOA (02:30 UTC) for this week only.
  let res = removeFromWeekly(base, { ...opts, instant: utc(2026, 12, 22, 2, 30), kind: "party" });
  assert.ok(res.weekly);
  assert.equal(res.weekly.presets.Standard.ACE[1].e1.noParty, true);
  assert.equal(res.weekly.presets.Standard.ACE[1].e1.offset, 120);
  let w = getWeek(start, undefined, res.weekly);
  const tueKinds = w.days[1].events.map((e) => e.kind);
  assert.deepEqual(tueKinds, ["hm", "doa"]);
  const thuKinds = w.days[3].events.map((e) => e.kind);
  assert.deepEqual(thuKinds, ["hm", "doa", "party"]);

  // Adding the DOA reminder again brings the Party back.
  res = addToWeekly(res.weekly, { ...opts, instant: utc(2026, 12, 22, 2, 30), kind: "doa" });
  assert.ok(res.weekly);
  assert.equal(res.weekly.presets.Standard.ACE[1].e1.noParty, undefined);
  res = addToWeekly(base, { ...opts, instant: utc(2026, 12, 22, 2, 0), kind: "doa" });
  assert.equal(res.weekly.presets.Standard.ACE[1].e1.noParty, undefined);

  // The Saturday event is still in the calendar table, but is not checked by the card.
  assert.equal(getWeek(start).days[6].events[0].name, "Wasteland King");

  // Party remove does not work on an Off week.
  res = removeFromWeekly(base, {
    mode: "Off",
    resetMode: "Standard",
    weekStart: utc(2026, 12, 28),
    instant: utc(2026, 12, 29, 2, 30),
    kind: "party",
  });
  assert.ok(res.error);
});
