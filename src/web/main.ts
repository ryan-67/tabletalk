import { createBuiltinAgents, defaultLineup, runMatch } from "../engine/match.ts";
import { personaById } from "../engine/catalog.ts";
import { seedFrom } from "../engine/rng.ts";
import type { MatchEvent, MatchLog, PublicPlayer } from "../engine/types.ts";
import { createModelAgent } from "../agents/model.ts";

const root = document.querySelector<HTMLDivElement>("#app");
if (!root) throw new Error("Missing #app");
const app: HTMLDivElement = root;

interface Status {
  llm: boolean;
  model: string | null;
}

const state = {
  seed: new URLSearchParams(location.search).get("seed") ?? "42",
  log: null as MatchLog | null,
  cursor: 0,
  playing: false,
  speed: 2,
  timer: 0,
  busy: false,
  error: "",
  modelSeat: false,
  status: { llm: false, model: null } as Status,
};

function seatPoint(index: number): string {
  return `seat seat-${index}`;
}

function currentEvent(): MatchEvent | null {
  if (!state.log) return null;
  return state.log.events[Math.min(state.cursor, state.log.events.length - 1)] ?? null;
}

function activeSpeaker(event: MatchEvent | null): string | null {
  if (!event || event.kind !== "speak") return null;
  const name = event.text.split(":")[0];
  const player = event.snapshot.players.find((p) => p.name === name);
  return player?.id ?? null;
}

