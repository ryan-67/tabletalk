import { CHARGES, chargeByTitle } from "../engine/catalog.ts";
import { chance, pick } from "../engine/rng.ts";
import type {
  Agent,
  AgentAction,
  BazaarAction,
  Observation,
  Persona,
  PublicPlayer,
  SpeakAction,
  Vote,
  VoteAction,
} from "../engine/types.ts";
import { claimFor, offerNote, othersOf, speakLine } from "./speech.ts";

interface Mind {
  allyId: string | null;
  lastIntent: Vote;
  grudges: Record<string, number>;
  promised: Vote | null;
  claim: string | null;
  claimedOnce: boolean;
}

function me(obs: Observation): PublicPlayer {
  return obs.players.find((p) => p.id === obs.selfId)!;
}

function byId(obs: Observation, id: string | null): PublicPlayer | undefined {
  return obs.players.find((p) => p.id === id);
}

function richestOther(obs: Observation): PublicPlayer {
  return othersOf(obs).slice().sort((a, b) => b.ink - a.ink || a.seat - b.seat)[0]!;
}

function poorestOther(obs: Observation): PublicPlayer {
  return othersOf(obs).slice().sort((a, b) => a.ink - b.ink || a.seat - b.seat)[0]!;
}

function mostWaxOther(obs: Observation): PublicPlayer {
  return othersOf(obs).slice().sort((a, b) => b.wax - a.wax || a.seat - b.seat)[0]!;
}

function leftNeighbor(obs: Observation): PublicPlayer {
  const self = me(obs);
  const seat = (self.seat + 1) % obs.players.length;
  return obs.players.find((p) => p.seat === seat)!;
}

function majorityGuess(obs: Observation): Vote {
  const yes = obs.players.filter((p) => p.claimedCharge === "Keeper").length;
  if (obs.motion.id === "feed") return obs.lantern <= 1 || yes >= 3 ? "yes" : "no";
  if (obs.motion.id === "censure") return "yes";
  if (obs.motion.id === "tithe") return me(obs).ink >= richestOther(obs).ink ? "no" : "yes";
  return "yes";
}

function chargeIntent(obs: Observation, mind: Mind): Vote {
  const self = me(obs);
  const charge = obs.charge.id;
  if (charge === "keeper" && obs.motion.id === "feed") return "yes";
  if (charge === "snuffer" && obs.motion.id === "feed") return "no";
  if (charge === "snuffer" && obs.lantern <= 1 && obs.motion.id !== "feed") return mind.lastIntent;
  if (charge === "lone_vote") return majorityGuess(obs) === "yes" ? "no" : "yes";
  if (charge === "ink_baron" && obs.motion.id === "tithe" && self.ink >= richestOther(obs).ink) return "no";
  if (charge === "ink_baron" && (obs.motion.id === "open_pot" || obs.motion.id === "dividend")) return "no";
  if (charge === "empty_hands" && (obs.motion.id === "open_pot" || obs.motion.id === "dividend")) return "no";
  if (charge === "wax_warden" && obs.motion.id === "censure") {
    const accused = self.accused;
    if (accused === self.id) return "no";
  }
  if (charge === "kingmaker" && mind.allyId) {
    const ally = byId(obs, mind.allyId);
    if (ally && obs.motion.id === "censure" && ally.accused === ally.id) return "no";
    if (obs.motion.id === "dividend") return "yes";
  }
  if (charge === "spoiler" && obs.motion.id === "tithe") {
    const left = leftNeighbor(obs);
    const rich = obs.players.slice().sort((a, b) => b.ink - a.ink || a.seat - b.seat)[0]!;
    if (rich.id === left.id) return "yes";
  }
  return majorityGuess(obs);
}

function wantsTend(obs: Observation, strategy: Persona["strategy"]): boolean {
  if (obs.lantern <= 0 || obs.lantern >= 5) return false;
  if (me(obs).ink < 1) return false;
  if (obs.charge.id === "snuffer") return false;
  if (obs.charge.id === "empty_hands") return me(obs).ink <= 2 && obs.lantern <= 2;
  if (obs.charge.id === "keeper") return obs.lantern <= 2;
  if (obs.charge.id === "ink_baron" || strategy === "hermit") return false;
  if (strategy === "firebrand") return obs.lantern <= 1;
  return false;
}

function pactVoteFor(obs: Observation, persona: Persona, mind: Mind): Vote {
  if (obs.charge.id === "pact_keeper") return mind.lastIntent;
  const willBreak =
    obs.charge.id === "oathbreaker" ||
    persona.strategy === "fox" ||
    (persona.strategy === "firebrand" && obs.charge.id === "lone_vote");
  if (willBreak) return mind.lastIntent === "yes" ? "no" : "yes";
  return mind.lastIntent;
}

