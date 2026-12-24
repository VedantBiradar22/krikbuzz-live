# Krikbuzz Live: 18-minute contest walkthrough

Use this as a rehearsal script, not a speech to recite without understanding. Open the files and run the flows yourself first. Speak in your own words and describe only checks you personally understand. Keep private passwords, OTPs and API keys off screen.

## Before the call

1. Open the public fan link: https://krikbuzz-live.veduuuuuuuuuu18.workers.dev/#live
2. Keep the public GitHub repo, README.md, ARCHITECTURE.md, AI_USAGE.md and this script ready in separate tabs.
3. Sign in to a fan account before the call if you want to demonstrate predictions and chat. Keep the admin link in another tab, but do not display its credentials.
4. Check that the browser has internet access and the score is advancing. If a feature is temporarily unavailable, explain its normal path and show the matching code and test rather than pretending it worked.

## 0:00–1:30 — Problem and product

> Krikbuzz Live is a mobile-first live cricket match centre. The challenge is to deliver each ball quickly to many fans, let a fan reconnect without missing a ball, and make the experience useful through commentary, predictions, chat and match questions. The contest asks us to build a simulator, so this is a clearly labelled simulated five-over India–Australia match. I do not present it as a real sports feed or claim that the demo fans are real visitors.

Show the live score changing. Point to the live connection label, current over, and ball-by-ball feed.

> The scoreboard is public, so a visitor can see the match immediately. Signing in is needed for predictions, chat and wicket alerts.

## 1:30–4:00 — Fan journey and interface

Open Matches, then Live, Recent and Upcoming. Open the match centre, Scorecard, Overs and Commentary. Show a boundary or wicket in the feed if one appears.

> Matches has the currently simulated fixture and stored recent final scores. Upcoming has an honest empty state because this demo has no future fixture schedule. The match centre keeps the score visually prominent, with country flags, batter and bowler details, run rate and delivery history. A wide or no-ball adds an extra but does not use one of the six legal balls in an over.

> I chose plain HTML, CSS and browser JavaScript for this one-page interface. That keeps the core download small, avoids a large framework bundle, and makes the app easier to use on a slow connection. The score movement is brief, and the interface respects reduced-motion settings. I have not measured a head-to-head speed win over Cricbuzz or Cricket Guru.

If on a phone, show bottom navigation. On desktop, show the sections in the dashboard. Mention loading, empty and error states and keyboard/label basics without claiming a formal accessibility certification.

## 4:00–6:00 — Predictions, chat and Ask

Show the next-over prediction choices, leaderboard, fan chat and Ask the Match. Use the fan account if available. Avoid waiting through a whole over during the interview; show a settled prediction from history or the test instead.

> Fans predict one of three run ranges for the next over: 0–5, 6–10 or 11+. The server accepts one pick per fan for that over, locks it when the first delivery starts, and awards 10 points for the exact range or 3 for an adjacent one. The leaderboard comes from stored points, not a browser calculation.

> Chat is saved and pushed to connected fans. It allows emoji. Messages are limited to five per ten seconds, and abuse is blocked with HTTP 422. The names tagged “Demo fan” are fictional reactions generated from actual simulated ball outcomes. Real user messages have no demo label. That distinction matters in the walkthrough.

> Ask the Match can answer questions such as the top scorer or current run rate. The names and numbers are taken from stored match facts. An unrelated or unanswerable question is refused.

## 6:00–8:30 — Architecture and technology choices

Open ARCHITECTURE.md and explain the diagram.

> The frontend is in frontend/. The backend is in backend/. Cloudflare serves the static interface and runs the JavaScript Worker. One Durable Object owns the “demo” match, its WebSocket connections and its SQLite database. Its alarm produces a ball about every 2.5 seconds, and a scheduled Worker helps keep the demo active. SQLite persists users, sessions, balls, predictions, rankings and chat.

> I chose this setup for the free-tier contest: the Durable Object gives one authoritative ordering point, persistent SQLite and native WebSockets without maintaining a separate always-on server. FastAPI and Neon were possible, but a separate free server and database add operational and sleep/connection risks. I am not claiming JavaScript is universally faster than Python; the important design choice is keeping the live delivery path short and close to connected fans.

> Brevo sends signup and password-reset codes. Gemini helps with commentary language, question classification, moderation and innings highlights. The app keeps scoring and permissions deterministic.

## 8:30–11:00 — One ball from generation to the fan

Open backend/engine.js, backend/worker.js and frontend/app.js as you speak.

> The alarm fires in the match room. The pure cricket engine takes the previous state and a delivery outcome. It calculates runs, wickets, legal balls, the new scoreboard and the next integer sequence. The match room commits the ball and resulting state in SQLite. If that ball finishes an over, due prediction awards are committed with it. Only after the commit does it broadcast a JSON “ball” event to connected WebSockets. The browser applies the event and updates the score.

> The integer sequence is the order and replay cursor. Timestamps are useful for display, but they can repeat or differ across machines. Gemini is outside the critical score path: a validated commentary line is selected immediately from a small model-generated outcome bank, and a grounded fallback is available. The live feed never waits for a fresh model call.

