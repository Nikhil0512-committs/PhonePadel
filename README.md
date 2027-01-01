# PhonePadel

Play pickleball on a big screen using your phone as a motion or touch controller. The public homepage at / introduces the game. Choose Play free to register or Log in to open /play. Scan the lobby QR code with a phone to pair it with that screen. Direct match invitations and /controller links bypass the homepage.

Movement defaults to Auto. Select Assisted in the lobby or pause menu to control court depth with the phone or W and S. The screen remembers the choice in local storage.

## Motion response and performance

Open Settings on the paired phone and choose Motion response. Balanced learns from ordinary returns. Relaxed helps lighter swings and requires more recovery time. Competitive shortens confirmation for clear strikes and leaves power unassisted. This preference is saved on the phone independently of movement, grip and sensitivity. Calibration uses the default detector.

Press N on the game screen to see average and worst frame times, the share of frames over 22 ms, resolution scale, effects quality and connection information. After a motion shot the panel shows the phone's estimated sample frequency, peak-to-detection delay and aim confidence. Detection delay excludes transmission and display time. Confidence measures how consistent the sensor readings are, so a high reading does not guarantee the shot landed where intended.

When frame times climb, the game reduces particles and shadow updates first. Resolution changes wait until a break in play. The simulation continues to use 120 Hz physics.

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

The Node server serves the TV and controller pages and handles WebSocket connections. It reads the port from PORT. The Render health check at /healthz reports web process availability. The separate accountsReady flag reflects the last known Neon connection state. Health checks never query Neon.

## Automatic recovery

The server retries failed account startup with increasing delays capped at about one minute. After an interrupted query it checks the existing pool with SELECT 1. It never replays a write. A lost connection during a match can still affect XP or unsaved progress. Active rooms are in memory and cannot survive a full process restart.

Production pages include a warming screen. After a successful visit, the service worker can also supply it locally when a navigation takes longer than 4.5 seconds, returns a server error or loses connectivity. It keeps the original URL including the room code. A first visit can still receive the hosting provider's own error page before any game code has loaded. Automatic retries are bounded and only run during startup or while reconnecting. Retry now starts another attempt.

Run npm run build before checking recovery locally. Visit the homepage, wait for the service worker to activate, stop the local web process, and navigate to /controller/?room=ABCD in the same browser. Restart the process and verify the original URL resumes without a manual reload.

## Production health monitoring

[Cron-job.org](https://console.cron-job.org/jobs) schedules two daily GET jobs for [the public health endpoint](https://phonepadel.onrender.com/healthz). Both jobs use UTC. Together they cover 11:30 AM through 11:30 PM India time at ten-minute intervals, including both endpoints.

| Job | UTC expression | India time | Checks per day |
| --- | --- | --- | --- |
| PhonePadel · Peak hours | `*/10 6-17 * * *` | 11:30 AM through 11:20 PM | 72 |
| PhonePadel · 11:30 PM IST | `0 18 * * *` | 11:30 PM | 1 |

Failure alerts are enabled after one failed execution. Review execution history for actual times, status codes and gaps. A successful HTTP check can still have `accountsReady: false`. For reports of intermittent 502s, compare the request time and ID with Render logs and service events. These checks can miss errors between requests. The service may sleep overnight.

The previous [GitHub workflow](.github/workflows/health.yml) is disabled in Actions. Keep it disabled while Cron-job.org handles the schedule. The live jobs are managed externally and changing this file does not update them.

## Deploy on Render

1. Connect this repository using **New → Blueprint** and select the main branch.
2. Review [render.yaml](render.yaml). It requests one free Node web service in Singapore.
3. Set PHONEPADEL_DATABASE_URL to a fresh pooled Neon PostgreSQL connection string in Render. Keep credentials out of Git. The server applies [the account schema](server/accounts.sql) at startup.
4. Deploy and check that /healthz returns HTTP 200 with ready and accountsReady both true. Open the assigned HTTPS URL and test pairing, sign-in and a match.

The deployment uses the assigned onrender.com hostname for origin checks. Review those checks before adding a custom domain. Active rooms are held in memory and can be interrupted by a restart or redeploy. Account progress is stored in Neon.

## Optional TURN relay

Direct WebRTC runs first and the WebSocket fallback stays available. Leave `PHONEPADEL_TURN_ENABLED` unset or false to disable new relay credentials. Request limits do not cap bandwidth. Existing credentials can remain valid until expiry.

For [Turnix](https://turnix.io/docs/api-reference/credentials), set these server environment variables in Render and redeploy.

| Name | Value |
| --- | --- |
| PHONEPADEL_TURN_ENABLED | true |
| PHONEPADEL_TURN_PROVIDER | turnix |
| TURNIX_API_KEY | Private Turnix API key without the Bearer prefix |

Optionally set `TURNIX_GEO_ROUTING=true` to forward the requesting device's IP from Render to Turnix for [regional selection](https://turnix.io/docs/concepts/regions). Otherwise Turnix sees the server's address. Never use a VITE_ prefix or commit a key.

Cloudflare deployments can keep `PHONEPADEL_TURN_PROVIDER` unset or set it to `cloudflare` with `TURN_KEY_ID` and `TURN_KEY_API_TOKEN`. The server never switches providers on failure.

Failed direct connections can retry with one-hour credentials. The server requires a live signed-in screen and connected peer. A paired phone can request credentials only within 15 seconds of the screen's relay offer. The client reuses credentials for up to 30 minutes in memory.

Press N during 1v1 to check the selected route and round-trip time. TURN indicates a relayed candidate at either end. WS indicates the existing WebSocket fallback. Doubles still uses its authoritative WebSocket match server. Its phone links can use TURN.

## Public game assets

Run `npm run build` and then `node scripts/check-media.mjs` to verify the production bundles, Meshopt models and local fallback files. Development uses the originals in `public`. The packer checks each decoded buffer against its source and expects single-buffer GLBs with one tightly packed accessor per view.

For new models or images, build first and copy only `static-site/media/` and `static-site/.nojekyll` into a separate checkout of the `gh-pages` branch. Keep previous filenames for players still running older versions. Push that branch, wait for Pages, then run `node scripts/check-media.mjs --published` before releasing main. No credentials, HTML or application scripts belong on this branch.

The service worker caches only requested fingerprinted files. HTML, account requests, match state and controller traffic stay outside this cache. Model downloads use GitHub Pages with SHA-256 verification, compressed same-origin fallback and the original GLB for clients without a working Meshopt decoder. If changing hosts, update src/media.ts, the server CSP, and both the client build and verification scripts together.
