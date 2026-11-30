// MLNPM local bridge
// ------------------------------------------------------------
// A deliberately small HTTP server that lets the GUI call the
// *existing* MLNPM CLI (@mlnpm/cli) on this computer.
//
//   React GUI  ->  this bridge (127.0.0.1 only)  ->  mlnpm CLI / @mlnpm/runtime
//
// It never runs a shell, never accepts a command from the client,
// and only accepts package names that exist in the MLNPM registry.
// ------------------------------------------------------------

import http from "node:http";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { chmodSync } from "node:fs";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");
const require = createRequire(import.meta.url);

const HOST = "127.0.0.1";
const PORT = Number(process.env.MLNPM_BRIDGE_PORT || 4519);
const GUI_PORT = Number(process.env.MLNPM_GUI_PORT || 5173);

// Same default the CLI itself uses (app/cli/src/constants.ts).
const REGISTRY_URL = (process.env.MLNPM_REGISTRY || "https://mlnpm.onrender.com").replace(/\/+$/, "");

// The MLNPM CLI installs models into the project folder it runs in.
// The GUI uses its own dedicated project folder for that.
const WORKSPACE = resolve(process.env.MLNPM_WORKSPACE || join(ROOT, "mlnpm-workspace"));

// Which CLI to run. Default: the published @mlnpm/cli dependency.
// Set MLNPM_CLI to e.g. C:\...\mlnpm\app\cli\dist\index.js to use a local build.
function resolveCliEntry() {
    if (process.env.MLNPM_CLI) return resolve(process.env.MLNPM_CLI);
    try {
        const pkgPath = require.resolve("@mlnpm/cli/package.json");
        const pkg = JSON.parse(readFileSync(pkgPath, "utf-8"));
        const bin = typeof pkg.bin === "string" ? pkg.bin : pkg.bin?.mlnpm;
        return join(dirname(pkgPath), bin || pkg.main);
    } catch {
        return null;
    }
}
const CLI_ENTRY = resolveCliEntry();
const PREDICT_RUNNER = join(__dirname, "predict-runner.mjs");

const PACKAGE_NAME_RE = /^[a-z0-9][a-z0-9._-]{0,213}$/;
const ALLOWED_HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);
const ALLOWED_ORIGINS = new Set([
    `http://localhost:${GUI_PORT}`,
    `http://127.0.0.1:${GUI_PORT}`,
]);

// ---------------- workspace ----------------

function ensureWorkspace() {
    mkdirSync(WORKSPACE, { recursive: true });
    const pkgPath = join(WORKSPACE, "package.json");
    if (!existsSync(pkgPath)) {
        // The CLI requires a package.json in the folder it installs into.
        writeFileSync(
            pkgPath,
            JSON.stringify(
                { name: "mlnpm-gui-workspace", version: "1.0.0", private: true, type: "module" },
                null,
                2,
            ) + "\n",
        );
    }
}

function readWorkspacePkg() {
    try {
        return JSON.parse(readFileSync(join(WORKSPACE, "package.json"), "utf-8"));
    } catch {
        return {};
    }
}

// Mirrors the CLI's own logic (getMlnpmEntries + isInstalled) — read only.
function getInstalled() {
    const entries = readWorkspacePkg().mlnpm || {};
    const out = {};
    for (const [name, version] of Object.entries(entries)) {
        const scaffolded = existsSync(join(WORKSPACE, "node_modules", name, "package.json"));
        out[name] = { version, scaffolded };
    }
    return out;
}

function runtimeAvailable() {
    return (
        existsSync(join(WORKSPACE, "node_modules", "@mlnpm", "runtime", "package.json")) &&
        existsSync(join(WORKSPACE, "node_modules", "onnxruntime-node", "package.json"))
    );
}

// ---------------- registry ----------------

let registryCache = { at: 0, packages: null, error: null };

async function fetchJson(url, timeoutMs = 20000) {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || `HTTP ${res.status} ${res.statusText}`);
    return body;
}

async function getRegistryPackages(force = false) {
    const fresh = Date.now() - registryCache.at < 60_000;
    if (!force && fresh && registryCache.packages) return registryCache.packages;
    try {
        // Render free tier can take a while to wake up — allow a long timeout.
        const body = await fetchJson(`${REGISTRY_URL}/packages?limit=200`, 60000);
        const packages = (body.packages || []).map((p) => ({
            name: p.name,
            description: p.description || "",
            owner: p.owner || null,
            updatedAt: p.updated_at || null,
        }));
        registryCache = { at: Date.now(), packages, error: null };
        return packages;
    } catch (err) {
        registryCache = { ...registryCache, at: Date.now(), error: err.message };
        if (registryCache.packages) return registryCache.packages;
        throw err;
    }
}

// Throws if the registry can't be reached, so we never guess.
async function isKnownPackage(name) {
    if (typeof name !== "string" || !PACKAGE_NAME_RE.test(name)) return false;
    const pkgs = await getRegistryPackages();
    if (pkgs.some((p) => p.name === name)) return true;
    // Might be newly published — refresh once.
    const refreshed = await getRegistryPackages(true);
    return refreshed.some((p) => p.name === name);
}

