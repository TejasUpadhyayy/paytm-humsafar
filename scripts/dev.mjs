// Starts the API and the web app together. Use --prod to serve the production build.
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const prod = process.argv.includes("--prod");
const windows = process.platform === "win32";

if (prod && !existsSync(path.join(root, "apps", "web", ".next", "BUILD_ID"))) {
  console.error("No production build found. Run: npm run build");
  process.exit(1);
}

const reload = prod ? [] : ["--reload", "--reload-dir", "humsafar"];
const children = [
  spawn("uv", ["run", "uvicorn", "humsafar.main:app", "--port", "8100", ...reload], {
    cwd: path.join(root, "apps", "api"),
    stdio: "inherit",
    shell: windows,
  }),
  spawn("npm", ["run", prod ? "start" : "dev", "-w", "apps/web"], {
    cwd: root,
    stdio: "inherit",
    shell: windows,
  }),
];

/** On Windows a child is a shell, so its whole tree has to be ended, not just the shell. */
function end(child) {
  if (child.exitCode !== null || !child.pid) return;
  if (windows) spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  else child.kill();
}

let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) end(child);
  process.exitCode = code;
}
for (const child of children) child.on("exit", (code) => stop(code ?? 0));
process.on("SIGINT", () => stop());
process.on("SIGTERM", () => stop());
