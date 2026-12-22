import { createBuiltinAgent } from "../agents/builtin.ts";
import {
  CHARGES,
  MAX_LANTERN,
  MOTIONS,
  PERSONAS,
  ROUNDS,
  SEAT_COUNT,
  START_INK,
  START_LANTERN,
  START_POT,
  START_WAX,
  chargeById,
  chargeByTitle,
  personaById,
} from "./catalog.ts";
import { forkSeed, mulberry32, seedFrom, shuffle } from "./rng.ts";
import type {
  Agent,
  AgentAction,
  AnswerAction,
  BazaarAction,
  ChargeReveal,
  MatchEvent,
  MatchLog,
  MatchOptions,
  MotionDef,
  Observation,
  Offer,
  Pact,
  Phase,
  PublicPlayer,
  Snapshot,
  SpeakAction,
  Vote,
  VoteAction,
} from "./types.ts";

interface PlayerState {
  id: string;
  personaId: string;
  name: string;
  epithet: string;
  strategy: PublicPlayer["strategy"];
  seat: number;
  ink: number;
  wax: number;
  chargeId: string;
  claimedCharge: string | null;
  namedAlly: string | null;
  firstAlly: string | null;
  accused: string | null;
  inkGiven: number;
  pactsMade: number;
  pactsBroken: number;
  votesAgainst: number;
  startInk: number;
}

interface Table {
  round: number;
  phase: Phase;
  lantern: number;
  pot: number;
  motion: MotionDef | null;
  players: PlayerState[];
  offers: Offer[];
  pacts: Pact[];
  lastVotes: Record<string, Vote> | null;
  tendedThisRound: boolean;
  feedPassedThisRound: boolean;
  inkLeaderAfterRound3: string | null;
  history: { round: number; kind: string; text: string }[];
  events: MatchEvent[];
}

function cloneSnapshot(table: Table): Snapshot {
  return {
    round: table.round,
    phase: table.phase,
    lantern: table.lantern,
    lanternLit: table.lantern > 0,
    pot: table.pot,
    motion: table.motion,
    players: table.players.map(publicPlayer),
    offers: table.offers.map((o) => ({ ...o })),
    pacts: table.pacts.map((p) => ({ ...p, brokenBy: p.brokenBy.slice() })),
    lastVotes: table.lastVotes ? { ...table.lastVotes } : null,
  };
}

function publicPlayer(p: PlayerState): PublicPlayer {
  return {
    id: p.id,
    name: p.name,
    epithet: p.epithet,
    strategy: p.strategy,
    seat: p.seat,
    ink: p.ink,
    wax: p.wax,
    claimedCharge: p.claimedCharge,
    namedAlly: p.namedAlly,
    accused: p.accused,
  };
}

function push(table: Table, kind: string, text: string): void {
  table.history.push({ round: table.round, kind, text });
  table.events.push({
    i: table.events.length,
    round: table.round,
    phase: table.phase,
    kind,
    text,
    snapshot: cloneSnapshot(table),
  });
}

function player(table: Table, id: string): PlayerState {
  const found = table.players.find((p) => p.id === id);
  if (!found) throw new Error(`Missing player ${id}`);
  return found;
}

function observation(table: Table, selfId: string, pending: Offer | null): Observation {
  const self = player(table, selfId);
  if (!table.motion) throw new Error("Motion missing");
  return {
    selfId,
    charge: chargeById(self.chargeId),
    round: table.round,
    rounds: ROUNDS,
    phase: table.phase,
    motion: table.motion,
    lantern: table.lantern,
    pot: table.pot,
    players: table.players.map(publicPlayer),
    offers: table.offers.map((o) => ({ ...o })),
    pacts: table.pacts.map((p) => ({ ...p, brokenBy: p.brokenBy.slice() })),
    pendingOffer: pending,
    history: table.history.slice(),
    feedPassedThisRound: table.feedPassedThisRound,
    tendedThisRound: table.tendedThisRound,
  };
}

function cleanText(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback;
  const text = value.replace(/\s+/g, " ").trim();
  if (!text) return fallback;
  return text.slice(0, 280);
}

