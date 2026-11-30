// Friendly labels for models we know about. Everything else on a card
// (which models exist, their descriptions, install state) comes from the
// real MLNPM registry and the local workspace.

const KNOWN = {
    "salary-prediction-model": {
        title: "Salary Prediction",
        category: "Regression",
        fallbackDescription: "Predict salary based on years of professional experience.",
    },
    "breast-cancer-prediction-model": {
        title: "Breast Cancer Classification",
        category: "Classification",
        fallbackDescription: "Classify input features into benign or malignant predictions.",
        disclaimer: "For educational demonstration only. Not a medical diagnosis.",
    },
};

export const FEATURED = Object.keys(KNOWN);

function titleFromName(name) {
    return name
        .replace(/[-_.]+/g, " ")
        .replace(/\bmodel\b/i, "")
        .trim()
        .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function modelInfo(pkg) {
    const known = KNOWN[pkg.name] || {};
    return {
        name: pkg.name,
        title: known.title || titleFromName(pkg.name),
        category: known.category || null,
        description: pkg.description?.trim() || known.fallbackDescription || "",
        disclaimer: known.disclaimer || null,
        owner: pkg.owner,
    };
}

export function humanize(key) {
    const s = String(key).replace(/[_-]+/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").trim();
    return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
}
