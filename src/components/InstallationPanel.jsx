import { useState } from "react";
import { Check, ChevronDown, Loader2, X, RotateCcw } from "lucide-react";
import TerminalOutput from "./TerminalOutput.jsx";
import { INSTALL_STAGES, UNINSTALL_STAGES } from "../stages.js";

export default function InstallationPanel({ op, title, onRetry, onDismiss }) {
    const [open, setOpen] = useState(op.status === "error");
    const stages = op.command === "install" ? INSTALL_STAGES : UNINSTALL_STAGES;
    const currentIndex = stages.findIndex((s) => s.id === op.stage);
    const running = op.status === "running";
    const verb = op.command === "install" ? "Installing" : "Removing";

    let headline;
    if (running) headline = `${verb} ${title}…`;
    else if (op.status === "success")
        headline =
            op.command === "install"
                ? `${title} has been successfully installed!`
                : `${title} has been removed.`;
    else headline = op.command === "install" ? `${title} could not be installed.` : `${title} could not be removed.`;

    return (
        <div className={`install-panel is-${op.status}`}>
            <div className="install-head">
                <span className="install-icon">
                    {running && <Loader2 size={18} className="spin" />}
                    {op.status === "success" && <Check size={18} />}
                    {op.status === "error" && <X size={18} />}
                </span>
                <div className="install-text">
                    <p className="install-title">{headline}</p>
                    {running && <p className="install-sub">{stages[Math.max(currentIndex, 0)].label}</p>}
                    {op.status === "error" && <p className="install-sub">{op.error}</p>}
                </div>
                {!running && (
                    <button className="icon-btn" onClick={onDismiss} aria-label="Dismiss">
                        <X size={16} />
                    </button>
                )}
            </div>

            <ol className="stages" aria-label="Progress">
                {stages.map((s, i) => {
                    let state = "todo";
                    if (op.status === "success" || i < currentIndex) state = "done";
                    else if (i === currentIndex) state = op.status === "error" ? "failed" : "active";
                    return (
                        <li key={s.id} className={`stage stage-${state}`}>
                            <span className="stage-dot">
                                {state === "done" && <Check size={11} strokeWidth={3} />}
                                {state === "failed" && <X size={11} strokeWidth={3} />}
                            </span>
                            <span className="stage-label">{s.label}</span>
                        </li>
                    );
                })}
            </ol>

            {op.warning && <p className="install-warning">{op.warning}</p>}

            <div className="install-actions">
                {op.status === "error" && (
                    <button className="btn btn-primary btn-sm" onClick={onRetry}>
                        <RotateCcw size={14} /> Retry
                    </button>
                )}
                <button className="link-btn" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
                    <ChevronDown size={14} className={open ? "rot" : undefined} />
                    {op.status === "error" ? "View error details" : "View installation details"}
                </button>
            </div>

            {open && <TerminalOutput command={op.commandLine} lines={op.logs} />}
        </div>
    );
}