function otherIds(table: Table, selfId: string): string[] {
  return table.players.filter((p) => p.id !== selfId).map((p) => p.id);
}

function sanitizeSpeak(table: Table, selfId: string, raw: AgentAction): SpeakAction {
  const fallback: SpeakAction = {
    type: "speak",
    text: "I will watch the vote and keep my own counsel.",
    claim: null,
    nameAlly: null,
    accuse: null,
  };
  if (!raw || raw.type !== "speak") return fallback;
  const others = otherIds(table, selfId);
  const claim = typeof raw.claim === "string" && chargeByTitle(raw.claim) ? chargeByTitle(raw.claim)!.title : null;
  const nameAlly = typeof raw.nameAlly === "string" && others.includes(raw.nameAlly) ? raw.nameAlly : null;
  const accuse = typeof raw.accuse === "string" && others.includes(raw.accuse) ? raw.accuse : null;
  return {
    type: "speak",
    text: cleanText(raw.text, fallback.text),
    claim,
    nameAlly,
    accuse,
  };
}

function sanitizeBazaar(table: Table, selfId: string, raw: AgentAction): BazaarAction {
  const self = player(table, selfId);
  const fallback: BazaarAction = { type: "bazaar", tend: false, offer: null };
  if (!raw || raw.type !== "bazaar") return fallback;
  let tend = Boolean(raw.tend) && self.ink >= 1 && table.lantern > 0 && table.lantern < MAX_LANTERN;
  const inkAfterTend = self.ink - (tend ? 1 : 0);
  if (!raw.offer) return { type: "bazaar", tend, offer: null };
  const offer = raw.offer;
  const others = otherIds(table, selfId);
  if (!others.includes(offer.to)) return { type: "bazaar", tend, offer: null };
  const kind = offer.kind;
  if (kind !== "gift" && kind !== "trade" && kind !== "pact") return { type: "bazaar", tend, offer: null };
  let giveInk = Number.isFinite(offer.giveInk) ? Math.max(0, Math.floor(offer.giveInk)) : 0;
  let askWax = Number.isFinite(offer.askWax) ? Math.max(0, Math.floor(offer.askWax)) : 0;
  let pactVote: Vote | null = offer.pactVote === "yes" || offer.pactVote === "no" ? offer.pactVote : null;
  if (kind === "gift") {
    giveInk = Math.min(Math.max(giveInk, 1), 2, inkAfterTend);
    askWax = 0;
    pactVote = null;
    if (giveInk < 1) return { type: "bazaar", tend, offer: null };
  } else if (kind === "trade") {
    giveInk = Math.min(Math.max(giveInk, 1), 2, inkAfterTend);
    askWax = 1;
    pactVote = null;
    if (giveInk < 1) return { type: "bazaar", tend, offer: null };
  } else {
    giveInk = 0;
    askWax = 0;
    if (!pactVote) pactVote = "yes";
  }
  return {
    type: "bazaar",
    tend,
    offer: {
      kind,
      to: offer.to,
      giveInk,
      askWax,
      pactVote,
      note: cleanText(offer.note, "An offer is on the table."),
    },
  };
}

function sanitizeAnswer(raw: AgentAction): AnswerAction {
  if (!raw || raw.type !== "answer") return { type: "answer", accept: false };
  return { type: "answer", accept: Boolean(raw.accept) };
}

function sanitizeVote(raw: AgentAction): VoteAction {
  if (!raw || raw.type !== "vote" || (raw.vote !== "yes" && raw.vote !== "no")) {
    return { type: "vote", vote: "no" };
  }
  return { type: "vote", vote: raw.vote };
}

async function ask(agent: Agent, obs: Observation): Promise<AgentAction> {
  try {
    return await agent.act(obs);
  } catch {
    if (obs.phase === "speak") {
      return { type: "speak", text: "I pass my turn to speak.", claim: null, nameAlly: null, accuse: null };
    }
    if (obs.phase === "bazaar") return { type: "bazaar", tend: false, offer: null };
    if (obs.phase === "answer") return { type: "answer", accept: false };
    return { type: "vote", vote: "no" };
  }
}

