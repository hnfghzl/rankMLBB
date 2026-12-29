# Rank MLBB Overlay

Local control page and livestream overlay for Mobile Legends rank and match counters.

## Run locally

1. Install Node.js 22 or newer.
2. Copy `.env.example` to `.env` and set `RANTEY_API_KEY`.
3. Run `npm install`, then `npm start`.
4. Open <http://localhost:3000> for controls and <http://localhost:3000/overlay.html> as an OBS Browser Source.

The `.env` file contains a private API key and must not be committed. Overlay counters are stored in the local `data.json` file, which is also excluded from Git.

## Vercel environment variables

Set `RANTEY_API_KEY` and a private `CONTROL_TOKEN` (at least 32 characters) in the Vercel project settings. The control page requires this token to update the overlay; the token is kept in the current browser session only. Upstash Redis is used for shared, persistent overlay state.
