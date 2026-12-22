import type { Agent, AgentAction, Observation, Persona } from "../engine/types.ts";

export function createModelAgent(persona: Persona): Agent {
  const envoy: Persona = {
    ...persona,
    strategy: "model",
    epithet: "the Envoy",
  };
  return {
    persona: envoy,
    async act(observation: Observation): Promise<AgentAction> {
      const response = await fetch("/api/decide", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ persona: envoy, observation }),
      });
      if (!response.ok) {
        throw new Error(`Model seat failed (${response.status})`);
      }
      return (await response.json()) as AgentAction;
    },
  };
}
