# Krikbuzz Live

A mobile-first cricket match centre for India AI Open Round 2, Full Stack Developer (Build). India and Australia play a continuous simulated five-over exhibition, with ball-by-ball scoring, fan predictions, live chat and a grounded AI analyst.

Live preview: [krikbuzz-live.veduuuuuuuuuu18.workers.dev](https://krikbuzz-live.veduuuuuuuuuu18.workers.dev). The project has not been submitted to the competition.

Fan link: https://krikbuzz-live.veduuuuuuuuuu18.workers.dev/#live. Administrator link: https://krikbuzz-live.veduuuuuuuuuu18.workers.dev/#admin. The latter prompts for sign-in and opens the match controls only for the server-authorized administrator. Submit the fan link as the live solution URL and this public GitHub repository as the source URL; do not submit the admin link.

## Live evaluator access

Open the fan link in a private browser window. The live score, ball feed, scorecard and recent matches are available without signing in. To test predictions, chat and alerts in the browser, select **Log in → Sign up**, use an email address you control, and enter the emailed verification code. No shared password or test account is required. For automated checks, the required three-field `POST /api/auth/signup` contract returns a fan bearer token without the browser's email-code step. The owner-only admin console can be demonstrated during the walkthrough; administrator credentials are not published.

## Local setup

Requires Node.js 22 or newer and npm.

```bash
npm ci
npm run dev
```

Open http://127.0.0.1:8787. The first match request starts the autonomous simulator. Copy [.env.example](.env.example) to .dev.vars for local Cloudflare development. Git ignores it. Set a free-tier Gemini API key from Google AI Studio if available. The API key and admin credentials belong only in local or deployed secrets.

The `frontend/` folder contains the browser interface and offline assets. The `backend/` folder contains the Cloudflare Worker, match engine, auth, AI and email integration. `wrangler.jsonc` deploys both together and connects the persistent SQLite Durable Object database.

Test fan login: configure `BREVO_API_KEY` and `BREVO_SENDER_EMAIL` in `.dev.vars` to use email OTP registration and password recovery. The original signup API accepts the required three-field request and creates an unverified fan for competition contract tests; the web registration flow requires the email code. To test the admin role, configure ADMIN_EMAIL and ADMIN_PASSWORD in the private file with a password of at least 12 characters. Use the same login route, then select **Admin** or visit `/#admin` to open the role-gated match control console. Personal or production credentials must never be committed.

## Required contract

| Method and path | Request or result |
| --- | --- |
| GET /api/health | {"status":"ok"} |
| POST /api/auth/signup | {email,password,name} to {token,user} |
| POST /api/auth/login | {email,password} to {token,user} |
| POST /api/auth/otp/request | {email,purpose} with `signup` or `reset`; returns {status:"ok"} |
| POST /api/auth/reset | {email,code,password}; returns {status:"ok"} and revokes old sessions |
| GET /api/matches | {matches:[...]} with demo |
| GET /api/matches/demo/results | {matches:[...]} latest completed simulated fixtures (maximum 15) |
| GET /api/matches/demo/balls?since=SEQ | {balls:[...]} in sequence order, exclusive cursor |
| WS /ws?matchId=demo&since=SEQ | Individual JSON ball events with increasing seq; replay then live |
| POST /api/matches/demo/predictions | {innings,over,bucket,cycle?}; exact buckets 0-5, 6-10, 11+ |
| GET /api/matches/demo/leaderboard | {leaderboard:[...]} |
| POST /api/matches/demo/chat | {text}; 422 for abuse, 429 for rate limit |
| POST /api/matches/demo/ask | {question} to {answer,source,seq} |
| POST /api/matches/demo/simulate | Admin only; optional {outcome} for tests |
| GET /api/admin/status | Admin-only aggregate connection, fan, simulator and AI budget metrics |

Use Authorization: Bearer TOKEN for authenticated actions. Innings and prediction overs are one-based. Display overs count only legal balls. Sequence never resets across demo cycles. Additional endpoints expose match details, scorecard, chat history, fan predictions and logout.

## Feature status

| Requirement | Implementation |
| --- | --- |
| M1 Auth and roles | PBKDF2 password digests, hashed random session tokens, server-side fan/admin role checks, Brevo email OTP and password reset |
| M2 Feed | SQLite immutable ordered delivery history, legal-ball scoring, run rate and batting scorecard |
| M3 Realtime | Durable Object WebSockets, ordered exclusive replay and live fan-out; the browser retries a failed score refresh and refreshes the snapshot when the network returns |
| M4 Predictions | One per fan/cycle/innings/over; locked on first delivery, 10/3/0 points and rankings |
| M5 Chat | Persistent chat, realtime messages, rolling 5 messages/10 seconds, local and Gemini moderation |
| M6 AI | Cached outcome commentary, intent-grounded questions and source-labelled fallback |
| M7 UX | Responsive UI, semantic controls, state feedback and screen-reader basics |
| G2 Highlights | Three computed innings facts, Gemini-selected ordering |
| Bonus | Opt-in wicket Web Push, installable PWA with a cached scorecard, and voice input for Ask the Match on supported browsers |
| G1 | Planned regional fan-out. The contest build uses a single durable match owner |

Matches shows the live simulator fixture and its actual recent final scores. Upcoming has an empty state because the demo has no separate fixture schedule. Wicket alerts require notification permission, a signed-in account, a browser with Web Push, and the VAPID bindings in [.env.example](.env.example). The demo permits 24 active subscriptions and 1,500 push attempts per UTC day. Voice input lets fans edit the transcription before sending.

Verification evidence: 21 unit/frontend tests passed, including a transient network failure recovery test. Isolated OTP/push/emoji integrations passed, and 7 enabled local API/WebSocket integration checks passed (the optional local admin simulation case was skipped; the public admin console was verified separately). After the 25 December deployment, a public 50-listener WebSocket test recorded an 11 ms receipt spread, a conservative clock-adjusted 216 ms delivery upper bound, and correct reconnect replay. The public site served the updated browser script. Public email delivery, signup and sign-in, password reset, a real wicket notification and an offline Chrome scorecard reload were also verified earlier. A 390-pixel browser viewport showed the live score; this was not a physical phone or throttled 3G test. These are bounded checks, not proof of 100,000-fan capacity.

## Verification

```bash
npm test
npm run test:otp
npm run test:push
npm run test:emoji
npm run check
# Run in a second terminal while npm run dev is running:
npm run test:integration
# Against a deployed workers.dev URL; 50 read-only WebSocket listeners:
npm run test:public -- https://your-worker.your-account.workers.dev
# Optional higher local-only WebSocket load (PowerShell):
$env:TEST_WS_CLIENTS=200; node --test --test-force-exit --test-name-pattern='concurrent WebSockets' test/integration.test.mjs
```

Integration tests target localhost and create disposable accounts. For the optional admin case, set TEST_ADMIN_EMAIL and TEST_ADMIN_PASSWORD from local configuration. Do not use production administrator credentials.

The isolated OTP integration test starts its own SQLite-backed Worker and replaces Brevo with a simulated email endpoint. It verifies signup, wrong-code rejection, reset, code reuse, five-attempt locking and session revocation without sending email or altering the usual local database. Real provider delivery is verified separately.

Review [ARCHITECTURE.md](ARCHITECTURE.md) for the data model and trade-offs, and [AI_USAGE.md](AI_USAGE.md) for transparent AI assistance. Keep the live fan link available through 31 January.
