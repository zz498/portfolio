# Arcade Pong

A real-time, two-player Pong game with server-authoritative gameplay and timed, **60-second matches**. Tied matches go to sudden death: the next goal wins. The responsive web client can also be packaged as an Android app with Capacitor.

## Run locally

Requires Node.js 20 or newer.

```sh
npm install
npm run server
```

In another terminal, run the web client:

```sh
npm run dev
```

Open the Vite URL in a browser. Development and production builds connect to the hosted Render match server. To test against a local match server instead, run `VITE_SERVER_URL=http://localhost:3001 npm run dev`.

## Deploy online

The included [Render Blueprint](./render.yaml) deploys the Node.js match server as a free web service. Connect this repository in Render and create a Blueprint from `render.yaml`. The service listens on the host-provided `PORT` and exposes a `/health` endpoint. Optionally set `CORS_ORIGIN` to a comma-separated list of allowed website origins.

Render's free service supports WebSockets, but spins down after 15 minutes without inbound traffic and can take about a minute to wake. Free services can also be restarted and are subject to a 750-instance-hour monthly workspace limit, so this is suitable for a hobby game rather than an always-on production server.

The production client is configured in [.env.production](./.env.production) to use the live Render service at [arcade-pong-server.onrender.com](https://arcade-pong-server.onrender.com/health). `npm run build` embeds this URL. To use a different server, override it when building:

```sh
VITE_SERVER_URL=https://your-match-server.example.com npm run build
```

The URL is embedded in the built client. Use the same command before creating an Android package so the installed app can reach the deployed server.

## Build an Android APK

Install Android Studio and its Android SDK, then set up the Capacitor Android project:

```sh
npm run build
npx cap sync android
npx cap open android
```

In Android Studio, build a signed APK from **Build → Generate Signed Bundle / APK**. For a local debug APK, use **Build → Build APK(s)**. The generated APK can be installed on Android devices; the match server must be deployed and reachable over HTTPS/WSS.

## Controls

- **Android / touch:** drag vertically on the court to move your paddle.
- **Mobile fullscreen:** use the fullscreen button; the bottom slider moves your paddle up and down.
- **Desktop:** move the pointer over the court, or use the up/down arrow keys or W/S.
- **Training:** choose **Train Solo** to play a one-minute match against the CPU. Training works without a server connection and can be paused.
- Online and training matches last one minute; a tied match continues into a final round until someone scores.
- Players choose a nickname on entry; it is saved per browser and shown on the weekly online leaderboard. The board counts server-recorded goals from Monday through Sunday (UTC). Scores are in memory and may reset when the free server restarts.

Run the server and client checks with:

```sh
npm test
npm run build
```
