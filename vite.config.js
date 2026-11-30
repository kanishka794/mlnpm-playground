import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const BRIDGE_PORT = Number(process.env.MLNPM_BRIDGE_PORT || 4519);
const GUI_PORT = Number(process.env.MLNPM_GUI_PORT || 5173);

export default defineConfig({
    plugins: [react()],
    server: {
        host: "localhost", // local only — not exposed to the network
        port: GUI_PORT,
        strictPort: true, // the bridge only accepts requests from this exact origin
        proxy: {
            "/api": {
                target: `http://127.0.0.1:${BRIDGE_PORT}`,
                changeOrigin: true,
            },
        },
    },
});
