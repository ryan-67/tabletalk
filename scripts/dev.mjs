import { spawn } from "node:child_process";

const server = spawn(process.execPath, ["bin/tabletalk.mjs", "--port", "4173"], {
  stdio: "inherit",
});
const vite = spawn("npx", ["vite", "--port", "5173", "--strictPort"], {
  stdio: "inherit",
});

function shutdown() {
  server.kill("SIGTERM");
  vite.kill("SIGTERM");
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
