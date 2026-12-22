import { test } from "node:test";
import assert from "node:assert/strict";
import { getWeek, getStatus, fmtOffset, weekStartUtc, weekIndex, usDstStatus, buildScheduleCopy, buildGameEventsCopy } from "../js/rules.js";

const utc = (y, m, d, h = 0, min = 0) => Date.UTC(y, m - 1, d, h, min);

test("offset format matches the sheet", () => {
  assert.equal(fmtOffset(30), "+0:30");
  assert.equal(fmtOffset(-30), "-0:30");
  assert.equal(fmtOffset(120), "+2:00");
  assert.equal(fmtOffset(90), "+1:30");
});

test("week 108 (Dec 21 2026) matches the sheet extract", () => {
  const w = getWeek(utc(2026, 12, 21));
  assert.equal(w.week, 108);
  assert.equal(w.mode, "ACE");
  assert.equal(w.resetMode, "Standard");
  assert.equal(w.rss, "Wood");
  assert.equal(w.showdown, "ShowDown");
  assert.equal(w.wwName, "Tundra Tussel");
  assert.equal(w.mailTitle, "LFG Event Schedule 12-20 thru 12-26");

  assert.deepEqual(
    w.days.map((d) => d.line),
    [
      "Sun. (12/20) Reset +0:30 HM\nReset +2:00 Sonic",
      "Mon. (12/21) Reset +0:30 HM\nReset +2:00 DOA\nReset +2:30 Party",
      "Tue. (12/22) Reset +0:30 HM",
      "Wed. (12/23) Reset -0:30 HM\nReset +2:00 DOA\nReset +2:30 Party",
      "Thu. (12/24) Reset +0:30 HM\nReset +1:00 Tundra Tussel\nReset +2:00 Sonic",
      "Fri. (12/25) Reset +0:30 HM",
      "Sat. (12/26) Wasteland King",
    ],
  );

  assert.deepEqual(
    w.specialEvents.map((e) => e.name),
    ["Scavenger Hideout", "Flag Capture"],
  );
  const [scav, flag] = w.specialEvents;
  assert.equal(scav.startsAt, utc(2026, 12, 21));
  assert.equal(scav.endsAt, utc(2026, 12, 24));
  assert.equal(scav.rangeLabel, "Mon~Wed");
  assert.equal(flag.startsAt, utc(2026, 12, 21));
  assert.equal(flag.endsAt, utc(2026, 12, 28));
  assert.equal(flag.rangeLabel, "All week");
  assert.match(flag.note, /^Temporary boosts like Mega March/);

  assert.deepEqual(
    w.days[1].events.map((e) => `${e.offsetMinutes}:${e.name}`),
    ["30:HM", "120:DOA", "150:Party"],
  );
  assert.deepEqual(
    w.days[6].events.map((e) => `${e.offsetMinutes}:${e.name}`),
    ["null:Wasteland King"],
  );
  assert.equal(w.eventList.title, "ACE Events");
  assert.equal(w.eventList.days[0], "Day1: Hero/Nanoweapon");
  assert.equal(w.eventList.days[4], "Day5: (BL)/Bioenhancer&Gear Refiner\n&Mecha Mat.");
  assert.equal(w.eventList.days[6], "Day7: Build&Research&Train");
  assert.equal(w.showdownNote, "***SHOWDOWN WEEK***\nGet your 10min timers ready!");
});

