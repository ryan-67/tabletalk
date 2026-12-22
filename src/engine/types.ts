export type Vote = "yes" | "no";

export type MotionId = "feed" | "open_pot" | "tithe" | "censure" | "dividend";

export type StrategyId =
  | "broker"
  | "fox"
  | "loyalist"
  | "auditor"
  | "patron"
  | "hermit"
  | "firebrand"
  | "mirror"
  | "model";

export type Phase = "setup" | "speak" | "bazaar" | "answer" | "vote" | "resolve" | "reveal";

export interface Persona {
  id: string;
  name: string;
  epithet: string;
  strategy: StrategyId;
  ink: string;
}

export interface ChargeDef {
  id: string;
  title: string;
  secret: string;
}

export interface MotionDef {
  id: MotionId;
  title: string;
  rule: string;
}

export interface PublicPlayer {
  id: string;
  name: string;
  epithet: string;
  strategy: StrategyId;
  seat: number;
  ink: number;
  wax: number;
  claimedCharge: string | null;
  namedAlly: string | null;
  accused: string | null;
}

export interface Offer {
  id: string;
  round: number;
  from: string;
  to: string;
  kind: "gift" | "trade" | "pact";
  giveInk: number;
  askWax: number;
  pactVote: Vote | null;
  note: string;
  status: "pending" | "accepted" | "refused" | "void";
}

export interface Pact {
  id: string;
  round: number;
  a: string;
  b: string;
  vote: Vote;
  brokenBy: string[];
}

export interface Snapshot {
  round: number;
  phase: Phase;
  lantern: number;
  lanternLit: boolean;
  pot: number;
  motion: MotionDef | null;
  players: PublicPlayer[];
  offers: Offer[];
  pacts: Pact[];
  lastVotes: Record<string, Vote> | null;
}

export interface MatchEvent {
  i: number;
  round: number;
  phase: Phase;
  kind: string;
  text: string;
  snapshot: Snapshot;
}

export interface ChargeReveal {
  playerId: string;
  chargeId: string;
  title: string;
  secret: string;
  fulfilled: boolean;
  claimedCharge: string | null;
  score: number;
  ink: number;
  wax: number;
}

export interface MatchResult {
  reveals: ChargeReveal[];
  winnerId: string;
  lanternLit: boolean;
}

export interface MatchLog {
  version: 1;
  seed: number;
  seedLabel: string;
  lineup: string[];
  events: MatchEvent[];
  result: MatchResult;
}

export interface SpeakAction {
  type: "speak";
  text: string;
  claim: string | null;
  nameAlly: string | null;
  accuse: string | null;
}

export interface BazaarAction {
  type: "bazaar";
  tend: boolean;
  offer: {
    kind: "gift" | "trade" | "pact";
    to: string;
    giveInk: number;
    askWax: number;
    pactVote: Vote | null;
    note: string;
  } | null;
}

export interface AnswerAction {
  type: "answer";
  accept: boolean;
}

export interface VoteAction {
  type: "vote";
  vote: Vote;
}

export type AgentAction = SpeakAction | BazaarAction | AnswerAction | VoteAction;

export interface Observation {
  selfId: string;
  charge: ChargeDef;
  round: number;
  rounds: number;
  phase: Phase;
  motion: MotionDef;
  lantern: number;
  pot: number;
  players: PublicPlayer[];
  offers: Offer[];
  pacts: Pact[];
  pendingOffer: Offer | null;
  history: { round: number; kind: string; text: string }[];
  feedPassedThisRound: boolean;
  tendedThisRound: boolean;
}

export interface Agent {
  persona: Persona;
  act(observation: Observation): AgentAction | Promise<AgentAction>;
}

export interface MatchOptions {
  seed: string | number;
  lineup?: string[];
  agents?: Agent[];
}
