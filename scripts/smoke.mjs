import { spawn, spawnSync } from "node:child_process";
import http from "node:http";
import { setTimeout as delay } from "node:timers/promises";

const port = 4179;
const child = spawn(process.execPath, ["bin/tabletalk.mjs", "--port", String(port)], {
  stdio: ["ignore", "pipe", "pipe"],
  env: { ...process.env, OPENAI_API_KEY: "", TABLETALK_API_KEY: "" },
});

let output = "";
child.stdout.on("data", (chunk) => {
  output += chunk.toString();
});
child.stderr.on("data", (chunk) => {
  output += chunk.toString();
});

async function waitForServer() {
  for (let i = 0; i < 40; i++) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/api/status`);
      if (response.ok) return;
    } catch {
      // still booting
    }
    await delay(100);
  }
  throw new Error(`Server did not start.\n${output}`);
}

function rawStatus(requestPath) {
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

function checkSeedReplay() {
  const script = `
    import { logsEqual, runMatch } from "./src/engine/match.ts";
    const first = await runMatch({ seed: 42 });
    const replay = await runMatch({ seed: "42" });
    const other = await runMatch({ seed: 99 });
    if (!logsEqual(first, replay)) throw new Error("seed 42 did not replay exactly");
    if (logsEqual(first, other)) throw new Error("different seeds produced the same match");
    if (first.events.length < 30 || first.result.reveals.length !== 5) {
      throw new Error("seed 42 did not produce a full match");
    }
    if (first.events.at(-1)?.kind !== "reveal") throw new Error("match did not end with a reveal");
    console.log("seed replay ok");
  `;
  const result = spawnSync(process.execPath, ["--experimental-strip-types", "--input-type=module", "-e", script], {
    encoding: "utf8",
  });
  if (result.status !== 0) {
    throw new Error(`Seed replay check failed.\n${result.stdout}\n${result.stderr}`);
  }
}

try {
  await waitForServer();
  const page = await fetch(`http://127.0.0.1:${port}/?seed=42`);
  const html = await page.text();
  if (!page.ok || !html.includes("Tabletalk")) {
    throw new Error("Spectator page did not load");
  }
  const status = await fetch(`http://127.0.0.1:${port}/api/status`);
  const body = await status.json();
  if (typeof body.llm !== "boolean") {
    throw new Error("Status endpoint is malformed");
  }

  const malformed = await rawStatus("/%E0%A4%A");
  if (malformed !== 400) {
    throw new Error(`Malformed URI returned ${malformed}, expected 400`);
  }

  const blocked = await fetch(`http://127.0.0.1:${port}/api/decide`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: "https://evil.example" },
    body: JSON.stringify({ observation: { phase: "vote" }, persona: { name: "Mira" } }),
  });
  if (blocked.status !== 403) {
    throw new Error(`Bad Origin returned ${blocked.status}, expected 403`);
  }

  const allowed = await fetch(`http://127.0.0.1:${port}/api/decide`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: `http://127.0.0.1:${port}` },
    body: JSON.stringify({ observation: { phase: "vote" }, persona: { name: "Mira" } }),
  });
  if (allowed.status !== 200) {
    throw new Error(`Local Origin returned ${allowed.status}, expected 200`);
  }

  checkSeedReplay();
  console.log("smoke ok");
} finally {
  child.kill("SIGTERM");
}