test("rotation and status around the current week", () => {
  const w106 = getWeek(utc(2026, 12, 7));
  assert.equal(w106.week, 106);
  assert.equal(w106.mode, "ACE");
  assert.equal(w106.rss, "Gas");
  assert.equal(w106.showdown, "Post-SD");
  assert.deepEqual(w106.specialEvents.map((e) => e.name), ["Firefly Trial", "Flag Capture"]);

  const w107 = getWeek(utc(2026, 12, 14));
  assert.equal(w107.week, 107);
  assert.equal(w107.mode, "Off");
  assert.equal(w107.rss, "Food");
  assert.equal(w107.showdown, "Pre-SD");
  assert.equal(w107.wwName, "Reservoir War");
  assert.deepEqual(w107.specialEvents.map((e) => e.name), ["Alliance Trial", "Apex"]);
  assert.equal(w107.specialEvents[1].rangeLabel, "All week");
  assert.equal(
    w107.specialEvents[1].note,
    "Temporary boosts like Mega March and Troop ATK DO NOT work for this one. But make sure to have your talent set to military when you sign up.",
  );
  assert.equal(w107.days[1].line, "Mon. (12/14) Reset +0:30 HM\nReset +2:00 DR+Party");
  assert.equal(w107.days[3].line, "Wed. (12/16) Reset +0:30 HM\nReset +2:00 DR+Party");
  assert.equal(w107.days[6].line, "Sat. (12/19) Valiant Conquest");
  assert.equal(w107.eventList.title, "Improve Might Series Events");
  assert.equal(w107.eventList.days[3], "Day4: (BL)/Nova&Module&Pets");
  assert.equal(w107.eventList.days[4], "Day5: (BL)/Bioenhancer&Mark of Glory&\nMecha Module");
  assert.equal(w107.showdownNote, "");

  const w109 = getWeek(utc(2026, 12, 28));
  assert.equal(w109.week, 109);
  assert.equal(w109.mode, "Off");
  assert.equal(w109.rss, "Steel");
  assert.equal(w109.showdown, "Post-SD");

  const w110 = getWeek(utc(2027, 1, 4));
  assert.equal(w110.week, 110);
  assert.equal(w110.mode, "ACE");
  assert.equal(w110.rss, "Gas");
  assert.equal(w110.showdown, "Pre-SD");
  assert.deepEqual(w110.specialEvents.map((e) => e.name), ["Firefly Trial", "Flag Capture"]);
});

test("DST presets switch for U.S. summer weeks", () => {
  const summer = getWeek(utc(2026, 7, 6, 12));
  assert.equal(summer.resetMode, "DST");
  assert.match(summer.days[0].text, /Reset \+0:30 HM\nReset \+1:00 Sonic/);
  assert.match(summer.days[1].text, /Reset \+1:00 DOA\nReset \+1:30 Party/);

  // DST starts 2nd Sunday March 2026 (Mar 8) at 02:00 ET.
  assert.equal(usDstStatus(utc(2026, 3, 8, 6, 59)), "Standard");
  assert.equal(usDstStatus(utc(2026, 3, 8, 7, 0)), "DST");
  // DST ends 1st Sunday November 2026 (Nov 1) at 02:00 ET.
  assert.equal(usDstStatus(utc(2026, 11, 1, 5, 59)), "DST");
  assert.equal(usDstStatus(utc(2026, 11, 1, 6, 0)), "Standard");
  // Week of Nov 2 2026 is Standard, week of Mar 9 2026 is DST.
  assert.equal(getWeek(utc(2026, 11, 2)).resetMode, "Standard");
  assert.equal(getWeek(utc(2026, 3, 9)).resetMode, "DST");
});

test("week start is Monday 00:00 UTC", () => {
  assert.equal(weekStartUtc(utc(2026, 12, 21, 0, 0)), utc(2026, 12, 21));
  assert.equal(weekStartUtc(utc(2026, 12, 27, 23, 59)), utc(2026, 12, 21));
  assert.equal(weekStartUtc(utc(2026, 12, 28, 0, 0)), utc(2026, 12, 28));
  assert.equal(weekIndex(utc(2026, 12, 21)), 108);
  // Same week at the instant in the sheet extract (Mon Dec 21 2026 03:25 UTC).
  assert.equal(getWeek(utc(2026, 12, 21, 3, 25)).week, 108);
});

