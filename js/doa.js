// DOA Teams: 5 teams with names and members, and the alliance mail text.

// Built-in copy from the DOA Teams sheet. Used until the list is saved in the admin page.
export const DEFAULT_DOA_TEAMS = [
  {
    name: "Blaq Gerard",
    members: [
      "Blaq", "Gerard1982", "Cherry", "Murraybill", "Lilac", "joey", "Sabrina",
      "Dcell131", "Dosequisxx", "LTrain83", "Notorious", "Can I Kick It", "Sno", "LadyHL",
    ],
  },
  {
    name: "Chocolate Balls",
    members: [
      "BalsOut", "Tres", "niq", "Big Loco", "midnitemenace", "JWD2525", "TBH",
      "Cdr. Mimi", "Duff103", "Liz-Rose", "Pdx Jer Bear", "Yena", "tr0ll", "Ak47Don",
    ],
  },
  {
    name: "Dingo Style",
    members: [
      "Dingo", "Bobby Style", "Granger Island", "TombGuard21", "Dredd357", "Queen of Nothing",
      "WD", "Caramel Lana", "Dwalin-AZ", "Kramnot125", "Ren_Lo", "Walkerd24", "lix", "McDucky Noodle",
    ],
  },
  {
    name: "WACKO igel",
    members: [
      "igel", "Wacko", "Sweetkush69", "Penn333", "fAt bOy", "Madkar", "21 Guns Blazin",
      "CaptainArcher", "Faithful Steward", "justToast", "Rue the Day", "VicKY", "Tals", "WWZ_Miklo",
    ],
  },
  {
    name: "Joker Dev",
    members: [
      "Joker", "Dev", "Gen_OBIWAN_john", "Ghost", "B Heff", "thirty-one", "Brother Grim",
      "BobbyBravo!", "ImENT", "Interro_Liv", "SPIRIT", "SYMLE", "PRINCE SIVAD",
    ],
  },
];

// Trim names and members, drop blank members.
export function normalizeTeams(teams) {
  return (teams || []).map((t) => ({
    name: String(t?.name ?? "").trim(),
    members: (t?.members || []).map((m) => String(m ?? "").trim()).filter(Boolean),
  }));
}

// Returns an error text, or "" when the list is fine.
export function validateTeams(teams) {
  const list = normalizeTeams(teams);
  if (!list.length) return "Add at least one team.";
  const teamNames = new Set();
  const memberTeam = new Map();
  for (const team of list) {
    if (!team.name) return "Every team needs a name.";
    const nameKey = team.name.toLowerCase();
    if (teamNames.has(nameKey)) return `Two teams have the name "${team.name}". Use different names.`;
    teamNames.add(nameKey);
    for (const member of team.members) {
      const memberKey = member.toLowerCase();
      if (memberTeam.has(memberKey)) {
        const other = memberTeam.get(memberKey);
        if (other === team.name) return `"${member}" is listed twice in "${team.name}".`;
        return `"${member}" is in two teams: "${other}" and "${team.name}".`;
      }
      memberTeam.set(memberKey, team.name);
    }
  }
  return "";
}

// Move one name between two lists (a team list or the Temp list).
// toMember = index to insert before; null = add at the end of the target list.
export function moveName(source, fromMember, target, toMember = null) {
  if (!Array.isArray(source) || !Array.isArray(target)) return;
  if (fromMember < 0 || fromMember >= source.length) return;
  const [item] = source.splice(fromMember, 1);
  let idx = toMember == null ? target.length : toMember;
  if (toMember != null && source === target && fromMember < toMember) idx -= 1;
  idx = Math.max(0, Math.min(idx, target.length));
  target.splice(idx, 0, item);
}

// Move one member to another team, or to another place in the same team.
// toMember = index to insert before; null = add at the end of the team.
export function moveMember(teams, fromTeam, fromMember, toTeam, toMember = null) {
  const source = teams?.[fromTeam]?.members;
  const target = teams?.[toTeam]?.members;
  if (!source || !target) return teams;
  moveName(source, fromMember, target, toMember);
  return teams;
}

// Same output as the sheet formula: teams separated by a blank line,
// each block "Team <name>:" then one member per line.
export function buildDoaMailText(teams) {
  return normalizeTeams(teams)
    .filter((t) => t.name)
    .map((t) => `Team ${t.name}:\n${t.members.join("\n")}`)
    .join("\n\n");
}
