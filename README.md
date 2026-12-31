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

The project runs as a single Express + Socket.IO server (`server.js`) on Vercel Fluid Compute, with static files served from `public/`. Vercel WebSockets use the WebSocket-only Socket.IO transport on `/socket.io`; the connection may close at the function duration limit and reconnect automatically.

Before deploying:

1. Provision a hosted MySQL-compatible database reachable from Vercel. Do not use the local Laragon URL. Set `DATABASE_URL` (or `MYSQL_URL`) as a Secret in the Vercel project environment.
2. Provision hosted Redis and set `REDIS_URL`. It is required because the API and Socket.IO run as separate functions and use Redis to share realtime state updates.
3. Set `BETTER_AUTH_SECRET` to a new random value of at least 32 characters and `BETTER_AUTH_URL` to the public site URL. Vercel deployment URLs are also trusted for preview deployments.
4. Before the first deployment, run the Better Auth migration against the hosted MySQL database. If `.env` points to local Laragon, create the ignored `.env.migrate` file with the hosted `MYSQL_URL` and `MYSQL_SSL=true`, then run `node --env-file=.env --env-file=.env.migrate ./node_modules/auth/dist/index.mjs migrate --config ./auth.mjs --yes`. Vercel always requires verified MySQL TLS. The `streamer_state` table is initialized by the application.
5. Add those variables to Vercel's project settings, then deploy. Keep database and Redis credentials out of Git.

`vercel.json` enables Fluid Compute, deploys functions to Singapore (`sin1`), and sets a 300-second function duration. Static assets remain in `public/`; leave `outputDirectory` unset for this Express app. A hosted MySQL-compatible database and Redis must be configured before the Vercel app can run.
