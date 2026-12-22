import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";

const port = 4179;
const child = spawn(process.execPath, ["bin/tabletalk.mjs", "--port", String(port)], {
  stdio: ["ignore", "pipe", "pipe"],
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
  console.log("smoke ok");
} finally {
  child.kill("SIGTERM");
}