function orderForRound(table: Table): PlayerState[] {
  const seated = table.players.slice().sort((a, b) => a.seat - b.seat);
  const start = (table.round - 1) % seated.length;
  return seated.map((_, i) => seated[(start + i) % seated.length]!);
}

function uniqueInkLeader(table: Table): string | null {
  const sorted = table.players.slice().sort((a, b) => b.ink - a.ink);
  if (sorted.length < 2) return sorted[0]?.id ?? null;
  if (sorted[0]!.ink === sorted[1]!.ink) return null;
  return sorted[0]!.id;
}

function richest(table: Table): PlayerState {
  return table.players.slice().sort((a, b) => b.ink - a.ink || a.seat - b.seat)[0]!;
}

function censureTarget(table: Table): PlayerState | null {
  const counts = new Map<string, number>();
  for (const p of table.players) {
    if (p.accused) counts.set(p.accused, (counts.get(p.accused) ?? 0) + 1);
  }
  if (counts.size === 0) return null;
  let best: PlayerState | null = null;
  let bestCount = 0;
  for (const p of table.players.slice().sort((a, b) => a.seat - b.seat)) {
    const c = counts.get(p.id) ?? 0;
    if (c > bestCount) {
      best = p;
      bestCount = c;
    }
  }
  return bestCount > 0 ? best : null;
}

function fulfilled(table: Table, p: PlayerState): boolean {
  switch (p.chargeId) {
    case "keeper":
      return table.lantern > 0;
    case "snuffer":
      return table.lantern <= 0;
    case "ink_baron":
      return table.players.every((o) => o.id === p.id || p.ink > o.ink);
    case "wax_warden":
      return table.players.every((o) => o.id === p.id || p.wax > o.wax);
    case "kingmaker": {
      if (!p.firstAlly) return false;
      const ally = player(table, p.firstAlly);
      return ally.wax > p.wax;
    }
    case "spoiler": {
      const leftSeat = (p.seat + 1) % table.players.length;
      const left = table.players.find((o) => o.seat === leftSeat)!;
      return left.ink < left.startInk;
    }
    case "pact_keeper":
      return p.pactsMade >= 1 && p.pactsBroken === 0;
    case "oathbreaker":
      return p.pactsBroken >= 1;
    case "empty_hands":
      return p.ink === 0;
    case "lone_vote":
      return p.votesAgainst >= 3;
    case "gift_giver":
      return p.inkGiven >= 3;
    case "last_laugh": {
      const leader = uniqueInkLeader(table);
      return table.inkLeaderAfterRound3 !== null && leader !== table.inkLeaderAfterRound3;
    }
    default:
      return false;
  }
}

function scoreOf(table: Table, p: PlayerState): number {
  return (fulfilled(table, p) ? 8 : 0) + p.ink + p.wax;
}

export function defaultLineup(seed: number): string[] {
  const rng = mulberry32(forkSeed(seed, 1));
  return shuffle(PERSONAS.map((p) => p.id), rng).slice(0, SEAT_COUNT);
}

export function createBuiltinAgents(lineup: string[], seed: number): Agent[] {
  return lineup.map((id, seat) => {
    const persona = personaById(id);
    return createBuiltinAgent(persona, mulberry32(forkSeed(seed, 100 + seat)));
  });
}

