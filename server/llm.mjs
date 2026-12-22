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

function apiKey() {
  return process.env.TABLETALK_API_KEY || process.env.OPENAI_API_KEY || "";
}

export function llmStatus() {
  const key = apiKey();
  return {
    llm: Boolean(key),
    model: key ? process.env.TABLETALK_MODEL || "gpt-4o-mini" : null,
  };
}

function fallback(observation) {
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

export async function decide(body) {
  const observation = body?.observation;
  const persona = body?.persona;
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
    });
    if (!response.ok) return fallback(observation);
    const data = await response.json();
    const text = data?.choices?.[0]?.message?.content ?? "";
    const parsed = extractJson(text);
    if (!parsed || typeof parsed !== "object") return fallback(observation);
    return parsed;
  } catch {
    return fallback(observation);
  }
}
