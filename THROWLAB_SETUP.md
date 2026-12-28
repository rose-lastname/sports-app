# ThrowLab setup

Run `node server.js` from this folder and open <http://127.0.0.1:8787/>. Node 20 or newer is required; there are no package installs or build commands. On Windows, open the folder in VS Code, choose **Terminal → New Terminal**, and run `node server.js` in PowerShell.

Use **Examples → Load & analyze** to test the app immediately. The 2D pose runtime and model are bundled locally. If you open `index.html` directly as a file, the browser may block the model or camera; use the local server or the HTTPS GitHub Pages site.

For optional FencingAI 3D analysis, set `POSE_API_KEY` in a local `.env` next to `server.js`, or set `POSE_API_ENV_FILE` to the path of an existing `.env`. The key remains on your local backend. The GitHub Pages site does not run this backend.

See [README.md](README.md) for the full workflow and [HOW_IT_WORKS.md](HOW_IT_WORKS.md) for analysis details.
