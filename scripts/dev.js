// Starts the local MLNPM bridge and the React GUI together: `npm run dev`
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const viteBin = join(dirname(require.resolve("vite/package.json")), "bin", "vite.js");

const procs = [
    ["bridge", [join(root, "local-bridge", "server.js")]],
    ["gui", [viteBin]],
].map(([name, args]) => {
    const child = spawn(process.execPath, args, { cwd: root, stdio: "inherit", shell: false });
    child.on("exit", (code) => {
        console.log(`[${name}] exited with code ${code}`);
        shutdown(code ?? 0);
    });
    return child;
});

let stopping = false;
function shutdown(code) {
    if (stopping) return;
    stopping = true;
    for (const p of procs) if (p.exitCode === null) p.kill();
    process.exit(code);
}
process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));
