import { preview } from "vite";
import { spawn } from "node:child_process";
const server = await preview({
  preview: { port: 4173, strictPort: true, host: "127.0.0.1" },
});
try {
  for (const name of process.argv.slice(2)) {
    if (!["dual", "browser", "workflow", "navigation"].includes(name))
      throw Error("Unknown suite");

    const child = spawn(process.execPath, ["tests/" + name + ".mjs"], {
      env: { ...process.env, F3_URL: "http://127.0.0.1:4173/" },
      stdio: "inherit",
      windowsHide: true,
    });
    const code = await new Promise((resolve, reject) => {
      child.once("close", resolve);
      child.once("error", reject);
    });
    if (code !== 0) {
      process.exitCode = 1;
      break;
    }
  }
} finally {
  await server.close();
}
