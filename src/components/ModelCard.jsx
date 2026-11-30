import { useState } from "react";
import { Download, Check, Loader2, Trash2, FlaskConical, ChevronUp } from "lucide-react";
import InstallationPanel from "./InstallationPanel.jsx";
import TryModel from "./TryModel.jsx";

export default function ModelCard({ info, installed, op, disabled, runtimeReady, onInstall, onUninstall, onDismiss }) {
    const [trying, setTrying] = useState(false);
    const busy = op?.status === "running";
    const isInstalled = !!installed?.scaffolded;

    return (
        <article className={`card${isInstalled ? " is-installed" : ""}`}>
            <header className="card-head">
                <div className="card-meta">
                    {info.category && <span className="tag">{info.category}</span>}
                    {isInstalled && (
                        <span className="badge-installed">
                            <Check size={12} strokeWidth={3} /> Installed
                            {installed.version && <span className="ver">v{installed.version}</span>}
                        </span>
                    )}
                    {installed && !installed.scaffolded && <span className="badge-missing">Files missing</span>}
                </div>
                <h2 className="card-title">{info.title}</h2>
                {info.description && <p className="card-desc">{info.description}</p>}
                <p className="card-pkg">
                    <code>{info.name}</code>
                </p>
            </header>

            <div className="card-actions">
                {isInstalled ? (
                    <>
                        <button className="btn btn-installed" disabled>
                            <Check size={16} /> Installed
                        </button>
                        {runtimeReady && (
                            <button className="btn btn-ghost" onClick={() => setTrying((t) => !t)} aria-expanded={trying}>
                                {trying ? <ChevronUp size={16} /> : <FlaskConical size={16} />}
                                {trying ? "Close" : "Try Model"}
                            </button>
                        )}
                        <button
                            className="btn btn-quiet"
                            onClick={() => {
                                setTrying(false);
                                onUninstall();
                            }}
                            disabled={disabled || busy}
                            title="Uninstall"
                        >
                            <Trash2 size={15} /> Uninstall
                        </button>
                    </>
                ) : (
                    <button className="btn btn-primary btn-lg" onClick={onInstall} disabled={disabled || busy}>
                        {busy ? <Loader2 size={17} className="spin" /> : <Download size={17} />}
                        {busy ? "Installing…" : installed ? "Repair install" : "Install Model"}
                    </button>
                )}
            </div>

            {op && <InstallationPanel op={op} title={info.title} onRetry={op.command === "install" ? onInstall : onUninstall} onDismiss={onDismiss} />}

            {isInstalled && !runtimeReady && (
                <p className="install-warning">
                    The model is installed, but the MLNPM runtime that runs it isn’t. Reinstall the model to try again.
                </p>
            )}

            {trying && isInstalled && runtimeReady && <TryModel info={info} />}
        </article>
    );
}