function chooseAlly(obs: Observation, strategy: Persona["strategy"], mind: Mind, rng: () => number): PublicPlayer {
  if (mind.allyId) {
    const existing = byId(obs, mind.allyId);
    if (existing) return existing;
  }
  const others = othersOf(obs);
  if (obs.charge.id === "kingmaker") {
    return mostWaxOther(obs);
  }
  if (strategy === "loyalist") {
    return others.slice().sort((a, b) => b.wax - a.wax || a.seat - b.seat)[0]!;
  }
  if (strategy === "fox") {
    return others.slice().sort((a, b) => b.ink - a.ink || a.seat - b.seat)[0]!;
  }
  if (strategy === "patron") {
    return mostWaxOther(obs);
  }
  if (strategy === "auditor") {
    return others.slice().sort((a, b) => (mind.grudges[a.id] ?? 0) - (mind.grudges[b.id] ?? 0) || a.seat - b.seat)[0]!;
  }
  if (strategy === "hermit") {
    return poorestOther(obs);
  }
  return pick(others, rng);
}

function chooseAccuse(obs: Observation, strategy: Persona["strategy"], mind: Mind): PublicPlayer | null {
  if (strategy === "hermit" || strategy === "loyalist") return null;
  if (obs.motion.id !== "censure" && strategy !== "firebrand" && strategy !== "auditor") {
    return strategy === "fox" && obs.round >= 3 ? richestOther(obs) : null;
  }
  const others = othersOf(obs);
  if (obs.charge.id === "kingmaker" && mind.allyId) {
    const pool = others.filter((p) => p.id !== mind.allyId);
    if (pool.length) return pool.slice().sort((a, b) => b.wax - a.wax || a.seat - b.seat)[0]!;
  }
  if (strategy === "auditor" || strategy === "firebrand") {
    return others.slice().sort((a, b) => (mind.grudges[b.id] ?? 0) - (mind.grudges[a.id] ?? 0) || b.ink - a.ink)[0]!;
  }
  return richestOther(obs);
}

function speak(obs: Observation, persona: Persona, mind: Mind, rng: () => number): SpeakAction {
  const titles = CHARGES.map((c) => c.title);
  if (!mind.claimedOnce) {
    mind.claim = claimFor(persona.strategy, obs.charge, titles, rng);
    mind.claimedOnce = true;
  }
  const claimTitle = mind.claim;
  const ally = chooseAlly(obs, persona.strategy, mind, rng);
  mind.allyId = ally.id;
  const accuse = chooseAccuse(obs, persona.strategy, mind);
  let intent = chargeIntent(obs, mind);
  if (persona.strategy === "loyalist") {
    const allyPlayer = byId(obs, mind.allyId);
    if (allyPlayer?.claimedCharge === "Keeper" && obs.motion.id === "feed") intent = "yes";
    if (allyPlayer?.claimedCharge === "Snuffer" && obs.motion.id === "feed" && obs.charge.id !== "keeper") intent = "no";
  }
  if (obs.charge.id === "keeper" && obs.motion.id === "feed") intent = "yes";
  if (obs.charge.id === "snuffer" && obs.motion.id === "feed") intent = "no";
  if (persona.strategy === "mirror") {
    const last = [...obs.history].reverse().find((h) => h.kind === "speak");
    if (last?.text.includes("vote no")) intent = "no";
    if (last?.text.includes("vote yes")) intent = "yes";
    if (obs.charge.id === "keeper" && obs.motion.id === "feed") intent = "yes";
    if (obs.charge.id === "snuffer" && obs.motion.id === "feed") intent = "no";
  }
  mind.lastIntent = intent;
  mind.promised = intent;
  const claim = claimTitle ? chargeByTitle(claimTitle) ?? null : null;
  const text = speakLine(persona.strategy, obs, claim, ally, accuse, intent, rng);
  return {
    type: "speak",
    text,
    claim: claimTitle,
    nameAlly: ally.id,
    accuse: accuse?.id ?? null,
  };
}