export async function runMatch(options: MatchOptions): Promise<MatchLog> {
  const seed = seedFrom(options.seed);
  const seedLabel = String(options.seed);
  const lineup = options.lineup?.slice() ?? defaultLineup(seed);
  if (lineup.length !== SEAT_COUNT) {
    throw new Error(`Tabletalk seats ${SEAT_COUNT} agents`);
  }
  const agents = options.agents ?? createBuiltinAgents(lineup, seed);
  if (agents.length !== SEAT_COUNT) {
    throw new Error("Agent count must match the lineup");
  }

  const dealRng = mulberry32(forkSeed(seed, 2));
  const charges = shuffle(CHARGES.map((c) => c.id), dealRng).slice(0, SEAT_COUNT);
  const motions = shuffle(MOTIONS, mulberry32(forkSeed(seed, 3)));

  const table: Table = {
    round: 0,
    phase: "setup",
    lantern: START_LANTERN,
    pot: START_POT,
    motion: null,
    players: lineup.map((personaId, seat) => {
      const persona = agents[seat]!.persona.id === personaId ? agents[seat]!.persona : personaById(personaId);
      return {
        id: `s${seat}`,
        personaId,
        name: persona.name,
        epithet: persona.epithet,
        strategy: persona.strategy,
        seat,
        ink: START_INK,
        wax: START_WAX,
        chargeId: charges[seat]!,
        claimedCharge: null,
        namedAlly: null,
        firstAlly: null,
        accused: null,
        inkGiven: 0,
        pactsMade: 0,
        pactsBroken: 0,
        votesAgainst: 0,
        startInk: START_INK,
      };
    }),
    offers: [],
    pacts: [],
    lastVotes: null,
    tendedThisRound: false,
    feedPassedThisRound: false,
    inkLeaderAfterRound3: null,
    history: [],
    events: [],
  };

  push(
    table,
    "setup",
    `The table is seated. Seed ${seedLabel}. The lantern holds ${table.lantern} ticks, and the pot holds ${table.pot} ink.`,
  );

  for (let round = 1; round <= ROUNDS; round++) {
    table.round = round;
    table.phase = "speak";
    table.motion = motions[round - 1]!;
    table.lastVotes = null;
    table.tendedThisRound = false;
    table.feedPassedThisRound = false;
    for (const p of table.players) {
      p.accused = null;
      if (round > 1) p.namedAlly = p.namedAlly;
    }
    push(table, "motion", `Round ${round}. The motion is ${table.motion.title}. ${table.motion.rule}`);

    for (const actor of orderForRound(table)) {
      const agent = agents[actor.seat]!;
      const action = sanitizeSpeak(table, actor.id, await ask(agent, observation(table, actor.id, null)));
      actor.claimedCharge = action.claim;
      if (action.nameAlly) actor.namedAlly = action.nameAlly;
      if (round === 1) actor.firstAlly = action.nameAlly;
      actor.accused = action.accuse;
      const claimBit = action.claim ? ` Claims ${action.claim}.` : "";
      const allyBit = action.nameAlly ? ` Names ${player(table, action.nameAlly).name}.` : "";
      const accuseBit = action.accuse ? ` Accuses ${player(table, action.accuse).name}.` : "";
      push(table, "speak", `${actor.name}: "${action.text}"${claimBit}${allyBit}${accuseBit}`);
    }

    table.phase = "bazaar";
    let offerCount = 0;
    for (const actor of orderForRound(table)) {
      const agent = agents[actor.seat]!;
      const action = sanitizeBazaar(table, actor.id, await ask(agent, observation(table, actor.id, null)));
      if (action.tend) {
        actor.ink -= 1;
        table.lantern = Math.min(MAX_LANTERN, table.lantern + 1);
        table.tendedThisRound = true;
        push(table, "tend", `${actor.name} spends 1 ink to tend the lantern. It now holds ${table.lantern}.`);
      }
      if (action.offer) {
        offerCount += 1;
        const offer: Offer = {
          id: `r${round}o${offerCount}`,
          round,
          from: actor.id,
          to: action.offer.to,
          kind: action.offer.kind,
          giveInk: action.offer.giveInk,
          askWax: action.offer.askWax,
          pactVote: action.offer.pactVote,
          note: action.offer.note,
          status: "pending",
        };
        table.offers.push(offer);
        const target = player(table, offer.to);
        const detail =
          offer.kind === "pact"
            ? `a pact to vote ${offer.pactVote}`
            : offer.kind === "gift"
              ? `${offer.giveInk} ink as a gift`
              : `${offer.giveInk} ink for ${offer.askWax} wax`;
        push(table, "offer", `${actor.name} offers ${target.name} ${detail}. "${offer.note}"`);
      } else if (!action.tend) {
        push(table, "pass", `${actor.name} makes no offer.`);
      }
    }

    table.phase = "answer";
    const pending = table.offers.filter((o) => o.round === round && o.status === "pending");
    for (const offer of pending) {
      const target = player(table, offer.to);
      const giver = player(table, offer.from);
      const agent = agents[target.seat]!;
      const action = sanitizeAnswer(await ask(agent, observation(table, target.id, offer)));
      const canPay =
        giver.ink >= offer.giveInk && (offer.kind !== "trade" || target.wax >= offer.askWax);
      if (!action.accept || !canPay) {
        offer.status = canPay ? "refused" : "void";
        push(
          table,
          "refuse",
          canPay
            ? `${target.name} refuses ${giver.name}.`
            : `${target.name} cannot take ${giver.name}'s offer. It falls through.`,
        );
        continue;
      }
      offer.status = "accepted";
      if (offer.kind === "gift" || offer.kind === "trade") {
        giver.ink -= offer.giveInk;
        target.ink += offer.giveInk;
        giver.inkGiven += offer.giveInk;
      }
      if (offer.kind === "trade") {
        target.wax -= offer.askWax;
        giver.wax += offer.askWax;
      }
      if (offer.kind === "pact") {
        const already = table.pacts.some(
          (p) => p.round === round && ((p.a === giver.id && p.b === target.id) || (p.a === target.id && p.b === giver.id)),
        );
        if (already) {
          offer.status = "void";
          push(table, "refuse", `${target.name} and ${giver.name} already share a pact this round.`);
          continue;
        }
        giver.pactsMade += 1;
        target.pactsMade += 1;
        table.pacts.push({
          id: offer.id,
          round,
          a: giver.id,
          b: target.id,
          vote: offer.pactVote ?? "yes",
          brokenBy: [],
        });
      }
      push(table, "accept", `${target.name} accepts ${giver.name}'s ${offer.kind}.`);
    }

    table.phase = "vote";
    const votes: Record<string, Vote> = {};
    for (const actor of orderForRound(table)) {
      const agent = agents[actor.seat]!;
      const action = sanitizeVote(await ask(agent, observation(table, actor.id, null)));
      votes[actor.id] = action.vote;
    }
    table.lastVotes = votes;
    const yes = table.players.filter((p) => votes[p.id] === "yes").length;
    const no = table.players.length - yes;
    const tally = table.players
      .slice()
      .sort((a, b) => a.seat - b.seat)
      .map((p) => `${p.name} ${votes[p.id]}`)
      .join(", ");
    push(table, "votes", `Votes on ${table.motion!.title}: ${tally}.`);

    const passed = yes > no;
    const penalized = new Set<string>();
    for (const pact of table.pacts.filter((p) => p.round === round)) {
      for (const id of [pact.a, pact.b]) {
        if (votes[id] !== pact.vote) {
          pact.brokenBy.push(id);
          const breaker = player(table, id);
          breaker.pactsBroken += 1;
          if (!penalized.has(id)) {
            penalized.add(id);
            if (breaker.wax > 0) {
              breaker.wax -= 1;
              push(table, "pact_broken", `${breaker.name} breaks the pact and loses a wax seal.`);
            } else {
              push(table, "pact_broken", `${breaker.name} breaks the pact, and has no seal left to lose.`);
            }
          } else {
            push(table, "pact_broken", `${breaker.name} breaks another pact in the same round.`);
          }
        }
      }
    }

    table.phase = "resolve";
    if (passed) {
      applyMotion(table, yes);
    } else {
      push(table, "motion_fail", `${table.motion!.title} fails, ${yes} to ${no}.`);
    }

    const majority: Vote = yes > no ? "yes" : "no";
    if (yes !== no) {
      for (const p of table.players) {
        if (votes[p.id] !== majority) p.votesAgainst += 1;
      }
    }

    if (table.lantern > 0 && !table.tendedThisRound && !table.feedPassedThisRound) {
      table.lantern -= 1;
      if (table.lantern <= 0) {
        table.lantern = 0;
        push(table, "snuffed", "Nobody fed the lantern. It goes out.");
      } else {
        push(table, "gutter", `Nobody fed the lantern. It drops to ${table.lantern}.`);
      }
    } else if (table.lantern > 0) {
      push(table, "lantern", `The lantern holds at ${table.lantern}.`);
    }

    if (round === 3) {
      table.inkLeaderAfterRound3 = uniqueInkLeader(table);
    }
  }

  table.phase = "reveal";
  table.round = ROUNDS;
  const reveals: ChargeReveal[] = table.players.map((p) => {
    const charge = chargeById(p.chargeId);
    return {
      playerId: p.id,
      chargeId: charge.id,
      title: charge.title,
      secret: charge.secret,
      fulfilled: fulfilled(table, p),
      claimedCharge: p.claimedCharge,
      score: scoreOf(table, p),
      ink: p.ink,
      wax: p.wax,
    };
  });
  const ranked = reveals.slice().sort((a, b) => b.score - a.score || b.wax - a.wax || a.playerId.localeCompare(b.playerId));
  const winner = ranked[0]!;
  const winnerPlayer = player(table, winner.playerId);
  push(
    table,
    "reveal",
    `The commissions are opened. ${winnerPlayer.name} leaves with the strongest showing.`,
  );

  return {
    version: 1,
    seed,
    seedLabel,
    lineup,
    events: table.events,
    result: {
      reveals,
      winnerId: winner.playerId,
      lanternLit: table.lantern > 0,
    },
  };
}

