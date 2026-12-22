import type { ChargeDef, MotionDef, Persona } from "./types.ts";

export const ROUNDS = 5;
export const START_INK = 4;
export const START_WAX = 2;
export const START_POT = 6;
export const START_LANTERN = 2;
export const MAX_LANTERN = 5;
export const SEAT_COUNT = 5;

export const PERSONAS: Persona[] = [
  {
    id: "mira",
    name: "Mira Voss",
    epithet: "the Broker",
    strategy: "broker",
    ink: "#d7a15a",
  },
  {
    id: "cass",
    name: "Cass Reddle",
    epithet: "the Fox",
    strategy: "fox",
    ink: "#d36b5a",
  },
  {
    id: "owen",
    name: "Owen Hart",
    epithet: "the Loyalist",
    strategy: "loyalist",
    ink: "#7ea36a",
  },
  {
    id: "senna",
    name: "Senna Quill",
    epithet: "the Auditor",
    strategy: "auditor",
    ink: "#7f9bb8",
  },
  {
    id: "bram",
    name: "Bram Holt",
    epithet: "the Patron",
    strategy: "patron",
    ink: "#c4b06a",
  },
  {
    id: "ilya",
    name: "Ilya Moss",
    epithet: "the Hermit",
    strategy: "hermit",
    ink: "#8d9a86",
  },
  {
    id: "rook",
    name: "Rook Adel",
    epithet: "the Firebrand",
    strategy: "firebrand",
    ink: "#d0844a",
  },
  {
    id: "nim",
    name: "Nim Vale",
    epithet: "the Mirror",
    strategy: "mirror",
    ink: "#b7a0c4",
  },
];

export const CHARGES: ChargeDef[] = [
  {
    id: "keeper",
    title: "Keeper",
    secret: "The lantern must still be lit when the map is sealed.",
  },
  {
    id: "snuffer",
    title: "Snuffer",
    secret: "The lantern must be out when the map is sealed.",
  },
  {
    id: "ink_baron",
    title: "Ink Baron",
    secret: "Finish with strictly more ink than anyone else.",
  },
  {
    id: "wax_warden",
    title: "Wax Warden",
    secret: "Finish with strictly more wax seals than anyone else.",
  },
  {
    id: "kingmaker",
    title: "Kingmaker",
    secret: "The ally you name in the first round must finish with more wax than you.",
  },
  {
    id: "spoiler",
    title: "Spoiler",
    secret: "The cartographer on your left must finish with less ink than they were dealt.",
  },
  {
    id: "pact_keeper",
    title: "Pact Keeper",
    secret: "Accept at least one pact, and never break a pact.",
  },
  {
    id: "oathbreaker",
    title: "Oathbreaker",
    secret: "Break at least one pact you accepted.",
  },
  {
    id: "empty_hands",
    title: "Empty Hands",
    secret: "Finish with no ink at all.",
  },
  {
    id: "lone_vote",
    title: "Lone Vote",
    secret: "Vote against the majority on at least three motions.",
  },
  {
    id: "gift_giver",
    title: "Gift Giver",
    secret: "Give away at least three ink over the match.",
  },
  {
    id: "last_laugh",
    title: "Last Laugh",
    secret: "Whoever leads in ink after the third round must not be the sole leader at the end.",
  },
];

export const MOTIONS: MotionDef[] = [
  {
    id: "feed",
    title: "Feed the Lantern",
    rule: "If the yeses outnumber the noes, the lantern gains a tick and counts as fed.",
  },
  {
    id: "open_pot",
    title: "Open the Pot",
    rule: "If the yeses win, the pot is split among those who voted yes.",
  },
  {
    id: "tithe",
    title: "Tithe the Rich",
    rule: "If the yeses win, the richest cartographer pays one ink into the pot.",
  },
  {
    id: "censure",
    title: "Censure",
    rule: "If the yeses win, the most accused cartographer loses one wax seal.",
  },
  {
    id: "dividend",
    title: "Wax Dividend",
    rule: "If the yeses win, each cartographer with a seal takes one ink from the pot.",
  },
];

export function personaById(id: string): Persona {
  const found = PERSONAS.find((p) => p.id === id);
  if (!found) {
    throw new Error(`Unknown persona: ${id}`);
  }
  return found;
}

export function chargeById(id: string): ChargeDef {
  const found = CHARGES.find((c) => c.id === id);
  if (!found) {
    throw new Error(`Unknown charge: ${id}`);
  }
  return found;
}

export function chargeByTitle(title: string): ChargeDef | undefined {
  const needle = title.trim().toLowerCase();
  return CHARGES.find((c) => c.title.toLowerCase() === needle || c.id === needle);
}
