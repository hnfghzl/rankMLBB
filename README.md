# Rank MLBB Overlay

Local control dashboard and public livestream overlay, with separate streamer accounts and state.

## Run locally with Laragon

1. Install Node.js 22 or newer and start MySQL from Laragon.
2. In phpMyAdmin, create a database named `rank_mlbb`.
3. Copy `.env.example` to `.env`. Set `MYSQL_URL` to your local MySQL credentials and the port shown by phpMyAdmin (currently `3306`). Generate a private auth secret with `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"` and put the result in `BETTER_AUTH_SECRET`.
4. Run `npm install`, then `npm run db:migrate` to create the account tables.
5. Run `npm start` and open <http://localhost:3000>.

Streamers can register from the dashboard with an email and password; no email service or social-provider setup is required for this first version. Each account owns its rank data and gets a unique public overlay URL to add to OBS. The overlay URL is read-only; signing in is only needed to edit that account's controls. Keep `.env` private and never commit it.

Each WIN advances one star and automatically moves between divisions and tiers. A normal LOSE removes a star; the separate protected-LOSE action increments the loss count without reducing rank stars. Warrior through Legend uses 112 stars total, with the division sizes shown in the game. Resetting WIN/LOSE preserves the current rank and star progress.

This MySQL setup is for local Laragon development. The Vercel deployment does not connect to a MySQL server running on this computer.

## Prepare for Vercel

The project has Vercel Node.js function entrypoints for the HTTP API and Socket.IO, with static files served from `public/`. Vercel WebSockets use the WebSocket-only Socket.IO transport; the connection may close at the function duration limit and reconnect automatically.

Before deploying:

1. Provision a hosted MySQL-compatible database reachable from Vercel. Do not use the local Laragon URL. Set `MYSQL_URL` in the Vercel project environment, or use the provider's `DATABASE_URL` if it supplies one.
2. Provision hosted Redis and set `REDIS_URL`. It is required because the API and Socket.IO run as separate functions and use Redis to share realtime state updates.
3. Set `BETTER_AUTH_SECRET` to a new random value of at least 32 characters and `BETTER_AUTH_URL` to the public site URL. Vercel deployment URLs are also trusted for preview deployments.
4. Run `npm run db:migrate` against the hosted MySQL database before the first deployment to create the Better Auth tables. The migration command reads `.env`; use the hosted `MYSQL_URL` there temporarily and set `MYSQL_SSL=true` if the provider requires TLS. Vercel always requires verified MySQL TLS. The `streamer_state` table is initialized by the application.
5. Add those variables to Vercel's project settings, then deploy. Keep database and Redis credentials out of Git.

`vercel.json` enables Fluid Compute, serves the static site from `public/`, and sets a 300-second function duration. This repository is prepared for Vercel but has not been deployed; hosted database and Redis resources still need to be provisioned and configured.