Point to advance(), broadcast(), engine.deliver(), and the frontend WebSocket message handler. Explain that the browser batches drawing into an animation frame and keeps only recent visible feed items.

## 11:00–12:30 — Reconnect without gaps

> Suppose my browser last applied sequence 100. On reconnect it sends “since=100”. The room reads committed balls with sequence greater than 100 and sends 101, 102 and onward in order. While replaying, that socket is excluded from the live broadcast. The server checks a fresh high-water sequence until caught up, then switches it to live mode without an await gap. The browser ignores duplicates and reconnects if it sees a missing sequence. HTTP ball history uses the same exclusive cursor.

If asked to demonstrate, briefly disconnect and reconnect the browser, or show the public replay test. Do not deliberately disrupt the interview connection if it is unstable. The service worker and local cache can show the last scorecard while offline; that cached score is labelled as offline, not live.

## 12:30–14:30 — Authentication, roles and safety

> The web signup asks for a six-digit email code. Brevo sends it, and the server stores a keyed digest with a ten-minute expiry and an attempt limit. Passwords are salted PBKDF2-SHA256 digests. Login returns a random bearer token; the database stores only its SHA-256 digest and expiry. The server reads the role from its own user record. A fan cannot send “admin” in a request to gain access.

> The contest’s exact three-field signup API remains available and creates an explicitly unverified fan for automated contract tests. The browser signup uses OTP verification. Password reset consumes a fresh code and revokes existing fan sessions. Admin identity comes from private Cloudflare secrets, and both the manual simulate route and admin status require a server-checked admin role.

Show the admin console only if already signed in. Point to match health and the manual delivery control. Do not display secret values. Do not trigger a manual wicket unless a test is needed.

## 14:30–16:00 — AI judgment and honest limits

> Gemini never writes the score or chooses a player statistic. For Ask the Match, the model can classify a question into a supported intent, then deterministic code constructs the answer from the stored snapshot and sequence. Unknown questions are refused. Commentary candidates are checked against the actual delivery outcome before reuse. Innings highlights begin as three computed facts, with the model selecting their order when available.

> Moderation uses a local abuse filter and Gemini when available. If Gemini is unavailable, the local filter still runs, but I would not claim it catches every abusive phrase. The app limits model calls to protect the free tier and labels fallback responses.

> Codex helped with implementation, design and debugging, and specialist agents contributed frontend and independent QA work. I checked the results through unit, integration, browser and public live tests. One integration test exposed incorrect handling of an invalid prediction over; I fixed the server validation and reran the test. I also corrected a public timing test after identifying that the test computer and server clocks differed. The corrected test still enforces a one-second delivery bound.

## 16:00–18:30 — Evidence, scaling and close

> The current evidence is 20 passing unit/frontend tests, passing isolated OTP, push and emoji integrations, and 7 passing enabled local API/WebSocket checks. The optional local admin simulation check was skipped in that run, while the real public admin console was separately verified. A public test connected 50 listeners: they received the same ball with a 101 ms receipt spread; a conservative clock-adjusted upper bound from server ball timestamp to the last listener was 406 ms, and reconnect replay matched stored HTTP history. A real public signup email, password reset, wicket notification and offline scorecard reload were also checked. These measurements describe the tested conditions, not every network or 100,000 fans.

> At 100,000 fans, the single match room’s outgoing fan-out and slow-client buffers would be the first bottlenecks. I would keep one authoritative sequence producer, distribute events through regional fan-out relays, retain indexed history for replay, and separate chat and ranking workloads. I would measure queue depth, end-to-end latency, connection count and storage before claiming that scale. The current contest build does not implement two-instance Redis fan-out.

> My main trade-off is a narrow, reliable core on free hosting. The current app is a simulated product demonstration, not a real cricket data partnership. If I extended it, I would add a licensed real match feed, more robust moderation and regional fan-out, with load testing and production backup/restore procedures.

Stop here and invite questions. Keep the 20-minute limit in mind.

## Three-line project description for the submission form

Review this against the final deployed build before pasting it into the locked form:

1. Krikbuzz Live is a mobile-first simulated cricket match centre with live scores, predictions, chat and grounded match Q&A.
2. A Cloudflare Worker and SQLite Durable Object store ordered balls and fan actions; WebSockets deliver live updates and replay missed balls.
3. Gemini assists validated commentary and moderation; next I would add regional fan-out and a licensed real match feed.

## If a live demo step fails

- Score temporarily stops: show /api/health, the stored ball history and the connection status. Explain reconnect and do not claim a successful live update until it returns.
- Gemini is unavailable: show a source-labelled fallback and explain that numeric answers still come from stored facts.
- Email is delayed: show the OTP code flow and its tests; do not expose a real code.
- Prediction target changes during your explanation: refresh, choose the newly displayed next over, or show a settled item in prediction history.
- Admin session expires: explain the server-side gate and sign in privately if needed. Do not paste a password into screen share.
