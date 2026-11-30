import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { RefreshCw, AlertTriangle, Loader2, PackageOpen } from "lucide-react";
import ModelCard from "./components/ModelCard.jsx";
import { stageFromLine, INSTALL_STAGES, UNINSTALL_STAGES } from "./stages.js";
import { getStatus, getPackages, getInstalled, runCliOperation } from "./services/localMlnpm.js";
import { modelInfo, FEATURED } from "./modelInfo.js";
import "./App.css";

function StatusPill({ ok, pending, label, title }) {
    const state = pending ? "pending" : ok ? "ok" : "bad";
    return (
        <span className={`pill pill-${state}`} title={title}>
            <span className="pill-dot" />
            {label}
        </span>
    );
}

export default function App() {
    const [status, setStatus] = useState(null); // null = checking
    const [bridgeOffline, setBridgeOffline] = useState(false);
    const [packages, setPackages] = useState(null);
    const [packagesError, setPackagesError] = useState(null);
    const [installed, setInstalled] = useState({});
    const [runtimeReady, setRuntimeReady] = useState(false);
    const [ops, setOps] = useState({}); // name -> operation state
    const [refreshing, setRefreshing] = useState(false);
    const activeRef = useRef(false);

    const load = useCallback(async (refresh = false) => {
        try {
            const [s, inst] = await Promise.all([getStatus(refresh), getInstalled()]);
            setStatus(s);
            setBridgeOffline(false);
            setInstalled(inst.installed);
            setRuntimeReady(inst.runtimeAvailable);
            try {
                const p = await getPackages(refresh);
                setPackages(p.packages);
                setPackagesError(null);
            } catch (e) {
                setPackagesError(e.message);
            }
        } catch (e) {
            if (e.message === "BRIDGE_OFFLINE") {
                setBridgeOffline(true);
                setStatus(null);
            }
        }
    }, []);

    useEffect(() => {
        load();
    }, [load]);

    // While the bridge is offline, keep checking so the page recovers on its own.
    useEffect(() => {
        if (!bridgeOffline) return;
        const t = setInterval(() => load(), 4000);
        return () => clearInterval(t);
    }, [bridgeOffline, load]);

    const models = useMemo(() => {
        if (!packages) return [];
        const list = packages.map(modelInfo);
        // Show installed packages that are no longer in the registry list too.
        for (const name of Object.keys(installed)) {
            if (!list.some((m) => m.name === name)) list.push(modelInfo({ name }));
        }
        const rank = (m) => {
            const i = FEATURED.indexOf(m.name);
            return i === -1 ? FEATURED.length : i;
        };
        return list.sort((a, b) => rank(a) - rank(b));
    }, [packages, installed]);

    const anyRunning = Object.values(ops).some((o) => o.status === "running");

    async function runOp(command, name) {
        if (activeRef.current) return;
        activeRef.current = true;
        const update = (patch) => setOps((all) => ({ ...all, [name]: { ...all[name], ...patch } }));
        setOps((all) => ({
            ...all,
            [name]: {
                command,
                status: "running",
                stage: "preparing",
                logs: [],
                commandLine: `mlnpm ${command} ${name}`,
                error: null,
                warning: null,
            },
        }));
        const order = (command === "install" ? INSTALL_STAGES : UNINSTALL_STAGES).map((s) => s.id);
        let sawRuntimeWarning = false;
        let cliReason = null;

        try {
            const end = await runCliOperation(command, name, (evt) => {
                if (evt.type === "start") update({ commandLine: evt.command });
                if (evt.type === "log") {
                    if (/Could not auto-install/i.test(evt.line)) sawRuntimeWarning = true;
                    const m = evt.line.match(/^\s*[✗✖]\s*(.+)$/);
                    if (m) cliReason = m[1];
                    setOps((all) => {
                        const cur = all[name];
                        const next = stageFromLine(command, evt.line);
                        const stage = next && order.indexOf(next) > order.indexOf(cur.stage) ? next : cur.stage;
                        return { ...all, [name]: { ...cur, stage, logs: [...cur.logs, evt] } };
                    });
                }
            });

            setInstalled(end.installed);
            setRuntimeReady(end.runtimeAvailable);

            if (end.ok) {
                update({
                    status: "success",
                    stage: command === "install" ? "installed" : "removed",
                    warning:
                        command === "install" && (sawRuntimeWarning || !end.runtimeAvailable)
                            ? "The model was installed, but the MLNPM runtime needed to run it couldn’t be set up automatically. Check the installation details."
                            : null,
                });
            } else {
                update({
                    status: "error",
                    error:
                        end.exitCode === 0
                            ? "MLNPM finished, but the model files weren’t found afterwards."
                            : cliReason
                              ? `MLNPM said: ${cliReason}`
                              : "MLNPM reported a problem. Open the details below to see what happened.",
                });
            }
        } catch (err) {
            update({
                status: "error",
                error:
                    err.message === "BRIDGE_OFFLINE"
                        ? "The MLNPM bridge isn’t running, so nothing was changed."
                        : err.message,
            });
        } finally {
            activeRef.current = false;
            // Re-read the real state from disk.
            getInstalled()
                .then((inst) => {
                    setInstalled(inst.installed);
                    setRuntimeReady(inst.runtimeAvailable);
                })
                .catch(() => {});
        }
    }

    async function refresh() {
        setRefreshing(true);
        await load(true);
        setRefreshing(false);
    }

    const checking = status === null && !bridgeOffline;
    const registryOk = !!status?.registry?.reachable;
    const cliOk = !!status?.cli?.connected;
    const installedCount = Object.values(installed).filter((i) => i.scaffolded).length;

    return (
        <div className="app">
            <header className="topbar">
                <span className="brand-mark" aria-hidden="true">
                    <span />
                    <span />
                    <span />
                </span>
                <div className="pills" aria-label="Local status">
                    <StatusPill
                        pending={checking}
                        ok={!bridgeOffline && registryOk}
                        label={bridgeOffline ? "Bridge offline" : registryOk || checking ? "MLNPM Ready" : "Registry unreachable"}
                        title={status?.registry?.error || status?.registry?.url || ""}
                    />
                    <StatusPill
                        pending={checking}
                        ok={cliOk}
                        label={cliOk || checking ? "CLI Connected" : bridgeOffline ? "CLI not connected" : "CLI not found"}
                        title={cliOk ? `@mlnpm/cli ${status.cli.version}` : status?.cli?.entry || ""}
                    />
                    <button className="icon-btn" onClick={refresh} disabled={refreshing || anyRunning} aria-label="Refresh">
                        <RefreshCw size={15} className={refreshing ? "spin" : undefined} />
                    </button>
                </div>
            </header>

            <section className="hero">
                <h1 className="wordmark">MLNPM</h1>
                <p className="tagline">Machine Learning, Simplified.</p>
                <p className="subtitle">Discover and install machine learning models with a single click.</p>
            </section>

            {bridgeOffline && (
                <div className="notice notice-bad">
                    <AlertTriangle size={18} />
                    <div>
                        <p className="notice-title">The local MLNPM bridge isn’t running.</p>
                        <p>
                            Start the app with <code>npm run dev</code> in the <code>mlnpm-playground</code> folder. This page will reconnect by itself.
                        </p>
                    </div>
                </div>
            )}

            {!bridgeOffline && status && !cliOk && (
                <div className="notice notice-bad">
                    <AlertTriangle size={18} />
                    <div>
                        <p className="notice-title">The MLNPM CLI couldn’t be found.</p>
                        <p>
                            Run <code>npm install</code> in the <code>mlnpm-playground</code> folder, then refresh.
                        </p>
                    </div>
                </div>
            )}

            {!bridgeOffline && status && packagesError && (
                <div className="notice notice-bad">
                    <AlertTriangle size={18} />
                    <div>
                        <p className="notice-title">Couldn’t load models from the MLNPM registry.</p>
                        <p>Check your internet connection and press refresh. The registry can take up to a minute to wake up.</p>
                        <p className="notice-detail">{packagesError}</p>
                    </div>
                </div>
            )}

            <main>
                {!bridgeOffline && !packages && !packagesError && (
                    <div className="loading">
                        <Loader2 size={18} className="spin" /> Loading models from the MLNPM registry…
                    </div>
                )}

                {packages && models.length === 0 && (
                    <div className="empty">
                        <PackageOpen size={22} />
                        <p>No models are published in the MLNPM registry yet.</p>
                    </div>
                )}

                {models.length > 0 && (
                    <>
                        <div className="list-head">
                            <h3>Available models</h3>
                            <span className="count">
                                {installedCount} of {models.length} installed
                            </span>
                        </div>
                        <div className="grid">
                            {models.map((m) => (
                                <ModelCard
                                    key={m.name}
                                    info={m}
                                    installed={installed[m.name]}
                                    op={ops[m.name]}
                                    disabled={anyRunning || !cliOk}
                                    runtimeReady={runtimeReady}
                                    onInstall={() => runOp("install", m.name)}
                                    onUninstall={() => runOp("uninstall", m.name)}
                                    onDismiss={() =>
                                        setOps((all) => {
                                            const next = { ...all };
                                            delete next[m.name];
                                            return next;
                                        })
                                    }
                                />
                            ))}
                        </div>
                    </>
                )}
            </main>

            {status?.workspace && (
                <footer className="foot">
                    Models are installed into <code>{status.workspace}</code>
                </footer>
            )}
        </div>
    );
}