function renderSeat(player: PublicPlayer, active: boolean): string {
  const claim = player.claimedCharge ? `Claims ${escapeHtml(player.claimedCharge)}` : "Commission sealed";
  return `
    <article class="${seatPoint(player.seat)}${active ? " active" : ""}">
      <h2>${escapeHtml(player.name)}</h2>
      <div class="epithet">${escapeHtml(player.epithet)}</div>
      <div class="chips"><span>${player.ink} ink</span><span>${player.wax} wax</span></div>
      <div class="claim">${claim}</div>
    </article>
  `;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function render(): void {
  const event = currentEvent();
  const snap = event?.snapshot;
  const done = Boolean(state.log && state.cursor >= state.log.events.length - 1 && !state.playing);
  const players = snap?.players ?? [];
  const speaker = activeSpeaker(event);
  const logLines = state.log ? state.log.events.slice(0, state.cursor + 1) : [];

  app.innerHTML = `
    <div class="shell">
      <header class="top">
        <div class="brand">
          <h1>Tabletalk</h1>
          <p>Five commissions. One lantern. Nothing said here is private.</p>
        </div>
        <div class="controls">
          <label class="field">Seed
            <input id="seed" type="text" value="${escapeHtml(state.seed)}" spellcheck="false" />
          </label>
          <button id="watch" ${state.busy ? "disabled" : ""}>Watch a match</button>
          <button id="replay" class="ghost" ${state.log && !state.busy ? "" : "disabled"}>Replay this seed</button>
          ${
            state.status.llm
              ? `<button id="model" class="ghost">${state.modelSeat ? "Model seated" : "Seat a model"}</button>`
              : ""
          }
        </div>
      </header>
      ${state.error ? `<p class="banner">${escapeHtml(state.error)}</p>` : ""}
      ${
        state.status.llm
          ? `<p class="note">A model key is present. Model seats are optional and are not seed-deterministic.</p>`
          : `<p class="note">Built-in agents need no API key. The same seed always replays the same match.</p>`
      }
      <div class="stage">
        <section class="table-wrap" aria-label="The table">
          <div class="felt"></div>
          ${players.map((p) => renderSeat(p, p.id === speaker)).join("")}
          <div class="lantern">
            <div class="flame${snap && !snap.lanternLit ? " out" : ""}"></div>
            <strong>${snap ? (snap.lanternLit ? `Lantern · ${snap.lantern}` : "Lantern out") : "The table is waiting"}</strong>
            <span>${snap ? `Pot · ${snap.pot} ink` : "Choose a seed and watch"}</span>
          </div>
          <div class="motion-card">
            <strong>${snap?.motion ? escapeHtml(snap.motion.title) : "No motion yet"}</strong>
            <div><span>${snap?.motion ? escapeHtml(snap.motion.rule) : "Public talk will appear in the record."}</span></div>
          </div>
        </section>
        <section class="record" aria-label="Public record">
          <header>
            <h2>Public record</h2>
            <p>${event ? `Round ${event.round} · ${event.phase}` : "Spectators see talk, offers, and votes."}</p>
          </header>
          <div class="log" id="log">
            ${
              logLines.length
                ? logLines
                    .map((line) => `<div class="line ${escapeHtml(line.kind)}">${escapeHtml(line.text)}</div>`)
                    .join("")
                : `<div class="line">The chairs are empty. Watch a match to hear the table.</div>`
            }
          </div>
        </section>
      </div>
      <div class="transport">
        <button id="play" class="ghost" ${state.log ? "" : "disabled"}>${state.playing ? "Pause" : "Play"}</button>
        <button id="step" class="ghost" ${state.log ? "" : "disabled"}>Step</button>
        <button id="speed" class="ghost">${state.speed}×</button>
        <span class="status">${
          state.log ? `Event ${Math.min(state.cursor + 1, state.log.events.length)} of ${state.log.events.length}` : "No match loaded"
        }</span>
      </div>
      ${done && state.log ? renderReveal(state.log) : ""}
    </div>
  `;

  const log = document.querySelector("#log");
  if (log) log.scrollTop = log.scrollHeight;
  if (done) document.querySelector(".reveal")?.scrollIntoView({ block: "nearest" });

  document.querySelector("#watch")?.addEventListener("click", () => {
    const input = document.querySelector<HTMLInputElement>("#seed");
    state.seed = input?.value.trim() || "42";
    void startMatch();
  });
  document.querySelector("#replay")?.addEventListener("click", () => {
    replayLog();
  });
  document.querySelector("#model")?.addEventListener("click", () => {
    state.modelSeat = !state.modelSeat;
    render();
  });
  document.querySelector("#play")?.addEventListener("click", () => togglePlay());
  document.querySelector("#step")?.addEventListener("click", () => step());
  document.querySelector("#speed")?.addEventListener("click", () => {
    state.speed = state.speed === 1 ? 2 : state.speed === 2 ? 4 : 1;
    if (state.playing) {
      stopTimer();
      schedule();
    }
    render();
  });
}

function renderReveal(log: MatchLog): string {
  const winner = log.result.reveals.find((r) => r.playerId === log.result.winnerId);
  const winnerName = log.events.at(-1)?.snapshot.players.find((p) => p.id === log.result.winnerId)?.name ?? "Someone";
  return `
    <section class="reveal">
      <h2>Commissions opened</h2>
      <p>${escapeHtml(winnerName)} finishes first with ${winner?.score ?? 0}. The lantern is ${
        log.result.lanternLit ? "still lit" : "out"
      }.</p>
      <div class="cards">
        ${log.result.reveals
          .map((reveal) => {
            const player = log.events.at(-1)?.snapshot.players.find((p) => p.id === reveal.playerId);
            const claimed = reveal.claimedCharge ? `Last claim: ${reveal.claimedCharge}` : "Never claimed a commission";
            return `
              <article class="card${reveal.playerId === log.result.winnerId ? " win" : ""}">
                <strong>${escapeHtml(player?.name ?? reveal.playerId)}</strong>
                <div>${escapeHtml(reveal.title)}</div>
                <p>${escapeHtml(reveal.secret)}</p>
                <div class="${reveal.fulfilled ? "ok" : "bad"}">${reveal.fulfilled ? "Fulfilled" : "Failed"}</div>
                <div>${reveal.ink} ink · ${reveal.wax} wax · ${reveal.score} points</div>
                <div>${escapeHtml(claimed)}</div>
              </article>
            `;
          })
          .join("")}
      </div>
    </section>
  `;
}

function stopTimer(): void {
  if (state.timer) window.clearTimeout(state.timer);
  state.timer = 0;
}

function schedule(): void {
  stopTimer();
  if (!state.playing || !state.log) return;
  const delay = Math.max(180, 900 / state.speed);
  state.timer = window.setTimeout(() => {
    if (!state.log) return;
    if (state.cursor >= state.log.events.length - 1) {
      state.playing = false;
      render();
      return;
    }
    state.cursor += 1;
    render();
    schedule();
  }, delay);
}

function togglePlay(): void {
  if (!state.log) return;
  if (state.cursor >= state.log.events.length - 1) state.cursor = 0;
  state.playing = !state.playing;
  render();
  if (state.playing) schedule();
  else stopTimer();
}

function step(): void {
  if (!state.log) return;
  state.playing = false;
  stopTimer();
  state.cursor = Math.min(state.cursor + 1, state.log.events.length - 1);
  render();
}

function replayLog(): void {
  if (!state.log) return;
  state.playing = false;
  stopTimer();
  state.cursor = 0;
  state.playing = true;
  render();
  schedule();
}

async function startMatch(): Promise<void> {
  state.busy = true;
  state.error = "";
  state.playing = false;
  stopTimer();
  render();
  try {
    const seed = state.seed;
    const lineup = defaultLineup(seedFrom(seed));
    let log: MatchLog;
    if (state.modelSeat && state.status.llm) {
      const agents = createBuiltinAgents(lineup, seedFrom(seed));
      const last = lineup.length - 1;
      const persona = personaById(lineup[last]!);
      agents[last] = createModelAgent(persona);
      log = await runMatch({ seed, lineup, agents });
    } else {
      log = await runMatch({ seed, lineup });
    }
    state.log = log;
    state.cursor = 0;
    state.playing = true;
    const url = new URL(location.href);
    url.searchParams.set("seed", seed);
    history.replaceState(null, "", url);
  } catch (error) {
    state.error = error instanceof Error ? error.message : "The match could not be seated.";
  } finally {
    state.busy = false;
    render();
    if (state.playing) schedule();
  }
}

async function boot(): Promise<void> {
  try {
    const response = await fetch("/api/status");
    if (response.ok) state.status = (await response.json()) as Status;
  } catch {
    state.status = { llm: false, model: null };
  }
  render();
  if (new URLSearchParams(location.search).has("seed")) {
    void startMatch();
  }
}

window.addEventListener("keydown", (event) => {
  if (event.target instanceof HTMLInputElement) return;
  if (event.code === "Space") {
    event.preventDefault();
    togglePlay();
  } else if (event.code === "ArrowRight") {
    step();
  }
});

void boot();
