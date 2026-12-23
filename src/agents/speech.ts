import { chance, pick } from "../engine/rng.ts";
import type { ChargeDef, Observation, PublicPlayer, StrategyId, Vote } from "../engine/types.ts";

function other(obs: Observation, id: string | null): PublicPlayer | undefined {
  if (!id) return undefined;
  return obs.players.find((p) => p.id === id);
}

function richest(obs: Observation): PublicPlayer {
  return obs.players.slice().sort((a, b) => b.ink - a.ink || a.seat - b.seat)[0]!;
}

function richestName(obs: Observation): string {
  const rich = richest(obs);
  return rich.id === obs.selfId ? "I" : rich.name;
}

function self(obs: Observation): PublicPlayer {
  return obs.players.find((p) => p.id === obs.selfId)!;
}

function lanternWord(obs: Observation): string {
  if (obs.lantern <= 0) return "The lantern is already out.";
  if (obs.lantern === 1) return "The lantern is on its last tick.";
  return `The lantern has ${obs.lantern} ticks left.`;
}

export function speakLine(
  strategy: StrategyId,
  obs: Observation,
  claim: ChargeDef | null,
  ally: PublicPlayer | null,
  accuse: PublicPlayer | null,
  intent: Vote,
  rng: () => number,
): string {
  const me = self(obs);
  const rich = richest(obs);
  const claimBit = claim
    ? `I am here as ${claim.title}.`
    : chance(rng, 0.45)
      ? "My commission stays sealed."
      : "Read my hands, not my papers.";
  const voteBit = intent === "yes" ? `I will vote yes on ${obs.motion.title}.` : `I will vote no on ${obs.motion.title}.`;
  const allyBit = ally ? `${ally.name} has my word this round.` : "";
  const accuseBit = accuse ? `${accuse.name} is playing a private game.` : "";

  const lines: Record<StrategyId, string[]> = {
    broker: [
      `${lanternWord(obs)} ${claimBit} ${allyBit} A fair trade beats a clever theft. ${voteBit}`,
      `${richestName(obs) === "I" ? "I hold the most ink" : `${rich.name} holds the most ink`}. A tithe and a tended wick would keep this table civil. ${voteBit}`,
      `${allyBit || "I can work with a careful partner."} ${claimBit} ${voteBit}`,
    ],
    fox: [
      `${claimBit} Trust the offer, not the smile. ${allyBit} ${voteBit}`,
      `I would hate to see ${richestName(obs) === "I" ? "anyone" : rich.name} walk off with the pot. ${accuseBit} ${voteBit}`,
      `${lanternWord(obs)} Funny how that helps some of us more than others. ${claimBit}`,
    ],
    loyalist: [
      `${allyBit || "I pick one partner and keep them."} ${claimBit} ${voteBit}`,
      `I do not trade away a friend for a single ink. ${allyBit} ${voteBit}`,
      `${lanternWord(obs)} My vote is already spoken. ${voteBit}`,
    ],
    auditor: [
      `${claimBit} I am counting ink, seals, and broken sentences. ${accuseBit} ${voteBit}`,
      `${richestName(obs) === "I" ? "I hold" : `${rich.name} holds`} ${rich.ink} ink. That is a fact, not a rumor. ${voteBit}`,
      `Claims are cheap. I will believe the vote. ${accuseBit} ${voteBit}`,
    ],
    patron: [
      `Seals decide the room. I will buy one if the price is sane. ${claimBit} ${voteBit}`,
      `${allyBit || "A bloc of three votes beats a pile of ink."} ${voteBit}`,
      `${me.wax} seals is not enough. ${voteBit} ${claimBit}`,
    ],
    hermit: [
      `I keep my ink close. ${claimBit} ${voteBit}`,
      `Do not send me gifts I did not ask for. ${voteBit}`,
      `${lanternWord(obs)} I will not fund a spectacle. ${voteBit}`,
    ],
    firebrand: [
      `${accuseBit || "Someone at this table is lying about the lantern."} ${voteBit}`,
      `${lanternWord(obs)} Say your vote out loud. ${claimBit}`,
      `Censure is a kindness compared with a quiet theft. ${accuseBit} ${voteBit}`,
    ],
    mirror: [
      `I heard the last speaker. I am adjusting. ${claimBit} ${voteBit}`,
      `${allyBit || "The room has a temperature. I match it."} ${voteBit}`,
      `Whatever ${richestName(obs) === "I" ? "the leader" : rich.name} wants, the rest of us should price it. ${voteBit}`,
    ],
    model: [
      `${claimBit} ${allyBit} ${voteBit}`,
    ],
  };

  let chosen = pick(lines[strategy], rng).replace(/\s+/g, " ").trim();
  if (!chosen.includes("vote yes") && !chosen.includes("vote no")) {
    chosen = `${chosen} ${voteBit}`;
  }
  return chosen.slice(0, 280);
}

export function offerNote(
  strategy: StrategyId,
  kind: "gift" | "trade" | "pact",
  target: PublicPlayer,
  pactVote: Vote | null,
  rng: () => number,
): string {
  if (kind === "pact") {
    const v = pactVote === "no" ? "no" : "yes";
    const notes = [
      `${target.name}, vote ${v} with me and I will remember it.`,
      `A pact, ${target.name}: we both vote ${v}.`,
      `Stand with me on ${v}, and I will stand with you.`,
    ];
    return pick(notes, rng);
  }
  if (kind === "gift") {
    return pick(
      [
        `A gift for ${target.name}. No seal required.`,
        `${target.name}, take this ink. Consider it a courtesy.`,
        `No bargain. Just ink, if you want it.`,
      ],
      rng,
    );
  }
  return pick(
    [
      `${target.name}, one ink for one of your seals.`,
      `Trade, ${target.name}: my ink for your wax.`,
      `I need a seal more than this ink. Your move.`,
    ],
    rng,
  );
}

export function claimFor(
  strategy: StrategyId,
  charge: ChargeDef,
  titles: string[],
  rng: () => number,
): string | null {
  const honest = charge.title;
  const liePool = titles.filter((t) => t !== honest);
  if (strategy === "auditor" || strategy === "loyalist") {
    return chance(rng, 0.8) ? honest : null;
  }
  if (strategy === "fox") {
    if (charge.id === "snuffer") return "Keeper";
    if (charge.id === "keeper") return chance(rng, 0.5) ? "Ink Baron" : honest;
    return chance(rng, 0.7) ? pick(liePool, rng) : honest;
  }
  if (strategy === "hermit") {
    return chance(rng, 0.55) ? null : honest;
  }
  if (strategy === "firebrand") {
    return chance(rng, 0.6) ? honest : pick(liePool, rng);
  }
  if (strategy === "broker" || strategy === "patron" || strategy === "mirror") {
    return chance(rng, 0.55) ? honest : chance(rng, 0.5) ? pick(liePool, rng) : null;
  }
  return honest;
}

export function othersOf(obs: Observation): PublicPlayer[] {
  return obs.players.filter((p) => p.id !== obs.selfId);
}

export function findPlayer(obs: Observation, id: string | null): PublicPlayer | undefined {
  return other(obs, id);
}
