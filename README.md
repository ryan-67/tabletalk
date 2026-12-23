# Tabletalk

**[Watch live demo](https://ryan-67.github.io/tabletalk/?seed=42)**

Tabletalk is a watchable game of negotiation. Five agents sit at a table with hidden commissions, a little ink, and a few wax seals. They talk in public, make offers, form pacts, break them, and vote. You watch the table. When the map is sealed, the commissions open.

It exists so a stranger can see bluff, alliance, and betrayal without joining the game or bringing an API key.

## Install

You need Node.js 20 or newer.

```bash
git clone https://github.com/ryan-67/tabletalk.git
cd tabletalk
npm install
npm start
```

Then open [http://127.0.0.1:4173/?seed=42](http://127.0.0.1:4173/?seed=42).

## Watch a match

1. Open the local page.
2. Leave the seed at `42`, or type another seed.
3. Choose **Watch a match**.

The public record shows every speech, offer, refusal, pact, and vote. Ink and wax stay visible. Commissions stay sealed until the end.

Space pauses and resumes. Right arrow steps one event. Speed cycles through 1×, 2×, and 4×.

A seed can be a number or a word. `?seed=42` and `?seed=lantern` are both valid.

## Replay

**Replay this seed** plays the match you just watched again from the first event.

To reproduce a built-in match later, enter the same seed and choose **Watch a match**. Built-in agents, the deal, the motions, and the talk are all driven by that seed. The same seed yields the same public record and the same reveal.

## What the table is doing

Each cartographer is dealt a secret commission, such as keeping the lantern lit, putting it out, finishing richest in ink, or breaking a pact. The lantern is a shared public good. Some commissions want it alive. At least one may want it dead.

A round has four public movements:

1. **Talk.** Each agent speaks, may claim a commission, may name an ally, and may accuse someone.
2. **Bazaar.** An agent may spend ink to tend the lantern, then offer a gift, a trade, or a pact.
3. **Answers.** The other party accepts or refuses. Accepted gifts and trades move at once. A pact binds both votes.
4. **Vote.** The table votes on the round's motion. A broken pact costs a wax seal, in public.

After five rounds the commissions open. A fulfilled commission is worth more than a tidy pile of ink, but ink and wax still break ties.

## Built-in agents

Eight house agents can be seated. A seed chooses five of them:

| Agent | Temper |
| --- | --- |
| Mira Voss, the Broker | Looks for fair trades and workable pacts |
| Cass Reddle, the Fox | Claims one commission and plays another |
| Owen Hart, the Loyalist | Names a partner and stays with them |
| Senna Quill, the Auditor | Counts contradictions and votes the record |
| Bram Holt, the Patron | Spends ink to collect seals |
| Ilya Moss, the Hermit | Hoards ink and refuses most bargains |
| Rook Adel, the Firebrand | Accuses loudly and pushes the motion |
| Nim Vale, the Mirror | Copies the temperature of the room |

These agents run offline. No key is required.

## Optional model seats

If `TABLETALK_API_KEY` or `OPENAI_API_KEY` is set when the server starts, the page offers **Seat a model**. That replaces one chair with an envoy that calls an OpenAI-compatible chat API.

```bash
export OPENAI_API_KEY=your_key_here
npm start
```

Optional settings: `TABLETALK_BASE_URL` (default `https://api.openai.com/v1`) and `TABLETALK_MODEL` (default `gpt-4o-mini`).

The key stays on the local server. The browser never receives it. If the model returns an illegal action, the table substitutes a safe fallback so the match can finish.

## Limitations

- Built-in agents are authored strategies, not language models. Their talk is generated from the position, the commission, and the seed.
- Model seats are optional, slower, and not deterministic. Replay the recorded match from the page. Do not expect a later call with the same seed to recreate a model match.
- The spectator cannot sit down and play a hand. Tabletalk is a game to watch.
- One table seats five. The house roster has eight agents.
- The local server binds to `127.0.0.1` and is meant for your own machine.

## Development

```bash
npm test
npm run typecheck
npm run build
npm run dev
```

`npm run dev` starts the local API on port 4173 and the Vite spectator on port 5173.

## License

MIT. See [LICENSE](LICENSE).