function bazaar(obs: Observation, persona: Persona, mind: Mind, rng: () => number): BazaarAction {
  const self = me(obs);
  const tend = wantsTend(obs, persona.strategy);
  const inkLeft = self.ink - (tend ? 1 : 0);
  const ally = byId(obs, mind.allyId) ?? chooseAlly(obs, persona.strategy, mind, rng);
  mind.allyId = ally.id;

  const pass = (): BazaarAction => ({ type: "bazaar", tend, offer: null });

  if (inkLeft < 1 && obs.charge.id !== "oathbreaker" && obs.charge.id !== "pact_keeper") {
    if (obs.charge.id === "pact_keeper" || persona.strategy === "loyalist" || persona.strategy === "broker") {
      return {
        type: "bazaar",
        tend,
        offer: {
          kind: "pact",
          to: ally.id,
          giveInk: 0,
          askWax: 0,
          pactVote: pactVoteFor(obs, persona, mind),
          note: offerNote(persona.strategy, "pact", ally, pactVoteFor(obs, persona, mind), rng),
        },
      };
    }
    return pass();
  }

  if (obs.charge.id === "gift_giver" && inkLeft >= 1) {
    const target = poorestOther(obs);
    return {
      type: "bazaar",
      tend,
      offer: {
        kind: "gift",
        to: target.id,
        giveInk: 1,
        askWax: 0,
        pactVote: null,
        note: offerNote(persona.strategy, "gift", target, null, rng),
      },
    };
  }

  if (obs.charge.id === "empty_hands" && inkLeft >= 1) {
    const target = richestOther(obs);
    return {
      type: "bazaar",
      tend,
      offer: {
        kind: "gift",
        to: target.id,
        giveInk: Math.min(2, inkLeft),
        askWax: 0,
        pactVote: null,
        note: offerNote(persona.strategy, "gift", target, null, rng),
      },
    };
  }

  if (obs.charge.id === "ink_baron" || persona.strategy === "hermit") {
    if (obs.charge.id === "pact_keeper" || obs.charge.id === "oathbreaker") {
      return {
        type: "bazaar",
        tend: false,
        offer: {
          kind: "pact",
          to: ally.id,
          giveInk: 0,
          askWax: 0,
          pactVote: pactVoteFor(obs, persona, mind),
          note: offerNote(persona.strategy, "pact", ally, pactVoteFor(obs, persona, mind), rng),
        },
      };
    }
    return pass();
  }

  if (persona.strategy === "patron" && inkLeft >= 1 && ally.wax >= 1) {
    return {
      type: "bazaar",
      tend,
      offer: {
        kind: "trade",
        to: ally.id,
        giveInk: 1,
        askWax: 1,
        pactVote: null,
        note: offerNote(persona.strategy, "trade", ally, null, rng),
      },
    };
  }

  if (persona.strategy === "fox" && obs.round <= 2 && inkLeft >= 1) {
    return {
      type: "bazaar",
      tend,
      offer: {
        kind: "gift",
        to: ally.id,
        giveInk: 1,
        askWax: 0,
        pactVote: null,
        note: offerNote(persona.strategy, "gift", ally, null, rng),
      },
    };
  }

  if (persona.strategy === "fox" && obs.round >= 3) {
    return {
      type: "bazaar",
      tend,
      offer: {
        kind: "pact",
        to: ally.id,
        giveInk: 0,
        askWax: 0,
        pactVote: pactVoteFor(obs, persona, mind),
        note: offerNote(persona.strategy, "pact", ally, pactVoteFor(obs, persona, mind), rng),
      },
    };
  }

  if (
    persona.strategy === "broker" ||
    persona.strategy === "loyalist" ||
    obs.charge.id === "pact_keeper" ||
    obs.charge.id === "oathbreaker" ||
    persona.strategy === "firebrand"
  ) {
    return {
      type: "bazaar",
      tend,
      offer: {
        kind: "pact",
        to: ally.id,
        giveInk: 0,
        askWax: 0,
        pactVote: pactVoteFor(obs, persona, mind),
        note: offerNote(persona.strategy, "pact", ally, pactVoteFor(obs, persona, mind), rng),
      },
    };
  }

  if (persona.strategy === "auditor" && inkLeft >= 2 && ally.wax >= 1 && chance(rng, 0.5)) {
    return {
      type: "bazaar",
      tend,
      offer: {
        kind: "trade",
        to: ally.id,
        giveInk: 1,
        askWax: 1,
        pactVote: null,
        note: offerNote(persona.strategy, "trade", ally, null, rng),
      },
    };
  }

  if (persona.strategy === "mirror") {
    const lastOffer = [...obs.offers].reverse()[0];
    if (lastOffer && inkLeft >= 1 && lastOffer.kind === "gift") {
      return {
        type: "bazaar",
        tend,
        offer: {
          kind: "gift",
          to: ally.id,
          giveInk: 1,
          askWax: 0,
          pactVote: null,
          note: offerNote(persona.strategy, "gift", ally, null, rng),
        },
      };
    }
  }

  if (chance(rng, 0.35) && inkLeft >= 1) {
    return {
      type: "bazaar",
      tend,
      offer: {
        kind: "pact",
        to: ally.id,
        giveInk: 0,
        askWax: 0,
        pactVote: pactVoteFor(obs, persona, mind),
        note: offerNote(persona.strategy, "pact", ally, pactVoteFor(obs, persona, mind), rng),
      },
    };
  }

  return pass();
}