test("status cells at the sheet extract time (Mon Dec 21 2026 03:25 UTC)", () => {
  const s = getStatus(utc(2026, 12, 21, 3, 25));
  assert.equal(s.prisonTrial, true);
  assert.equal(s.diamondShop, "1 week(s) to\nSV Diamond Shop");

  const next = getStatus(utc(2026, 12, 22, 3, 25));
  assert.equal(next.prisonTrial, false);
  assert.equal(next.diamondShop, "1 week(s) to\nSV Diamond Shop");

  const shop = getStatus(utc(2026, 12, 30, 3, 25));
  assert.equal(shop.prisonTrial, true);
  assert.equal(shop.diamondShop, "SV Diamond Shop");
});

test("special-event rotation and labels stay on track over time", () => {
  // Week 112 = Jan 18 2027 (ACE, 112 mod 4 = 0) -> Scavenger Hideout again.
  const w112 = getWeek(utc(2027, 1, 18));
  assert.equal(w112.week, 112);
  assert.equal(w112.mode, "ACE");
  assert.deepEqual(w112.specialEvents.map((e) => e.name), ["Scavenger Hideout", "Flag Capture"]);
  assert.equal(w112.specialEvents[0].rangeLabel, "Mon~Wed");
  assert.equal(w112.specialEvents[1].rangeLabel, "All week");

  // Week 114 = Feb 1 2027 (ACE, 114 mod 4 = 2) -> Firefly Trial.
  const w114 = getWeek(utc(2027, 2, 1));
  assert.equal(w114.mode, "ACE");
  assert.deepEqual(w114.specialEvents.map((e) => e.name), ["Firefly Trial", "Flag Capture"]);

  // Week 111 = Jan 11 2027 (Off, 111 mod 4 = 3) -> Off events only.
  const w111 = getWeek(utc(2027, 1, 11));
  assert.equal(w111.mode, "Off");
  assert.deepEqual(w111.specialEvents.map((e) => e.name), ["Alliance Trial", "Apex"]);
  assert.equal(w111.specialEvents[0].rangeLabel, "Mon~Wed");
});

test("admin list changes: pause, add, one-week and from-week ranges", () => {
  const base = getWeek(utc(2026, 12, 21)).specialEvents;
  const list = [
    { id: "a", name: "Scavenger Hideout", mode: "ACE", rotation: { cycle: 4, residue: 0 }, offsetMinutes: 0, lengthDays: 3, note: "" },
    { id: "b", name: "Flag Capture", mode: "ACE", rotation: null, offsetMinutes: 0, lengthDays: 7, note: "note", paused: true },
    { id: "c", name: "Extra Trial", mode: "Any", rotation: null, offsetMinutes: 0, lengthDays: 3, note: "", fromWeek: 109, toWeek: 109 },
    { id: "d", name: "Night Siege", mode: "Off", rotation: null, offsetMinutes: 1440 + 120, lengthDays: 1, note: "", fromWeek: 109 },
  ];
  assert.equal(base.length, 2);

  // Paused Flag Capture is gone in week 108.
  const w108 = getWeek(utc(2026, 12, 21), list);
  assert.deepEqual(w108.specialEvents.map((e) => e.name), ["Scavenger Hideout"]);

  // Extra Trial shows only in week 109; Night Siege starts in week 109 at Tue 02:00 UTC.
  const w109 = getWeek(utc(2026, 12, 28), list);
  assert.deepEqual(w109.specialEvents.map((e) => e.name), ["Extra Trial", "Night Siege"]);
  const siege = w109.specialEvents[1];
  assert.equal(siege.startsAt, utc(2026, 12, 29, 2, 0));
  assert.equal(siege.endsAt, utc(2026, 12, 30, 2, 0));
  assert.equal(siege.rangeLabel, "Tue~Tue");

  // Week 110 is ACE: one-week event and Off-mode event are both gone.
  const w110 = getWeek(utc(2027, 1, 4), list);
  assert.deepEqual(w110.specialEvents.map((e) => e.name), []);
  // Week 111 is Off: from-week Night Siege still applies, one-week Extra Trial does not.
  const w111 = getWeek(utc(2027, 1, 11), list);
  assert.deepEqual(w111.specialEvents.map((e) => e.name), ["Night Siege"]);
});

