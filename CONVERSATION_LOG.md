# Conversation Log

## 2026-12-13 — Build the project

### Problem
Running `npm run build` (`vite build`) failed with:
- PowerShell execution policy blocked `npm.ps1` unless invoked via `npm.cmd`.
- Vite could not resolve the entry module `index.html` (`[UNRESOLVED_ENTRY] Cannot resolve entry module index.html.`), because the frontend HTML files (`index.html` and `app.html`) live in `public/` rather than the project root and there was no Vite configuration file.

### Solution
- Added `vite.config.mjs` configuring `root: 'public'`, `publicDir: false`, `build.outDir: '../dist'`, `build.emptyOutDir: true`, and `build.rollupOptions.input` for `public/index.html` and `public/app.html`.
- Verified the production build with `npm.cmd run build`, which completed with exit code `0` and generated `dist/index.html` and `dist/app.html`.

## 2026-12-13 — Fix `Failed to execute 'json' on 'Response': Unexpected end of JSON input`

### Problem
When submitting a report in the app (`POST /api/analyze`), the UI showed `Failed to execute 'json' on 'Response': Unexpected end of JSON input`:
1. Running the frontend through Vite (`npm run dev` or `npm run preview`) had no `/api` proxy configured to forward `/api/*` requests to the Express backend (`server.js` on port `3000`), resulting in an empty/404 response body.
2. `public/app.html` called `await r.json()` unconditionally, which threw `Unexpected end of JSON input` whenever the server or proxy returned an empty or non-JSON response.

### Solution
- Added `server.proxy` and `preview.proxy` for `'/api'` -> `'http://localhost:3000'` in `vite.config.mjs`.
- Updated `go()` in `public/app.html` to read `await r.text()`, safely parse JSON, and throw a descriptive error if the response is empty or non-OK.
- Re-ran `npm.cmd run build` (exit code `0`, `dist/index.html` and `dist/app.html` built).

## 2026-12-13 — How to host the backend

### Problem
The frontend was hosted on a static host where `POST /api/analyze` is not available, causing empty responses and JSON parse errors.

### Solution
Explained how to host the Express backend (`server.js` via `npm start`) on a Node.js host (such as Render or Railway) with the required environment variables (`GROQ_API_KEY` or `PROVIDER=gemini` + `GEMINI_API_KEY`), either serving both `public/` and `/api/*` from the same service or proxying `/api/*` from the static host.

## 2026-12-13 — Update README.md

### Problem
`README.md` needed a complete project explanation including a short explanation of the solution and its real-world impact.

### Solution
Updated `README.md` with sections covering the problem, the LIFEBridge AI solution, real-world impact, features and implementation, project structure, local setup/Vite usage, hosting instructions, and roadmap.

## 2026-12-13 — Prepare project for GitHub (< 10 MB)

### Problem
Ensure the project ready for GitHub deployment is under 10 MB.

### Solution
- Verified file sizes: `node_modules` is ~41.6 MB (already in `.gitignore`), `.env` is ~0.28 KB (already in `.gitignore`), and all source/config files combined are ~118 KB (~0.12 MB).
- Added `dist` to `.gitignore` so build artifacts are not committed.
- Provided exact Git commands to initialize and push the repository without `node_modules` or `.env`.

## 2026-12-13 — Push repository to GitHub

### Problem
Push the local `main` branch (< 10 MB, excluding `node_modules`, `.env`, and `dist`) to `https://github.com/teotiaaarav1101/lifebridge-ai.git`.

### Solution
Added the `origin` remote (`https://github.com/teotiaaarav1101/lifebridge-ai.git`) and pushed the `main` branch with `git push -u origin main`.

## 2026-12-13 — Deploy to VPS (`lifebridge.aptixity.com`)

### Problem
Deploy LIFEBridge AI on the Ubuntu 24.04 VPS (`94.136.187.181`) at `lifebridge.aptixity.com`.

### Solution
- Cloned `https://github.com/teotiaaarav1101/lifebridge-ai.git` to `/var/www/lifebridge-ai`, installed production dependencies (`npm install --omit=dev`), and configured `.env` with `PORT=3005` (since port `3000` was already in use on the server).
- Started the Express server with PM2 (`pm2 start server.js --name lifebridge-ai` + `pm2 save`).
- Issued a Let's Encrypt SSL certificate for `lifebridge.aptixity.com` via `certbot certonly --webroot -w /var/www/html`.
- Added `lifebridge.aptixity.com nginx_backend;` to the SNI map in `/etc/nginx/nginx.conf` and created `/etc/nginx/sites-available/lifebridge` (listening on `80` and `8444 ssl`, proxying to `127.0.0.1:3005` with `client_max_body_size 30m`), then reloaded Nginx.
- Verified `https://lifebridge.aptixity.com/`, `https://lifebridge.aptixity.com/app.html`, `https://lifebridge.aptixity.com/api/directory` (`200`), and `POST https://lifebridge.aptixity.com/api/analyze` (`400` JSON validation response).

## 2026-12-13 — Fix Cloudflare 502 stripping JSON error responses

### Problem
When the upstream AI provider (Groq) returned an error (such as a daily token rate limit), `server.js` responded with HTTP `502`. Cloudflare intercepted the `502` status from the origin and replaced the JSON error body with `error code: 502`, causing the frontend to display `Server returned 502 with an invalid/empty response. Make sure the backend server (npm start) is running.`

### Solution
- Updated `server.js` to return `429` for rate-limit errors and `500` for other upstream/parse errors instead of `502`, so Cloudflare passes the JSON `{ "error": "..." }` payload through to the client.
- Pushed the update to GitHub, pulled on the VPS, restarted `lifebridge-ai` in PM2, and verified the live endpoint.