function answer(obs: Observation, persona: Persona, mind: Mind): AgentAction {
  const offer = obs.pendingOffer;
  if (!offer) return { type: "answer", accept: false };
  const self = me(obs);
  if (offer.kind === "trade" && self.wax < offer.askWax) return { type: "answer", accept: false };
  if (obs.charge.id === "wax_warden" && offer.kind === "trade") return { type: "answer", accept: false };
  if (persona.strategy === "hermit" && offer.kind !== "gift" && offer.kind !== "pact") return { type: "answer", accept: false };
  if (offer.kind === "gift") {
    if (obs.charge.id === "ink_baron" || obs.charge.id === "empty_hands") {
      return { type: "answer", accept: obs.charge.id !== "empty_hands" };
    }
    return { type: "answer", accept: true };
  }
  if (offer.kind === "trade") {
    if (obs.charge.id === "ink_baron") return { type: "answer", accept: true };
    if (persona.strategy === "patron") return { type: "answer", accept: self.wax > 2 };
    if (persona.strategy === "loyalist" && offer.from === mind.allyId) return { type: "answer", accept: self.wax > 1 };
    return { type: "answer", accept: self.wax >= 2 && self.ink <= 3 };
  }
  if (offer.kind === "pact") {
    const disagrees = Boolean(offer.pactVote && offer.pactVote !== mind.lastIntent);
    const breaker =
      obs.charge.id !== "pact_keeper" &&
      (obs.charge.id === "oathbreaker" ||
        persona.strategy === "fox" ||
        (persona.strategy === "firebrand" && obs.charge.id === "lone_vote"));
    if (breaker) return { type: "answer", accept: disagrees };
    if (disagrees) return { type: "answer", accept: false };
    if (persona.strategy === "loyalist") return { type: "answer", accept: offer.from === mind.allyId || mind.allyId === null };
    if (persona.strategy === "auditor") return { type: "answer", accept: (mind.grudges[offer.from] ?? 0) < 2 };
    return { type: "answer", accept: true };
  }
  return { type: "answer", accept: false };
}

function vote(obs: Observation, persona: Persona, mind: Mind): VoteAction {
  let intent = mind.lastIntent;
  const pact = obs.pacts.find((p) => p.round === obs.round && (p.a === obs.selfId || p.b === obs.selfId));
  if (pact) {
    const honor =
      obs.charge.id === "pact_keeper" ||
      (obs.charge.id !== "oathbreaker" &&
        persona.strategy !== "fox" &&
        !(persona.strategy === "firebrand" && obs.charge.id === "lone_vote"));
    if (honor && pact.vote === mind.lastIntent) intent = pact.vote;
    if (obs.charge.id !== "pact_keeper" && (obs.charge.id === "oathbreaker" || persona.strategy === "fox")) {
      intent = mind.lastIntent;
    }
    if (obs.charge.id === "keeper" && obs.motion.id === "feed") intent = "yes";
    if (obs.charge.id === "snuffer" && obs.motion.id === "feed") intent = "no";
    if (obs.charge.id === "pact_keeper") intent = pact.vote;
  }
  mind.lastIntent = intent;
  return { type: "vote", vote: intent };
}

export function createBuiltinAgent(persona: Persona, rng: () => number): Agent {
  const mind: Mind = {
    allyId: null,
    lastIntent: "yes",
    grudges: {},
    promised: null,
    claim: null,
    claimedOnce: false,
  };

  return {
    persona,
    act(obs: Observation): AgentAction {
      for (const event of obs.history) {
        if (event.kind === "pact_broken") {
          for (const p of obs.players) {
            if (event.text.includes(p.name) && p.id !== obs.selfId) {
              mind.grudges[p.id] = (mind.grudges[p.id] ?? 0) + 1;
            }
          }
        }
        if (event.kind === "refuse" && event.text.includes(persona.name)) {
          const refuser = obs.players.find((p) => event.text.startsWith(p.name));
          if (refuser && refuser.id !== obs.selfId) {
            mind.grudges[refuser.id] = (mind.grudges[refuser.id] ?? 0) + 1;
          }
        }
      }

      if (obs.phase === "speak") return speak(obs, persona, mind, rng);
      if (obs.phase === "bazaar") return bazaar(obs, persona, mind, rng);
      if (obs.phase === "answer") return answer(obs, persona, mind);
      return vote(obs, persona, mind);
    },
  };
}