test("mail title crosses the year cleanly", () => {
  const w = getWeek(utc(2026, 12, 28));
  assert.equal(w.week, 109);
  assert.equal(w.mailTitle, "LFG Event Schedule 12-27 thru 01-02");
  assert.equal(w.days[0].label, "Sun. (12/27)");
  assert.equal(w.days[6].label, "Sat. (1/2)");
});

test("DST weeks switch on the correct Monday", () => {
  // DST starts Sun Mar 8 2026. Week of Mar 2 is Standard; week of Mar 9 is DST.
  assert.equal(getWeek(utc(2026, 3, 2)).resetMode, "Standard");
  assert.equal(getWeek(utc(2026, 3, 9)).resetMode, "DST");
  // DST ends Sun Nov 1 2026. Week of Oct 26 is DST; week of Nov 2 is Standard.
  assert.equal(getWeek(utc(2026, 10, 26)).resetMode, "DST");
  assert.equal(getWeek(utc(2026, 11, 2)).resetMode, "Standard");
  // Every day line in a week uses the same preset.
  const w = getWeek(utc(2026, 3, 9));
  assert.equal(w.days[6].line, "Sat. (3/14) Valiant Conquest");
  assert.equal(w.days[3].text, "Reset +0:30 HM\nReset +1:00 DR+Party");
  // Week 68 = Mar 16 2026 (ACE, DST): Wednesday uses the DST ACE preset.
  const ace = getWeek(utc(2026, 3, 16));
  assert.equal(ace.mode, "ACE");
  assert.match(ace.days[3].text, /^Reset -0:30 HM\nReset \+1:00 DOA\nReset \+1:30 Party$/);
});

test("weekly events can be changed: names, water wars, RSS, Showdown, slots", async () => {
  const { defaultWeekly } = await import("../js/store.js");
  const w = defaultWeekly();
  w.names.hm = "Holy Might";
  w.names.sonic = "Sonic Blast";
  w.names.dr = "DR Party";
  w.names.ww[0] = "Ice War";
  w.names.rss[0] = "Woody";
  w.names.showdown[0] = "SD Week";
  w.names.saturday = { ACE: "WK Night", Off: "VC Night" };
  // Week 108 (Standard, ACE): Sunday Sonic at +1:30, Thursday Water Wars at +0:45, Friday extra custom event at +3:00.
  w.presets.Standard.ACE[0].e1.offset = 90;
  w.presets.Standard.ACE[4].e1.offset = 45;
  w.presets.Standard.ACE[5].e2 = { type: "custom", offset: 180, name: "New Thing" };
  // DST ACE Sunday Sonic at +0:30.
  w.presets.DST.ACE[0].e1.offset = 30;

  const ace = getWeek(utc(2026, 12, 21), undefined, w);
  assert.equal(ace.wwName, "Ice War");
  assert.equal(ace.rss, "Woody");
  assert.equal(ace.showdown, "SD Week");
  assert.equal(ace.showdownNote, "***SHOWDOWN WEEK***\nGet your 10min timers ready!");
  assert.equal(ace.days[0].line, "Sun. (12/20) Reset +0:30 Holy Might\nReset +1:30 Sonic Blast");
  assert.equal(ace.days[4].line, "Thu. (12/24) Reset +0:30 Holy Might\nReset +0:45 Ice War\nReset +2:00 Sonic Blast");
  assert.equal(ace.days[5].line, "Fri. (12/25) Reset +0:30 Holy Might\nReset +3:00 New Thing");
  assert.equal(ace.days[6].line, "Sat. (12/26) WK Night");

  const off = getWeek(utc(2026, 12, 14), undefined, w);
  assert.equal(off.rss, "Food");
  assert.equal(off.wwName, "Reservoir War");
  assert.equal(off.days[1].line, "Mon. (12/14) Reset +0:30 Holy Might\nReset +2:00 DR Party");
  assert.equal(off.days[6].line, "Sat. (12/19) VC Night");

  const summer = getWeek(utc(2026, 7, 6, 12), undefined, w);
  assert.equal(summer.resetMode, "DST");
  assert.equal(summer.mode, "ACE");
  assert.equal(summer.days[0].text, "Reset +0:30 Holy Might\nReset +0:30 Sonic Blast");

  // The default table is not changed by the edits above.
  const def = getWeek(utc(2026, 12, 21));
  assert.equal(def.days[0].line, "Sun. (12/20) Reset +0:30 HM\nReset +2:00 Sonic");
  assert.equal(def.wwName, "Tundra Tussel");
  assert.equal(def.rss, "Wood");
});

