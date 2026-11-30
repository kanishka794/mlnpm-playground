import { useEffect, useRef } from "react";

// The CLI's spinner library writes everything to stderr, so colour by the
// symbol the CLI prints rather than by stream.
function lineClass(line) {
    const t = line.trimStart();
    if (/^[✗×✖]|error/i.test(t)) return "t-err";
    if (/^[✓√✔]/.test(t)) return "t-ok";
    if (/^[‼⚠]/.test(t)) return "t-warn";
    return undefined;
}

export default function TerminalOutput({ command, lines }) {
    const ref = useRef(null);

    useEffect(() => {
        if (ref.current) ref.current.scrollTop = ref.current.scrollHeight;
    }, [lines.length]);

    return (
        <div className="terminal" role="log" aria-live="polite">
            <div className="terminal-bar">
                <span className="dot" />
                <span className="dot" />
                <span className="dot" />
                {command && <code className="terminal-cmd">$ {command}</code>}
            </div>
            <pre ref={ref} className="terminal-body">
                {lines.length === 0 ? (
                    <span className="t-dim">Waiting for output…</span>
                ) : (
                    lines.map((l, i) => (
                        <div key={i} className={lineClass(l.line)}>
                            {l.line}
                        </div>
                    ))
                )}
            </pre>
        </div>
    );
}
