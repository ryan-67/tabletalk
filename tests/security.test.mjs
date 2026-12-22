import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { isLocalOrigin } from "../server/origin.mjs";
import { resolveStaticPath } from "../server/paths.mjs";
import { decide, fallback, validateAction } from "../server/llm.mjs";

describe("static path guard", () => {
  const dist = path.resolve("/tmp/tabletalk-dist");

  it("keeps files inside dist", () => {
    expect(resolveStaticPath(dist, "/")).toBe(path.join(dist, "index.html"));
    expect(resolveStaticPath(dist, "/assets/app.js")).toBe(path.join(dist, "assets/app.js"));
  });

  it("rejects parent traversal and a sibling prefix", () => {
    expect(resolveStaticPath(dist, "/../package.json")).toBeNull();
    expect(resolveStaticPath(dist, "/../../etc/passwd")).toBeNull();
    const sibling = `${dist}-backup`;
    expect(sibling.startsWith(dist)).toBe(true);
    expect(sibling.startsWith(dist + path.sep)).toBe(false);
    expect(resolveStaticPath(dist, `/../${path.basename(sibling)}/secret.txt`)).toBeNull();
  });
});

describe("local origin guard", () => {
  it("allows only localhost origins", () => {
    expect(isLocalOrigin("http://127.0.0.1:4173")).toBe(true);
    expect(isLocalOrigin("http://localhost:5173")).toBe(true);
    expect(isLocalOrigin("http://[::1]:4173")).toBe(true);
  });

  it("rejects missing, foreign, and lookalike origins", () => {
    expect(isLocalOrigin(undefined)).toBe(false);
    expect(isLocalOrigin("null")).toBe(false);
    expect(isLocalOrigin("https://evil.example")).toBe(false);
    expect(isLocalOrigin("http://127.0.0.1.evil.example")).toBe(false);
    expect(isLocalOrigin("http://localhost.attacker.test")).toBe(false);
  });
});

describe("model response guard", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("accepts a phase-correct action and rejects a mismatched one", () => {
    expect(validateAction({ type: "vote", vote: "yes" }, "vote")).toEqual({ type: "vote", vote: "yes" });
    expect(validateAction({ type: "vote", vote: "maybe" }, "vote")).toBeNull();
    expect(validateAction({ type: "speak", text: "Hello." }, "vote")).toBeNull();
    expect(
      validateAction(
        { type: "speak", text: "I will watch.", claim: "Keeper", nameAlly: null, accuse: null },
        "speak",
      ),
    ).toMatchObject({ type: "speak", claim: "Keeper" });
  });

  it("falls back when the model returns an invalid action", async () => {
    vi.stubEnv("OPENAI_API_KEY", "test-key");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({ choices: [{ message: { content: '{"type":"vote","vote":"maybe"}' } }] }),
      })),
    );
    const observation = { phase: "vote" };
    await expect(decide({ persona: { name: "Mira Voss", epithet: "the Broker" }, observation })).resolves.toEqual(
      fallback(observation),
    );
  });

  it("falls back when the model request times out", async () => {
    vi.stubEnv("OPENAI_API_KEY", "test-key");
    vi.stubEnv("TABLETALK_TIMEOUT_MS", "30");
    vi.stubGlobal(
      "fetch",
      vi.fn((_url, init) => {
        return new Promise((_resolve, reject) => {
          const signal = init?.signal;
          if (!signal) {
            reject(new Error("missing timeout signal"));
            return;
          }
          signal.addEventListener("abort", () => {
            const error = new Error("aborted");
            error.name = "AbortError";
            reject(error);
          });
        });
      }),
    );
    const observation = { phase: "answer" };
    await expect(decide({ persona: { name: "Mira Voss", epithet: "the Broker" }, observation })).resolves.toEqual(
      fallback(observation),
    );
  });
});

describe("decide endpoint", () => {
  let child;

  afterEach(() => {
    child?.kill("SIGTERM");
    child = undefined;
  });

  it("rejects a decide call that does not come from a local origin", async () => {
    const port = 4188;
    child = spawn(process.execPath, ["bin/tabletalk.mjs", "--port", String(port)], {
      stdio: "ignore",
      env: { ...process.env, OPENAI_API_KEY: "", TABLETALK_API_KEY: "" },
    });
    await waitFor(`http://127.0.0.1:${port}/api/status`);

    const blocked = await fetch(`http://127.0.0.1:${port}/api/decide`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://evil.example" },
      body: JSON.stringify({ observation: { phase: "vote" }, persona: { name: "Mira" } }),
    });
    expect(blocked.status).toBe(403);

    const missing = await fetch(`http://127.0.0.1:${port}/api/decide`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ observation: { phase: "vote" }, persona: { name: "Mira" } }),
    });
    expect(missing.status).toBe(403);

    const allowed = await fetch(`http://127.0.0.1:${port}/api/decide`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: `http://127.0.0.1:${port}` },
      body: JSON.stringify({ observation: { phase: "vote" }, persona: { name: "Mira" } }),
    });
    expect(allowed.status).toBe(200);
    expect(await allowed.json()).toEqual({ type: "vote", vote: "no" });
  });

  it("returns 400 for a malformed URI sequence", async () => {
    const port = 4192;
    child = spawn(process.execPath, ["bin/tabletalk.mjs", "--port", String(port)], {
      stdio: "ignore",
      env: { ...process.env, OPENAI_API_KEY: "", TABLETALK_API_KEY: "" },
    });
    await waitFor(`http://127.0.0.1:${port}/api/status`);
    const status = await rawStatus(port, "/%E0%A4%A");
    expect(status).toBe(400);
    const again = await fetch(`http://127.0.0.1:${port}/api/status`);
    expect(again.ok).toBe(true);
  });

  it("does not serve a file outside dist", async () => {
    const port = 4189;
    const dist = path.resolve("dist");
    const escaped = path.resolve("dist-escape-probe.txt");
    fs.writeFileSync(escaped, "should-not-be-served");
    child = spawn(process.execPath, ["bin/tabletalk.mjs", "--port", String(port)], {
      stdio: "ignore",
      env: { ...process.env, OPENAI_API_KEY: "", TABLETALK_API_KEY: "" },
    });
    try {
      await waitFor(`http://127.0.0.1:${port}/api/status`);
      const response = await fetch(`http://127.0.0.1:${port}/../dist-escape-probe.txt`);
      const text = await response.text();
      expect(text).not.toContain("should-not-be-served");
      expect(resolveStaticPath(dist, "/../dist-escape-probe.txt")).toBeNull();
    } finally {
      fs.rmSync(escaped, { force: true });
    }
  });
});

function rawStatus(port, requestPath) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: "127.0.0.1", port, path: requestPath, method: "GET" },
      (res) => {
        res.resume();
        res.on("end", () => resolve(res.statusCode));
      },
    );
    req.on("error", reject);
    req.end();
  });
}

async function waitFor(url) {
  for (let i = 0; i < 40; i++) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // still booting
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`Server did not start: ${url}`);
}
