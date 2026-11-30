// Runs inside the MLNPM workspace as a short-lived child process.
// Uses the installed package exactly like a developer would:
//
//   import model from "<package>";
//   await model.init();
//   await model.predict(input);
//
// Usage: node predict-runner.mjs <describe|predict> <package>   (input JSON on stdin)

import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { readFileSync } from "node:fs";

const MARKER = "__MLNPM_RESULT__";
const [, , mode, name] = process.argv;
const workspace = process.env.MLNPM_WORKSPACE || process.cwd();
const pkgDir = join(workspace, "node_modules", name);

function toPlain(value) {
    if (typeof value === "bigint") return Number(value);
    if (ArrayBuffer.isView(value)) return Array.from(value, toPlain);
    if (Array.isArray(value)) return value.map(toPlain);
    if (value && typeof value === "object") {
        // onnxruntime Tensor: expose its data and shape
        if ("cpuData" in value || ("data" in value && "dims" in value)) {
            return { data: toPlain(value.data), dims: toPlain(value.dims), type: value.type };
        }
        const out = {};
        for (const [k, v] of Object.entries(value)) out[k] = toPlain(v);
        return out;
    }
    return value;
}

function finish(payload) {
    process.stdout.write("\n" + MARKER + JSON.stringify(payload) + "\n");
}

async function readStdin() {
    let data = "";
    for await (const chunk of process.stdin) data += chunk;
    return data ? JSON.parse(data) : {};
}

try {
    if (mode === "describe") {
        const wrapper = (await import(pathToFileURL(join(pkgDir, "wrapper.config.js")).href)).default || {};
        const source = readFileSync(join(pkgDir, "wrapper.config.js"), "utf-8");
        finish({
            ok: true,
            inputs: Array.isArray(wrapper.inputs) ? wrapper.inputs : [],
            outputs: Array.isArray(wrapper.outputs) ? wrapper.outputs : [],
            hasPredict: typeof wrapper.predict === "function",
            hasStream: typeof wrapper.stream === "function",
            wrapperSource: source,
        });
    } else if (mode === "predict") {
        const input = await readStdin();
        const model = (await import(pathToFileURL(join(pkgDir, "index.js")).href)).default;
        if (typeof model?.predict !== "function") {
            throw new Error("This model does not provide a predict() function.");
        }
        await model.init();
        const result = await model.predict(input);
        model.dispose?.();
        finish({ ok: true, result: toPlain(result) });
    } else {
        throw new Error("Unknown mode");
    }
} catch (err) {
    finish({ ok: false, error: err?.message || String(err) });
    process.exitCode = 1;
}