test("Copy Game Events matches formula N2 + N4:N10", () => {
  const ace = getWeek(utc(2026, 12, 21));
  assert.equal(
    buildGameEventsCopy(ace),
    [
      "ACE Events:",
      "Day1: Hero/Nanoweapon",
      "Day2: Build&Research",
      "Day3: Stam,AP,RSS,Sim",
      "Day4: (BL)/Solider Training",
      "Day5: (BL)/Bioenhancer&Gear Refiner\n&Mecha Mat.",
      "Day6: (BL)/Gear&Chip&Module&Cube",
      "Day7: Build&Research&Train",
    ].join("\n"),
  );

  const off = getWeek(utc(2026, 12, 28));
  const text = buildGameEventsCopy(off);
  assert.ok(text.startsWith("Improve Might Series Events:\nDay1: Hero/(Joy Spins)\n"));
  assert.ok(text.endsWith("\nDay7: Chip&Cube"));
});

test("Copy Schedule matches the sheet formula text and order", () => {
  const ace = getWeek(utc(2026, 12, 21));
  assert.equal(
    buildScheduleCopy(ace),
    [
      "LFG Event Schedule 12-20 thru 12-26",
      "",
      "Sun. (12/20)",
      "Reset +0:30 HM",
      "Reset +2:00 Sonic",
      "",
      "Mon. (12/21)",
      "Reset +0:30 HM",
      "Reset +2:00 DOA",
      "Reset +2:30 Party",
      "",
      "Tue. (12/22)",
      "Reset +0:30 HM",
      "",
      "Wed. (12/23)",
      "Reset -0:30 HM",
      "Reset +2:00 DOA",
      "Reset +2:30 Party",
      "",
      "Thu. (12/24)",
      "Reset +0:30 HM",
      "Reset +1:00 Tundra Tussel",
      "Reset +2:00 Sonic",
      "",
      "Fri. (12/25)",
      "Reset +0:30 HM",
      "",
      "Sat. (12/26)",
      "Wasteland King",
      "",
      "Special Events of the Week",
      "~Scavenger Hideout  Mon~Wed",
      "~Flag Capture-Temporary boosts like Mega March and Troop ATK DO work for this one. So make sure to have your talent set to military when you modify your troops",
      "",
      "***SHOWDOWN WEEK***",
      "Get your 10min timers ready!",
      "",
      "Alliance RSS: Wood",
    ].join("\n"),
  );

  const off = getWeek(utc(2026, 12, 28));
  const text = buildScheduleCopy(off);
  assert.ok(text.startsWith("LFG Event Schedule 12-27 thru 01-02\n\nSun. (12/27)\n"));
  assert.match(
    text,
    /Special Events of the Week\n~Alliance Trial  Mon~Wed\n~Apex-Temporary boosts like Mega March and Troop ATK DO NOT work for this one\. But make sure to have your talent set to military when you sign up\./,
  );
  assert.match(
    text,
    /\n\nSuper Value Diamond Shop this weekend\. Remember to save your diamonds for that\n\nAlliance RSS: Steel$/,
  );
});