// ---------------- CLI ----------------

// The CLI adds `"postinstall": "mlnpm restore"` to the project and then runs
// `npm install` for the runtime, so `mlnpm` must be callable by name. We put a
// tiny launcher for the very same CLI on PATH for the processes we start, so
// this works even when MLNPM isn't installed globally.
const SHIM_DIR = join(WORKSPACE, ".mlnpm-gui-bin");

function writeShims() {
    if (!CLI_ENTRY) return;
    mkdirSync(SHIM_DIR, { recursive: true });
    const sh = join(SHIM_DIR, "mlnpm");
    writeFileSync(sh, `#!/bin/sh\nexec "${process.execPath}" "${CLI_ENTRY}" "$@"\n`);
    try {
        chmodSync(sh, 0o755);
    } catch {}
    writeFileSync(join(SHIM_DIR, "mlnpm.cmd"), `@echo off\r\n"${process.execPath}" "${CLI_ENTRY}" %*\r\n`);
}

function cliEnv() {
    const env = { ...process.env, FORCE_COLOR: "0", NO_COLOR: "1", CI: "1" };
    const pathKey = Object.keys(env).find((k) => k.toUpperCase() === "PATH") || "PATH";
    env[pathKey] = SHIM_DIR + delimiter + (env[pathKey] || "");
    return env;
}

function runCliVersion() {
    return new Promise((resolveP) => {
        if (!CLI_ENTRY || !existsSync(CLI_ENTRY)) return resolveP(null);
        const child = spawn(process.execPath, [CLI_ENTRY, "--version"], {
            cwd: WORKSPACE,
            env: cliEnv(),
            shell: false,
            windowsHide: true,
        });
        let out = "";
        child.stdout.on("data", (d) => (out += d));
        child.on("error", () => resolveP(null));
        child.on("close", (code) => resolveP(code === 0 ? out.trim() : null));
    });
}

// One CLI operation at a time — the CLI edits package.json.
let busy = null;

/**
 * Runs `mlnpm <command> <name>` with spawn (no shell) and streams
 * NDJSON events to the HTTP response.
 */
function streamCli(res, command, name, label) {
    busy = { command, name };
    res.writeHead(200, {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Cache-Control": "no-cache",
        "X-Content-Type-Options": "nosniff",
    });
    const send = (obj) => res.write(JSON.stringify(obj) + "\n");
    send({ type: "start", command: `mlnpm ${command} ${name}`, cwd: WORKSPACE, label });

    const child = spawn(process.execPath, [CLI_ENTRY, command, name], {
        cwd: WORKSPACE,
        env: cliEnv(),
        shell: false,
        windowsHide: true,
    });

    const pump = (stream) => (chunk) => {
        const text = chunk.toString().replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "");
        for (const line of text.split(/\r?\n|\r/)) {
            if (line.trim()) send({ type: "log", stream, line });
        }
    };
    child.stdout.on("data", pump("stdout"));
    child.stderr.on("data", pump("stderr"));

    child.on("error", (err) => {
        send({ type: "log", stream: "stderr", line: `Could not start the MLNPM CLI: ${err.message}` });
    });

    child.on("close", (code, signal) => {
        busy = null;
        const installed = getInstalled();
        const present = !!installed[name]?.scaffolded;
        // Success is decided by the real exit code AND the real on-disk result.
        const ok = command === "install" ? code === 0 && present : code === 0 && !present;
        send({
            type: "end",
            ok,
            exitCode: code,
            signal,
            installed,
            runtimeAvailable: runtimeAvailable(),
        });
        res.end();
    });

    res.on("close", () => {
        // Client went away — let the CLI finish; package.json edits must not be cut mid-way.
    });
}

// ---------------- prediction ----------------

function runPredictRunner(mode, name, input) {
    return new Promise((resolveP) => {
        const child = spawn(process.execPath, [PREDICT_RUNNER, mode, name], {
            cwd: WORKSPACE,
            env: { ...process.env, MLNPM_WORKSPACE: WORKSPACE },
            shell: false,
            windowsHide: true,
        });
        let stdout = "";
        let stderr = "";
        const timer = setTimeout(() => child.kill(), 5 * 60_000);
        child.stdout.on("data", (d) => (stdout += d));
        child.stderr.on("data", (d) => (stderr += d));
        child.on("error", (err) => (stderr += err.message));
        child.on("close", (code) => {
            clearTimeout(timer);
            const marker = "__MLNPM_RESULT__";
            const idx = stdout.lastIndexOf(marker);
            let payload = null;
            if (idx !== -1) {
                try {
                    payload = JSON.parse(stdout.slice(idx + marker.length).trim());
                } catch {}
            }
            const logs = (idx === -1 ? stdout : stdout.slice(0, idx))
                .replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "")
                .split(/\r?\n|\r/)
                .map((l) => l.trimEnd())
                .filter(Boolean);
            const errLines = stderr.split(/\r?\n/).filter(Boolean);
            resolveP({ code, payload, logs: [...logs, ...errLines] });
        });
        child.stdin.end(JSON.stringify(input ?? {}));
    });
}

