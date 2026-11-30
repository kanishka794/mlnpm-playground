// Installation stages shown in the GUI, driven by real MLNPM CLI output.

export const INSTALL_STAGES = [
    { id: "preparing", label: "Preparing" },
    { id: "resolving", label: "Finding the model" },
    { id: "downloading", label: "Downloading" },
    { id: "installing", label: "Installing" },
    { id: "completing", label: "Finishing up" },
    { id: "installed", label: "Installed" },
];

export const UNINSTALL_STAGES = [
    { id: "preparing", label: "Preparing" },
    { id: "removing", label: "Removing files" },
    { id: "updating", label: "Updating project" },
    { id: "removed", label: "Removed" },
];

// Map real CLI output lines to a stage. Returns null if the line doesn't move us forward.
export function stageFromLine(command, line) {
    if (command === "install") {
        if (/installed successfully/i.test(line)) return "completing";
        if (/Scaffold/i.test(line)) return "completing";
        if (/Updating package\.json|Updated package\.json|Installing @mlnpm|Installed @mlnpm|onnxruntime|auto-install/i.test(line))
            return "installing";
        if (/^.{0,4}Found |Downloading wrapper|Downloaded wrapper/i.test(line)) return "downloading";
        if (/Resolving/i.test(line)) return "resolving";
    } else {
        if (/Updating package\.json|Updated package\.json|uninstalled/i.test(line)) return "updating";
        if (/Removing|Removed node_modules/i.test(line)) return "removing";
    }
    return null;
}
