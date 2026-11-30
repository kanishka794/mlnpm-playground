import { useEffect, useState } from "react";
import { ChevronDown, Loader2, Play, AlertTriangle, Info } from "lucide-react";
import { describeModel, runPrediction } from "../services/localMlnpm.js";
import { humanize } from "../modelInfo.js";
import TerminalOutput from "./TerminalOutput.jsx";

// Turn what the user typed into the value the model's predict() receives.
function parseValue(raw) {
    const s = raw.trim();
    if (s === "") return undefined;
    if (/^[[{"]/.test(s)) {
        try {
            return JSON.parse(s);
        } catch {
            /* fall through */
        }
    }
    if (s.includes(",")) {
        const parts = s.split(/[,\s]+/).filter(Boolean);
        if (parts.every((p) => p !== "" && !Number.isNaN(Number(p)))) return parts.map(Number);
        return s;
    }
    if (!Number.isNaN(Number(s))) return Number(s);
    return s;
}

function formatValue(v) {
    if (typeof v === "number") {
        if (v !== 0 && Math.abs(v) < 0.001) return v.toExponential(3);
        return v.toLocaleString(undefined, { maximumFractionDigits: 4 });
    }
    if (Array.isArray(v)) return v.length > 12 ? `[${v.slice(0, 12).map(formatValue).join(", ")}, …]` : v.map(formatValue).join(", ");
    if (v && typeof v === "object") {
        if ("data" in v && "dims" in v) return formatValue(v.data);
        return JSON.stringify(v);
    }
    return String(v);
}

export default function TryModel({ info }) {
    const [schema, setSchema] = useState(null);
    const [schemaError, setSchemaError] = useState(null);
    const [values, setValues] = useState({});
    const [running, setRunning] = useState(false);
    const [result, setResult] = useState(null);
    const [error, setError] = useState(null);
    const [logs, setLogs] = useState([]);
    const [showLogs, setShowLogs] = useState(false);
    const [showWrapper, setShowWrapper] = useState(false);

    useEffect(() => {
        let alive = true;
        describeModel(info.name)
            .then((d) => alive && setSchema(d))
            .catch((e) => alive && setSchemaError(e.message === "BRIDGE_OFFLINE" ? "The MLNPM bridge is not running." : e.message));
        return () => {
            alive = false;
        };
    }, [info.name]);

    async function run(e) {
        e.preventDefault();
        const input = {};
        for (const key of schema.inputs) {
            const v = parseValue(values[key] || "");
            if (v === undefined) {
                setError(`Please enter a value for “${humanize(key)}”.`);
                return;
            }
            input[key] = v;
        }
        setRunning(true);
        setError(null);
        setResult(null);
        try {
            const r = await runPrediction(info.name, input);
            setResult(r.result);
            setLogs(r.logs || []);
        } catch (err) {
            setError(err.message === "BRIDGE_OFFLINE" ? "The MLNPM bridge is not running." : err.message);
            setLogs(err.logs || []);
        } finally {
            setRunning(false);
        }
    }

    if (schemaError) {
        return (
            <div className="try">
                <p className="try-error">
                    <AlertTriangle size={15} /> {schemaError}
                </p>
            </div>
        );
    }

    if (!schema) {
        return (
            <div className="try try-loading">
                <Loader2 size={16} className="spin" /> Reading the model’s inputs…
            </div>
        );
    }

    if (!schema.hasPredict) {
        return (
            <div className="try">
                <p className="try-note">
                    <Info size={15} /> This model doesn’t include a prediction function, so it can’t be tried here.
                </p>
            </div>
        );
    }

    return (
        <div className="try">
            {info.disclaimer && (
                <p className="disclaimer">
                    <AlertTriangle size={15} /> {info.disclaimer}
                </p>
            )}

            <form onSubmit={run} className="try-form">
                {schema.inputs.length === 0 && (
                    <p className="try-note">This model doesn’t list any inputs.</p>
                )}
                {schema.inputs.map((key) => (
                    <label key={key} className="field">
                        <span className="field-label">{humanize(key)}</span>
                        <input
                            type="text"
                            inputMode="decimal"
                            value={values[key] || ""}
                            onChange={(e) => setValues((v) => ({ ...v, [key]: e.target.value }))}
                            placeholder="A number, or several numbers separated by commas"
                            autoComplete="off"
                            spellCheck="false"
                        />
                    </label>
                ))}
                <div className="try-row">
                    <button className="btn btn-primary" type="submit" disabled={running}>
                        {running ? <Loader2 size={16} className="spin" /> : <Play size={16} />}
                        {running ? "Running…" : "Run Prediction"}
                    </button>
                    {running && <span className="try-hint">The first run downloads the model file, so it can take a little longer.</span>}
                </div>
            </form>

            {error && (
                <p className="try-error">
                    <AlertTriangle size={15} /> {error}
                </p>
            )}

            {result && (
                <div className="result">
                    <p className="result-title">Model output</p>
                    <dl className="result-list">
                        {Object.entries(result).map(([k, v]) => (
                            <div key={k} className="result-item">
                                <dt>{humanize(k)}</dt>
                                <dd>{formatValue(v)}</dd>
                            </div>
                        ))}
                    </dl>
                </div>
            )}

            <div className="install-actions">
                {logs.length > 0 && (
                    <button className="link-btn" onClick={() => setShowLogs((o) => !o)} aria-expanded={showLogs}>
                        <ChevronDown size={14} className={showLogs ? "rot" : undefined} /> View run details
                    </button>
                )}
                <button className="link-btn" onClick={() => setShowWrapper((o) => !o)} aria-expanded={showWrapper}>
                    <ChevronDown size={14} className={showWrapper ? "rot" : undefined} /> What this model expects
                </button>
            </div>
            {showLogs && <TerminalOutput command={`model.predict() — ${info.name}`} lines={logs.map((line) => ({ line }))} />}
            {showWrapper && (
                <TerminalOutput
                    command={`node_modules/${info.name}/wrapper.config.js`}
                    lines={schema.wrapperSource.split("\n").map((line) => ({ line: line || " " }))}
                />
            )}
        </div>
    );
}
