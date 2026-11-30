// Talks to the local MLNPM bridge (local-bridge/server.js).
// In development Vite proxies /api to http://127.0.0.1:4519.

async function request(path, options = {}) {
    let res;
    try {
        res = await fetch(`/api${path}`, options);
    } catch {
        throw new Error("BRIDGE_OFFLINE");
    }
    // The bridge always answers JSON. Anything else (e.g. Vite's 502 when the
    // bridge is down) means the bridge isn't reachable.
    if (!(res.headers.get("content-type") || "").includes("application/json")) {
        throw new Error("BRIDGE_OFFLINE");
    }
    const text = await res.text();
    let body;
    try {
        body = text ? JSON.parse(text) : {};
    } catch {
        throw new Error("BRIDGE_OFFLINE");
    }
    if (!res.ok) {
        const err = new Error(body.error || `Request failed (${res.status})`);
        err.logs = body.logs;
        throw err;
    }
    return body;
}

const postJson = (path, data) =>
    request(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
    });

export const getStatus = (refresh = false) => request(`/status${refresh ? "?refresh=1" : ""}`);
export const getPackages = (refresh = false) => request(`/packages${refresh ? "?refresh=1" : ""}`);
export const getInstalled = () => request("/installed");
export const describeModel = (name) => postJson("/describe", { name });
export const runPrediction = (name, input) => postJson("/predict", { name, input });

/**
 * Runs `mlnpm install|uninstall <name>` through the bridge and streams
 * events ({type:"start"|"log"|"end"}) to onEvent as they arrive.
 */
export async function runCliOperation(command, name, onEvent) {
    let res;
    try {
        res = await fetch(`/api/${command}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name }),
        });
    } catch {
        throw new Error("BRIDGE_OFFLINE");
    }

    const type = res.headers.get("content-type") || "";
    if (!res.ok || !type.includes("ndjson")) {
        const body = type.includes("application/json") ? await res.json().catch(() => null) : null;
        if (!body) throw new Error("BRIDGE_OFFLINE");
        throw new Error(body.error || `Request failed (${res.status})`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let end = null;

    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let nl;
        while ((nl = buffer.indexOf("\n")) !== -1) {
            const line = buffer.slice(0, nl).trim();
            buffer = buffer.slice(nl + 1);
            if (!line) continue;
            const evt = JSON.parse(line);
            if (evt.type === "end") end = evt;
            onEvent(evt);
        }
    }

    if (!end) throw new Error("The connection to the MLNPM bridge was lost before the operation finished.");
    return end;
}
