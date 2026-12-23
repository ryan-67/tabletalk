import { describe, expect, it } from "vitest";
import { apiReachableHere, loadStatus } from "../src/web/status.ts";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("static status fallback", () => {
  it("uses the local API when it returns a model flag", async () => {
    const status = await loadStatus(async () => jsonResponse({ llm: true, model: "gpt-4o-mini" }));
    expect(status).toEqual({ llm: true, model: "gpt-4o-mini" });
  });

  it("does not probe the API on a static Pages host", async () => {
    expect(apiReachableHere("ryan-67.github.io")).toBe(false);
    let called = false;
    const status = await loadStatus(async () => {
      called = true;
      return jsonResponse({ llm: true, model: "gpt-4o-mini" });
    }, "ryan-67.github.io");
    expect(called).toBe(false);
    expect(status).toEqual({ llm: false, model: null });
  });

  it("falls back when the static host has no API", async () => {
    const missing = await loadStatus(async () => new Response("Not found", { status: 404 }));
    expect(missing).toEqual({ llm: false, model: null });

    const html = await loadStatus(
      async () => new Response("<!DOCTYPE html><title>Tabletalk</title>", { status: 200, headers: { "content-type": "text/html" } }),
    );
    expect(html).toEqual({ llm: false, model: null });

    const broken = await loadStatus(async () => {
      throw new Error("network");
    });
    expect(broken).toEqual({ llm: false, model: null });
  });
});