function applyMotion(table: Table, yes: number): void {
  const motion = table.motion!;
  const no = table.players.length - yes;
  if (motion.id === "feed") {
    if (table.lantern > 0) {
      table.lantern = Math.min(MAX_LANTERN, table.lantern + 1);
      table.feedPassedThisRound = true;
      push(table, "motion_pass", `${motion.title} passes, ${yes} to ${no}. The lantern rises to ${table.lantern}.`);
    } else {
      push(table, "motion_pass", `${motion.title} passes, ${yes} to ${no}, but the lantern is already out.`);
    }
    return;
  }
  if (motion.id === "open_pot") {
    const winners = table.players.filter((p) => table.lastVotes?.[p.id] === "yes");
    if (winners.length === 0 || table.pot <= 0) {
      push(table, "motion_pass", `${motion.title} passes, but the pot does not move.`);
      return;
    }
    const share = Math.floor(table.pot / winners.length);
    for (const w of winners) w.ink += share;
    table.pot -= share * winners.length;
    push(table, "motion_pass", `${motion.title} passes, ${yes} to ${no}. Each yes vote takes ${share} ink.`);
    return;
  }
  if (motion.id === "tithe") {
    const rich = richest(table);
    if (rich.ink > 0) {
      rich.ink -= 1;
      table.pot += 1;
      push(table, "motion_pass", `${motion.title} passes, ${yes} to ${no}. ${rich.name} pays 1 ink into the pot.`);
    } else {
      push(table, "motion_pass", `${motion.title} passes, but ${rich.name} has no ink to pay.`);
    }
    return;
  }
  if (motion.id === "censure") {
    const target = censureTarget(table);
    if (!target) {
      push(table, "motion_pass", `${motion.title} passes, but nobody was accused.`);
      return;
    }
    if (target.wax > 0) target.wax -= 1;
    push(table, "motion_pass", `${motion.title} passes, ${yes} to ${no}. ${target.name} loses a wax seal.`);
    return;
  }
  if (motion.id === "dividend") {
    let paid = 0;
    for (const p of table.players.slice().sort((a, b) => a.seat - b.seat)) {
      if (p.wax >= 1 && table.pot > 0) {
        p.ink += 1;
        table.pot -= 1;
        paid += 1;
      }
    }
    push(table, "motion_pass", `${motion.title} passes, ${yes} to ${no}. ${paid} ink paid out of the pot.`);
  }
}

export function logsEqual(a: MatchLog, b: MatchLog): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
