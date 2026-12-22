// Static game data and editable rules, taken from the master sheet.

// Reference date M1: 11/24/2024 0:00:00.
export const REFERENCE_DATE_UTC = Date.UTC(2024, 10, 24);
// Game weeks start Monday 00:00 UTC. Nov 25 2024 is the Monday after the reference date.
export const GAME_EPOCH_UTC = Date.UTC(2024, 10, 25);

export const DAY_MS = 86400000;
export const WEEK_MS = 7 * DAY_MS;

// Weekly events: editable names and time slots (default from the schedule_preset sheet).
// Preset rows follow the ET date label of the reset day (Sun..Sat), like the sheet.
// Row 0 is the Monday 00:00 UTC reset. Offsets are minutes from reset (00:00 UTC); negative is before reset.
// Each preset row: { hm, e1, e2 }.
//   hm: minutes or null (no HM that day).
//   e1 / e2: null or { type, offset, name }:
//     "sonic"  -> names.sonic
//     "doa"    -> ACE week: names.doa, then names.party 30 minutes later; Off week: names.dr
//     "ww"     -> Water Wars name for the week: names.ww[week mod 3]
//     "custom" -> literal text in name
export const WEEKLY_DEFAULT = {
  names: {
    hm: "HM",
    sonic: "Sonic",
    doa: "DOA",
    party: "Party",
    dr: "DR+Party",
    saturday: { ACE: "Wasteland King", Off: "Valiant Conquest" },
    ww: ["Tundra Tussel", "Alliance Clash", "Reservoir War"],
    rss: ["Wood", "Steel", "Gas", "Food"],
    showdown: ["ShowDown", "Post-SD", "Pre-SD"],
  },
  presets: {
    Standard: {
      ACE: [
        { hm: 30, e1: { type: "sonic", offset: 120 }, e2: null },
        { hm: 30, e1: { type: "doa", offset: 120 }, e2: null },
        { hm: 30, e1: null, e2: null },
        { hm: -30, e1: { type: "doa", offset: 120 }, e2: null },
        { hm: 30, e1: { type: "ww", offset: 60 }, e2: { type: "sonic", offset: 120 } },
        { hm: 30, e1: null, e2: null },
        { hm: null, e1: null, e2: null },
      ],
      Off: [
        { hm: 30, e1: { type: "sonic", offset: 120 }, e2: null },
        { hm: 30, e1: { type: "doa", offset: 120 }, e2: null },
        { hm: 30, e1: null, e2: null },
        { hm: 30, e1: { type: "doa", offset: 120 }, e2: null },
        { hm: 30, e1: { type: "ww", offset: 60 }, e2: { type: "sonic", offset: 120 } },
        { hm: 30, e1: null, e2: null },
        { hm: null, e1: null, e2: null },
      ],
    },
    DST: {
      ACE: [
        { hm: 30, e1: { type: "sonic", offset: 60 }, e2: null },
        { hm: 30, e1: { type: "doa", offset: 60 }, e2: null },
        { hm: 30, e1: null, e2: null },
        { hm: -30, e1: { type: "doa", offset: 60 }, e2: null },
        { hm: 30, e1: { type: "ww", offset: 60 }, e2: { type: "sonic", offset: 120 } },
        { hm: 30, e1: null, e2: null },
        { hm: null, e1: null, e2: null },
      ],
      Off: [
        { hm: 30, e1: { type: "sonic", offset: 60 }, e2: null },
        { hm: 30, e1: { type: "doa", offset: 60 }, e2: null },
        { hm: 30, e1: null, e2: null },
        { hm: 30, e1: { type: "doa", offset: 60 }, e2: null },
        { hm: 30, e1: { type: "ww", offset: 60 }, e2: { type: "sonic", offset: 120 } },
        { hm: 30, e1: null, e2: null },
        { hm: null, e1: null, e2: null },
      ],
    },
  },
};

// Sunday mail note for ShowDown weeks.
export const SHOWDOWN_NOTES = {
  ShowDown: "***SHOWDOWN WEEK***\nGet your 10min timers ready!",
};

// ACE Events list, column N (N2:N10), for ACE and Off weeks.
export const EVENT_LISTS = {
  ACE: {
    title: "ACE Events",
    days: [
      "Day1: Hero/Nanoweapon",
      "Day2: Build&Research",
      "Day3: Stam,AP,RSS,Sim",
      "Day4: (BL)/Solider Training",
      "Day5: (BL)/Bioenhancer&Gear Refiner\n&Mecha Mat.",
      "Day6: (BL)/Gear&Chip&Module&Cube",
      "Day7: Build&Research&Train",
    ],
  },
  Off: {
    title: "Improve Might Series Events",
    days: [
      "Day1: Hero/(Joy Spins)",
      "Day2: Build,Tech,Train Speedups&Joy Spins",
      "Day3: Gear&Joy Spins/Core&Curio",
      "Day4: (BL)/Nova&Module&Pets",
      "Day5: (BL)/Bioenhancer&Mark of Glory&\nMecha Module",
      "Day6: (BL)/Diamond",
      "Day7: Chip&Cube",
    ],
  },
};

// Special events. Week-based and data-driven so admin can edit them later.
// mode: "ACE", "Off" or "Any".
// rotation: { cycle, residue } checked against the week index; null = every week of that mode.
// offsetMinutes: minutes after the week start (Monday 00:00 UTC).
// lengthDays: 3 (Mon~Wed) or 7 (full week).
// note: text shown after the event in the mail, if any.
export const SPECIAL_EVENTS = [
  {
    id: "scavenger-hideout",
    name: "Scavenger Hideout",
    mode: "ACE",
    rotation: { cycle: 4, residue: 0 },
    offsetMinutes: 0,
    lengthDays: 3,
    note: "",
  },
  {
    id: "firefly-trial",
    name: "Firefly Trial",
    mode: "ACE",
    rotation: { cycle: 4, residue: 2 },
    offsetMinutes: 0,
    lengthDays: 3,
    note: "",
  },
  {
    id: "flag-capture",
    name: "Flag Capture",
    mode: "ACE",
    rotation: null,
    offsetMinutes: 0,
    lengthDays: 7,
    note: "Temporary boosts like Mega March and Troop ATK DO work for this one. So make sure to have your talent set to military when you modify your troops",
  },
  {
    id: "alliance-trial",
    name: "Alliance Trial",
    mode: "Off",
    rotation: null,
    offsetMinutes: 0,
    lengthDays: 3,
    note: "",
  },
  {
    id: "apex",
    name: "Apex",
    mode: "Off",
    rotation: null,
    offsetMinutes: 0,
    lengthDays: 7,
    note: "Temporary boosts like Mega March and Troop ATK DO NOT work for this one. But make sure to have your talent set to military when you sign up.",
  },
];
