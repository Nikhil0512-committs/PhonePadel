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
