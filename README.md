# MLNPM Playground

A local, one-click GUI for the existing MLNPM package manager.

```
React GUI (localhost:5173) → local bridge (127.0.0.1:4519) → real `mlnpm` CLI / @mlnpm/runtime
```

## Run it

```bash
npm install
npm run dev
```

Then open **http://localhost:5173**.

`npm run dev` starts both the bridge and the GUI. Stop both with Ctrl+C.

## How it works

- **Models list**: read live from the MLNPM registry (`GET /packages`, the same registry the CLI uses).
- **Install / Uninstall**: the bridge runs the real CLI, `mlnpm install <name>` / `mlnpm uninstall <name>`. It uses `child_process.spawn` with `shell: false` and streams the CLI's actual output to the GUI. A model counts as installed only when the CLI exits with code 0 **and** `node_modules/<name>/package.json` exists afterwards.
- **Where models go**: the CLI installs into the folder it runs in. The GUI uses `mlnpm-workspace/` inside this project, and the bridge creates its `package.json` if it doesn't exist.
- **Installed status**: read from `mlnpm-workspace/package.json` (`"mlnpm"` section) plus the scaffolded folders. This is the same check `mlnpm list` performs.
- **Try Model**: runs `import model from "<name>"; await model.init(); await model.predict(input)` in a short-lived child process inside the workspace. The input fields come from the installed model's own `wrapper.config.js` (`inputs`).
- **`mlnpm` on PATH**: the CLI adds `"postinstall": "mlnpm restore"` and then runs `npm install`, so the bridge puts a tiny launcher for the same CLI on PATH for its child processes. This works with or without a global install.

## Security

- The bridge listens on 127.0.0.1 only and rejects other `Host` headers (DNS-rebinding guard).
- It only accepts requests from the GUI origin, and POST requests must be JSON.
- Package names must match the npm naming pattern **and** appear in the registry list before install.
- Uninstall, describe and predict only accept models that are already installed.
- There is no endpoint that takes a command, and the bridge never builds a shell string.
- It runs one CLI operation at a time.

## Options (environment variables)

| Variable | Default | Purpose |
| --- | --- | --- |
| `MLNPM_CLI` | `node_modules/@mlnpm/cli` | Path to a CLI entry, e.g. `..\mlnpm\app\cli\dist\index.js` |
| `MLNPM_WORKSPACE` | `./mlnpm-workspace` | Project folder models are installed into |
| `MLNPM_REGISTRY` | `https://mlnpm.onrender.com` | Same variable the CLI reads |
| `MLNPM_BRIDGE_PORT` / `MLNPM_GUI_PORT` | `4519` / `5173` | Ports |
