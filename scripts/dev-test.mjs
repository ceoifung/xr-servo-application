import { spawn } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const tauri = require.resolve("@tauri-apps/cli/tauri.js");
const child = spawn(process.execPath, [tauri, "dev"], {
  stdio: "inherit",
  env: {
    ...process.env,
    VITE_OFFICIAL_CATALOG: "http://127.0.0.1:8787/catalog.json",
  },
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => child.kill(signal));
}
child.on("exit", (code) => process.exit(code ?? 1));
