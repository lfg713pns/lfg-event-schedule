import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_DOA_TEAMS,
  normalizeTeams,
  validateTeams,
  buildDoaMailText,
} from "../js/doa.js";

test("buildDoaMailText matches the sheet formula output", () => {
  const teams = [
    { name: "Alpha", members: ["one", "two"] },
    { name: "Beta", members: ["three"] },
    { name: "Empty", members: [] },
  ];
  assert.equal(
    buildDoaMailText(teams),
    "Team Alpha:\none\ntwo\n\nTeam Beta:\nthree\n\nTeam Empty:\n",
  );

  const text = buildDoaMailText(DEFAULT_DOA_TEAMS);
  assert.equal(DEFAULT_DOA_TEAMS.length, 5);
  assert.match(text, /^Team Blaq Gerard:\nBlaq\nGerard1982\nCherry\n/);
  assert.match(text, /\n\nTeam Chocolate Balls:\nBalsOut\n/);
  assert.match(text, /\n\nTeam Dingo Style:\nDingo\n/);
  assert.match(text, /\n\nTeam WACKO igel:\nigel\n/);
  assert.match(text, /\n\nTeam Joker Dev:\nJoker\nDev\n/);
  assert.equal(text.endsWith("PRINCE SIVAD"), true);
});

test("normalizeTeams trims and drops blank members", () => {
  assert.deepEqual(
    normalizeTeams([{ name: " Team A ", members: ["  one ", "", "two", "   "] }]),
    [{ name: "Team A", members: ["one", "two"] }],
  );
  assert.equal(buildDoaMailText([{ name: " A ", members: [" x ", ""] }]), "Team A:\nx");
});

test("validateTeams finds bad lists and accepts a good one", () => {
  assert.equal(validateTeams(DEFAULT_DOA_TEAMS), "");
  assert.match(validateTeams([{ name: "", members: ["x"] }]), /needs a name/);
  assert.match(
    validateTeams([{ name: "A", members: ["x"] }, { name: "a", members: ["y"] }]),
    /Two teams have the name/,
  );
  assert.match(
    validateTeams([{ name: "A", members: ["x"] }, { name: "B", members: ["X"] }]),
    /"X" is in two teams: "A" and "B"/,
  );
  assert.match(validateTeams([{ name: "A", members: ["x", "x"] }]), /listed twice in "A"/);
  assert.equal(validateTeams([{ name: "A", members: ["x"] }, { name: "B", members: [] }]), "");
});

test("moveMember moves names between teams and changes order", async () => {
  const { moveMember } = await import("../js/doa.js");
  const make = () => [
    { name: "A", members: ["a1", "a2", "a3"] },
    { name: "B", members: ["b1", "b2"] },
  ];

  // Move a1 to the end of team B.
  let teams = make();
  moveMember(teams, 0, 0, 1, null);
  assert.deepEqual(teams[0].members, ["a2", "a3"]);
  assert.deepEqual(teams[1].members, ["b1", "b2", "a1"]);

  // Move a3 before b2 in team B.
  teams = make();
  moveMember(teams, 0, 2, 1, 1);
  assert.deepEqual(teams[0].members, ["a1", "a2"]);
  assert.deepEqual(teams[1].members, ["b1", "a3", "b2"]);

  // Move a1 after a2 (drop before a3) in the same team.
  teams = make();
  moveMember(teams, 0, 0, 0, 2);
  assert.deepEqual(teams[0].members, ["a2", "a1", "a3"]);

  // Move a3 before a1 in the same team.
  teams = make();
  moveMember(teams, 0, 2, 0, 0);
  assert.deepEqual(teams[0].members, ["a3", "a1", "a2"]);

  // Dropping on the same row or a bad index does not change the list.
  teams = make();
  moveMember(teams, 0, 1, 0, 1);
  assert.deepEqual(teams[0].members, ["a1", "a2", "a3"]);
  moveMember(teams, 0, 9, 1, null);
  assert.deepEqual(teams[1].members, ["b1", "b2"]);
  moveMember(teams, 0, 0, 7, null);
  assert.deepEqual(teams[0].members, ["a1", "a2", "a3"]);
});

test("moveName moves names between a team and the Temp list", async () => {
  const { moveName } = await import("../js/doa.js");
  const team = ["a1", "a2"];
  const temp = ["x1"];

  // Team -> Temp (add at the end).
  moveName(team, 0, temp, null);
  assert.deepEqual(team, ["a2"]);
  assert.deepEqual(temp, ["x1", "a1"]);

  // Temp -> Team, before a2.
  moveName(temp, 1, team, 0);
  assert.deepEqual(temp, ["x1"]);
  assert.deepEqual(team, ["a1", "a2"]);

  // Reorder inside Temp.
  moveName(temp, 0, temp, null);
  assert.deepEqual(temp, ["x1"]);
  temp.push("x2");
  moveName(temp, 1, temp, 0);
  assert.deepEqual(temp, ["x2", "x1"]);
});