// ---------------- HTTP ----------------

function json(res, status, body) {
    res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
    });
    res.end(JSON.stringify(body));
}

function readBody(req, limit = 64 * 1024) {
    return new Promise((resolveP, reject) => {
        let size = 0;
        const chunks = [];
        req.on("data", (c) => {
            size += c.length;
            if (size > limit) {
                reject(new Error("Request too large"));
                req.destroy();
            } else chunks.push(c);
        });
        req.on("end", () => {
            try {
                resolveP(chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf-8")) : {});
            } catch {
                reject(new Error("Invalid JSON"));
            }
        });
        req.on("error", reject);
    });
}

function requestAllowed(req) {
    // Guard against DNS rebinding: only accept our own host name.
    if (!ALLOWED_HOSTS.has(String(req.headers.host || "").toLowerCase())) return false;
    // Browsers send Origin on cross-site requests; only the local GUI may call us.
    const origin = req.headers.origin;
    if (origin && !ALLOWED_ORIGINS.has(origin)) return false;
    if (req.method === "POST" && !String(req.headers["content-type"] || "").startsWith("application/json")) {
        return false;
    }
    return true;
}

const server = http.createServer(async (req, res) => {
    try {
        if (!requestAllowed(req)) return json(res, 403, { error: "Forbidden" });
        const url = new URL(req.url, `http://${req.headers.host}`);
        const route = `${req.method} ${url.pathname}`;

        if (route === "GET /api/status") {
            const cliVersion = await runCliVersion();
            let registry = { reachable: false, error: null, url: REGISTRY_URL };
            try {
                await getRegistryPackages(url.searchParams.get("refresh") === "1");
                registry.reachable = !registryCache.error;
                registry.error = registryCache.error;
            } catch (err) {
                registry.error = err.message;
            }
            return json(res, 200, {
                bridge: true,
                cli: { connected: !!cliVersion, version: cliVersion, entry: CLI_ENTRY },
                registry,
                workspace: WORKSPACE,
                runtimeAvailable: runtimeAvailable(),
                busy,
            });
        }

        if (route === "GET /api/packages") {
            try {
                const packages = await getRegistryPackages(url.searchParams.get("refresh") === "1");
                return json(res, 200, { packages, registryError: registryCache.error });
            } catch (err) {
                return json(res, 502, { error: `Could not reach the MLNPM registry: ${err.message}` });
            }
        }

        if (route === "GET /api/installed") {
            return json(res, 200, { installed: getInstalled(), runtimeAvailable: runtimeAvailable() });
        }

        if (route === "POST /api/install" || route === "POST /api/uninstall") {
            const command = route.endsWith("/install") ? "install" : "uninstall";
            const { name } = await readBody(req);
            if (!CLI_ENTRY || !existsSync(CLI_ENTRY)) {
                return json(res, 503, { error: "The MLNPM CLI was not found." });
            }
            if (busy) return json(res, 409, { error: "Another operation is already running. Please wait." });
            if (command === "install") {
                let known;
                try {
                    known = await isKnownPackage(name);
                } catch (err) {
                    return json(res, 502, { error: `Could not reach the MLNPM registry (${err.message}). Check your internet connection and try again.` });
                }
                if (!known) return json(res, 400, { error: "That model is not in the MLNPM registry." });
            }
            if (command === "uninstall" && !(typeof name === "string" && getInstalled()[name])) {
                return json(res, 400, { error: "That model is not installed." });
            }
            return streamCli(res, command, name);
        }

        if (route === "POST /api/describe" || route === "POST /api/predict") {
            const { name, input } = await readBody(req);
            if (typeof name !== "string" || !getInstalled()[name]?.scaffolded) {
                return json(res, 400, { error: "That model is not installed." });
            }
            if (!runtimeAvailable()) {
                return json(res, 400, {
                    error: "The MLNPM runtime is not installed in the workspace, so the model cannot run yet.",
                });
            }
            if (route === "POST /api/predict" && (typeof input !== "object" || input === null || Array.isArray(input))) {
                return json(res, 400, { error: "Invalid input." });
            }
            const mode = route.endsWith("describe") ? "describe" : "predict";
            const result = await runPredictRunner(mode, name, input);
            if (result.payload?.ok) return json(res, 200, { ...result.payload, logs: result.logs });
            return json(res, 500, {
                error: result.payload?.error || `The model process exited with code ${result.code}.`,
                logs: result.logs,
            });
        }

        return json(res, 404, { error: "Not found" });
    } catch (err) {
        if (!res.headersSent) json(res, 400, { error: err.message || "Bad request" });
        else res.end();
    }
});

ensureWorkspace();
writeShims();
server.listen(PORT, HOST, () => {
    console.log(`[bridge] MLNPM bridge listening on http://${HOST}:${PORT}`);
    console.log(`[bridge] CLI:       ${CLI_ENTRY || "NOT FOUND"}`);
    console.log(`[bridge] Registry:  ${REGISTRY_URL}`);
    console.log(`[bridge] Workspace: ${WORKSPACE}`);
});
