import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const server = spawn(process.execPath, ["server/index.mjs"], {
  cwd: root,
  stdio: "inherit",
  env: { ...process.env, PORT: "8787" },
});
const vite = spawn(process.execPath, [path.join(root, "node_modules", "vite", "bin", "vite.js")], {
  cwd: root,
  stdio: "inherit",
});

function stop() {
  server.kill("SIGTERM");
  vite.kill("SIGTERM");
}

process.on("SIGINT", () => {
  stop();
  process.exit(0);
});
process.on("SIGTERM", () => {
  stop();
  process.exit(0);
});
server.on("exit", (code) => {
  if (code) {
    vite.kill("SIGTERM");
    process.exit(code);
  }
});
vite.on("exit", (code) => {
  if (code) {
    server.kill("SIGTERM");
    process.exit(code);
  }
});
