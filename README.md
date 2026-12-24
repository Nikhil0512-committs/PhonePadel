# PhonePadel

Play pickleball on a big screen using your phone as a motion or touch controller. The public homepage at / introduces the game. Choose Play free to register or Log in to open /play. Scan the lobby QR code with a phone to pair it with that screen. Direct match invitations and /controller links bypass the homepage.

Movement defaults to Auto. Select Assisted in the lobby or pause menu to control court depth with the phone or W and S. The screen remembers the choice in local storage.

## Run locally

Use Node.js 24 and npm. Run these commands from the repository root.

```sh
npm ci
npm run dev
```

Use the Vite URL printed in the terminal. For motion controls on another device, serve the game over HTTPS. Touch controls are available without motion sensors.

## Verify and run the production build

```sh
npm test
npm run build
npm start
```

The Node server serves the TV and controller pages and handles WebSocket connections. It reads the port from PORT. Production health checks require a working Neon database.

## Deploy on Render

1. Connect this repository using **New → Blueprint** and select the main branch.
2. Review [render.yaml](render.yaml). It requests one free Node web service in Singapore.
3. Set PHONEPADEL_DATABASE_URL to a fresh pooled Neon PostgreSQL connection string in Render. Keep credentials out of Git. The server applies [the account schema](server/accounts.sql) at startup.
4. Deploy and check that /healthz returns HTTP 200 with ready set to true. Open the assigned HTTPS URL and test pairing, sign-in and a match.

The deployment uses the assigned onrender.com hostname for origin checks. Review those checks before adding a custom domain. Active rooms are held in memory and can be interrupted by a restart or redeploy. Account progress is stored in Neon.

## Optional Cloudflare Realtime TURN

The default configuration uses free STUN discovery, direct WebRTC and the existing WebSocket fallback. No TURN key is required. Keep PHONEPADEL_TURN_ENABLED unset or false for zero TURN usage. The [Cloudflare pricing page](https://developers.cloudflare.com/realtime/sfu/platform/pricing/) describes a shared TURN and SFU allowance and paid overages. Request limits cannot cap bandwidth.

If billing has been approved separately, create a [Cloudflare TURN key](https://developers.cloudflare.com/realtime/turn/generate-credentials/) and store TURN_KEY_ID and TURN_KEY_API_TOKEN as private Render service environment variables. The token is the TURN key secret. Never use VITE_ variables or commit secrets. Only setting PHONEPADEL_TURN_ENABLED to true with both secrets configured enables credential issuance. Restart the service after changing the settings.

When enabled, a failed direct connection retries with temporary credentials. The server requires a live signed-in screen and connected peer. A paired phone can request its own credentials only within 15 seconds of the screen's relay offer. Credentials last one hour and the client reuses them for up to 30 minutes in memory. Disabling issuance leaves existing credentials valid until expiry unless revoked at Cloudflare.

Press N during 1v1 to check the selected route and round-trip time. TURN indicates a relayed candidate at either end. WS indicates the existing WebSocket fallback. Doubles still uses its authoritative WebSocket match server. Its phone links can use TURN.

## Public game assets

Run `npm run build` and then `node scripts/check-media.mjs` to verify the production bundles, Meshopt models and local fallback files. Development uses the originals in `public`. The packer checks each decoded buffer against its source and expects single-buffer GLBs with one tightly packed accessor per view.

For new models or images, build first and copy only `static-site/media/` and `static-site/.nojekyll` into a separate checkout of the `gh-pages` branch. Keep previous filenames for players still running older versions. Push that branch, wait for Pages, then run `node scripts/check-media.mjs --published` before releasing main. No credentials, HTML or application scripts belong on this branch.

The service worker caches only requested fingerprinted files. HTML, account requests, match state and controller traffic stay outside this cache. Model downloads use GitHub Pages with SHA-256 verification, compressed same-origin fallback and the original GLB for clients without a working Meshopt decoder. If changing hosts, update src/media.ts, the server CSP, and both the client build and verification scripts together.
