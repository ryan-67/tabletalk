const CHARGE_TITLES = [
  "Keeper",
  "Snuffer",
  "Ink Baron",
  "Wax Warden",
  "Kingmaker",
  "Spoiler",
  "Pact Keeper",
  "Oathbreaker",
  "Empty Hands",
  "Lone Vote",
  "Gift Giver",
  "Last Laugh",
];

const DEFAULT_TIMEOUT_MS = 15_000;

function apiKey() {
  return process.env.TABLETALK_API_KEY || process.env.OPENAI_API_KEY || "";
}

function timeoutMs() {
  const raw = Number(process.env.TABLETALK_TIMEOUT_MS || DEFAULT_TIMEOUT_MS);
  if (!Number.isFinite(raw) || raw <= 0) return DEFAULT_TIMEOUT_MS;
  return Math.min(Math.floor(raw), 60_000);
}

export function llmStatus() {
  const key = apiKey();
  return {
    llm: Boolean(key),
    model: key ? process.env.TABLETALK_MODEL || "gpt-4o-mini" : null,
  };
}

export function fallback(observation) {
  if (observation?.phase === "speak") {
    return {
      type: "speak",
      text: "I will keep my commission close and watch the vote.",
      claim: null,
      nameAlly: null,
      accuse: null,
    };
  }
  if (observation?.phase === "bazaar") return { type: "bazaar", tend: false, offer: null };
  if (observation?.phase === "answer") return { type: "answer", accept: false };
  return { type: "vote", vote: "no" };
}

function extractJson(text) {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
}

function isNullableString(value) {
  return value === null || typeof value === "string";
}

function validOffer(offer) {
  if (offer === null) return true;
  if (!offer || typeof offer !== "object" || Array.isArray(offer)) return false;
  if (offer.kind !== "gift" && offer.kind !== "trade" && offer.kind !== "pact") return false;
  if (typeof offer.to !== "string" || offer.to.length === 0 || offer.to.length > 40) return false;
  if (typeof offer.giveInk !== "number" || !Number.isFinite(offer.giveInk)) return false;
  if (typeof offer.askWax !== "number" || !Number.isFinite(offer.askWax)) return false;
  if (offer.pactVote !== null && offer.pactVote !== "yes" && offer.pactVote !== "no") return false;
  if (typeof offer.note !== "string" || offer.note.length > 280) return false;
  return true;
}

/** Return a phase-correct action, or null when the model output is unusable. */
export function validateAction(value, phase) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  if (phase === "speak") {
    if (value.type !== "speak") return null;
    if (typeof value.text !== "string" || value.text.trim().length === 0 || value.text.length > 280) return null;
    if (value.claim !== null && (typeof value.claim !== "string" || !CHARGE_TITLES.includes(value.claim))) return null;
    if (!isNullableString(value.nameAlly) || !isNullableString(value.accuse)) return null;
    return {
      type: "speak",
      text: value.text,
      claim: value.claim,
      nameAlly: value.nameAlly,
      accuse: value.accuse,
    };
  }
  if (phase === "bazaar") {
    if (value.type !== "bazaar" || typeof value.tend !== "boolean" || !validOffer(value.offer)) return null;
    return { type: "bazaar", tend: value.tend, offer: value.offer };
  }
  if (phase === "answer") {
    if (value.type !== "answer" || typeof value.accept !== "boolean") return null;
    return { type: "answer", accept: value.accept };
  }
  if (phase === "vote") {
    if (value.type !== "vote" || (value.vote !== "yes" && value.vote !== "no")) return null;
    return { type: "vote", vote: value.vote };
  }
  return null;
}

function readModelText(data) {
  if (!data || typeof data !== "object" || !Array.isArray(data.choices) || data.choices.length === 0) return null;
  const content = data.choices[0]?.message?.content;
  return typeof content === "string" ? content : null;
}

export async function decide(body) {
  const observation = body?.observation;
  const persona = body?.persona;
  const phase = observation?.phase;
  if (!observation || !persona) return fallback(observation);
  const key = apiKey();
  if (!key) return fallback(observation);

  const base = (process.env.TABLETALK_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
  const model = process.env.TABLETALK_MODEL || "gpt-4o-mini";
  const prompt = {
    role: persona.name,
    epithet: persona.epithet,
    rules:
      "You are seated at Tabletalk. Return only JSON for your next action. Speak with type speak and fields text, claim, nameAlly, accuse. Bazaar uses type bazaar, tend boolean, and offer or null. Offer kind is gift, trade, or pact. Answer uses type answer and accept boolean. Vote uses type vote and vote yes or no. Claim must be one of: " +
      CHARGE_TITLES.join(", ") +
      ", or null. Do not invent player ids.",
    observation,
  };

  try {
    const response = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.7,
        messages: [
          {
            role: "system",
            content:
              "You play a hidden-commission negotiation game. Be concise, in character, and reply with one JSON object only.",
          },
          { role: "user", content: JSON.stringify(prompt) },
        ],
      }),
      signal: AbortSignal.timeout(timeoutMs()),
    });
    if (!response.ok) return fallback(observation);
    const data = await response.json();
    const text = readModelText(data);
    if (text === null) return fallback(observation);
    const parsed = extractJson(text);
    const action = validateAction(parsed, phase);
    return action ?? fallback(observation);
  } catch {
    return fallback(observation);
  }
}
