# Krikbuzz Live: beginner-to-interview guide

Read this after trying the fan site yourself. The aim is to explain the system from first principles in your own words, including its limits. For the contest's timed presentation, use CONTEST_WALKTHROUGH_SCRIPT.md.

## 1. The 60-second explanation

> I built Krikbuzz Live, a mobile-first cricket match centre for a competition brief. A simulated five-over match generates a delivery about every 2.5 seconds. A Cloudflare Durable Object owns the match and stores each ball in SQLite before sending it to connected browsers through WebSockets. Every ball has a permanent sequence number, so a fan who reconnects can replay exactly what they missed. Fans can predict the next over, chat and ask questions about stored match facts. Gemini helps with language and classification, while deterministic code controls scores, permissions and statistics. The app runs on a free-tier Cloudflare Worker and has been tested locally and with 50 public WebSocket listeners.

Do not describe the simulated scores or labelled demo fans as real cricket data or real user traffic. Do not claim a faster result than another cricket site without a controlled comparison.

## 2. Start with the basic words

| Word | Plain meaning | Here |
| --- | --- | --- |
| Frontend or client | Code running in the visitor's browser | HTML page, CSS and app.js |
| Backend or server | Code that receives requests and makes trusted decisions | Cloudflare Worker and MatchRoom |
| API | Named request/response interface | /api/matches, /api/auth/login, /api/matches/demo/ask |
| HTTP | Short request followed by response | Fetch match list, submit prediction |
| JSON | Text format for structured data | A ball has type, seq, runs and scoreboard fields |
| WebSocket | Long-lived two-way connection | Server sends new balls and chat to fans |
| Database | Durable records that survive reloads and restarts | SQLite tables inside the Durable Object |
| Durable Object | A Cloudflare component with one authoritative instance for a named room | The named demo match owns sequence, state and sockets |
| Transaction | Group of database changes committed together | A final ball and its prediction awards |
| Sequence or cursor | Increasing number identifying event order | seq 101 follows seq 100; since=100 requests later balls |
| Authentication | Proving which account is making a request | Email/password yields a bearer token |
| Authorization | Deciding what that account may do | Fan cannot call admin simulation |
| OTP | One-time code sent to an email | Browser signup and password reset |
| LLM | Model that generates or classifies language | Gemini commentary, intent and moderation |
| Service worker | Browser background script for cache and push | Offline shell and wicket notification |
| PWA | Installable web application | Manifest plus service worker |
| Deployment | Published program running for visitors | Cloudflare workers.dev link |

The key difference: the browser shows data and sends requests; the server is responsible for trusted state, scoring, permissions and persistence. Never trust a score, role or awarded points supplied by the browser.

## 3. The project map

| File or folder | What to say in an interview |
| --- | --- |
| frontend/index.html | Semantic page structure: score, feed, prediction, leaderboard, chat, Ask, matches and dialogs |
| frontend/styles.css | Mobile and desktop layout, colors, responsive behavior and restrained animation |
| frontend/app.js | Fetches initial state, opens WebSocket, applies ordered events, handles forms and UI states |
| frontend/service-worker.js | Caches the shell, receives push and opens the match from a notification |
| backend/worker.js | Routes API requests, implements MatchRoom, SQLite, alarms, replay, chat, predictions and admin checks |
| backend/engine.js | Pure cricket rules for a delivery, snapshot, innings and prediction target |
| backend/storage.js | Compact versioned encoding of ball and state history, including old-row decoding |
| backend/ai.js | Gemini requests, validated commentary, fact-based answer construction, moderation and summaries |
| backend/auth.js | Password hashing, token digest and public user shape |
| backend/email.js | Email code generation, keyed digest and Brevo sending |
| wrangler.jsonc | Cloudflare entry point, static assets, Durable Object binding, migration, cron and variables |
| test/ and scripts/verify-public.mjs | Rules, APIs, offline behavior, isolated integrations and public 50-listener test |
| README.md and ARCHITECTURE.md | Setup, feature status, data model and trade-offs |
| AI_USAGE.md | Honest log of where AI tools helped and what was checked |

An easy reading order is README.md, frontend/index.html, backend/engine.js, backend/worker.js, frontend/app.js, backend/ai.js, then the corresponding tests. Trace one ball before trying to memorize every function.

## 4. What happens when a fan opens the app?

It is one responsive web application, not seven unrelated pages. The two primary views are Matches and Match centre. Matches has Live, Recent and Upcoming filters. Match centre contains the scoreboard, Commentary, Scorecard, Overs, Predictions, Leaderboard, Chat, Ask and wicket-alert settings. Sign-in, match result, innings summary and administrator controls open as dialogs. The direct fan and admin links select the appropriate starting experience.

1. Cloudflare serves the HTML, CSS, JavaScript, icons and flags.
2. app.js requests /api/matches to get the current demo scoreboard.
3. A first-time visitor loads recent stored balls. A returning browser has a cached score and last applied sequence.
4. app.js opens /ws?matchId=demo&since=LAST_SEQ.
5. The room replays missed committed events in sequence, sends ready, then sends live events.
6. app.js checks the next sequence, updates the score and feed, saves the latest score locally and shows the connection state.

The scoreboard remains public. A fan signs in before submitting predictions or chat. A failed connection shows an offline or retrying state; the cached score is clearly stale until fresh events arrive.

## 5. What happens on one delivery?

The match room's alarm schedules the next wake-up and asks the pure engine to deliver a ball. The engine returns a new state and event: batter, bowler, runs, wicket, legal/illegal status and seq. The room attaches a validated commentary line, commits the event and resulting state to SQLite, settles any completed-over predictions in the same transaction, then broadcasts the committed ball. The browser accepts it only if seq is the next number. This order prevents fans from receiving a ball that the database has not stored.

The simulator is continuous and loops through five-over matches. The integer seq keeps increasing across cycles. The match cycle and innings distinguish repeated “over 1” predictions.

## 6. Cricket scoring you must understand

- A legal dot ball scores zero and advances the ball count.
- A single, two, three, four or six scores runs and advances the legal ball count.
- A wide or no-ball scores an extra but does not use a legal ball. The bowler must deliver again. A no-ball also creates a free hit.
- Six legal balls complete one over. “1.3 overs” means one completed over and three legal balls, not 1.3 decimal overs.
- Wickets, the maximum overs, an all-out innings or a completed chase can end an innings. The simulator then moves to the next innings or match cycle.
- Run rate is based on runs and legal balls, so testing illegal deliveries is necessary.

The pure engine makes these rules testable without a server or AI provider.

## 7. Why the sequence number matters

Imagine the fan last saw seq 100 and lost internet. Balls 101–104 are saved while they are away. The reconnecting socket says since=100, so the server queries seq > 100 in ascending order. It marks that socket as replaying, preventing a live broadcast from overtaking the missed balls. After replay catches the current high-water seq, it switches to live mode without waiting between the final check and the switch. The browser ignores duplicates and closes/retries if it receives a gap. The HTTP balls endpoint uses the same exclusive “since” rule.

Why not use a timestamp? Two events can share a timestamp, and different clocks can disagree. One increasing integer is an exact cursor.

## 8. Predictions and database integrity

The interface asks for a bucket for the next unstarted over. The backend checks that the submitted cycle, innings and over are the current prediction target. The first delivery of an over, even a wide, locks that over. A unique key prevents two picks from the same user for the same cycle, innings and over. At the over's completion, actual runs determine the bucket: exact = 10, adjacent = 3, otherwise = 0. The ball, prediction status and ranking award are committed together, avoiding a score update without the corresponding points.

For another company, explain the general pattern: validate server-side, use a database uniqueness rule to enforce “one per user,” and use a transaction for changes that must agree.

## 9. Accounts, OTP and administrator access

The browser signup requests a six-digit Brevo email code. The server stores a keyed digest rather than the plaintext code, checks expiry and attempt count, consumes it once, and creates a verified fan. Passwords are salted PBKDF2-SHA256 digests. Login creates a random bearer token, stores only its digest, and returns the raw token to the client. The client sends it in the Authorization header for protected actions. Password reset requires a fresh code and revokes earlier fan sessions.

The competition's exact POST /api/auth/signup contract accepts email, password and name without a code. That route creates an explicitly unverified fan for the evaluator; the browser registration flow requires OTP. State this distinction if asked rather than implying every API-created account is email verified.

The administrator login identity is configured through private Cloudflare secrets. Signup never accepts a role choice. The server checks the stored role before /api/admin/status or /api/matches/demo/simulate. A request without a token gets 401; an authenticated fan gets 403. An old admin identity is rejected when the configured admin email changes. Rotating only the admin password does not immediately revoke already-issued admin tokens, so rotating identity as well was the safe choice here.

## 10. AI without invented statistics

The program controls cricket data. Gemini can help classify a supported question, but backend/ai.js uses the stored match snapshot, last ball and leaderboard to construct the answer. If the stored data cannot answer, it refuses. The answer includes a source/sequence so it can be checked.

Commentary does not make a fresh model request on every ball. Gemini generated a small bank of lines for the finite delivery outcomes; each candidate was validated against the outcome before reuse. A deterministic line is available if the model is slow or unavailable. That prevents a model call from delaying the live score and protects the free API quota.

Chat moderation runs a local abuse filter and asks Gemini when available. If Gemini fails, the local filter remains, but it is not a perfect abuse detector. A blocked message returns 422. A rolling limit allows five messages per ten seconds; extra attempts return 429. The app limits Gemini requests per minute and day.

Other interview lesson: AI is useful for language, but trusted numerical answers and permissions need deterministic checks and a reliable data source.

## 11. Offline, notifications, voice and accessibility

The service worker caches the page shell. app.js saves the latest score and recent balls in localStorage. If the network disappears, the cached scorecard can reopen and is labelled offline. Once the network returns, the WebSocket catches up from the stored seq. This is not a fresh score while disconnected.

For wicket alerts, a signed-in fan opts in to browser push. The backend keeps a subscription; a wicket triggers a Web Push attempt, and the service worker shows a notification and opens the match when clicked. Browser and operating-system permission are required. Voice Ask uses the browser's speech recognition API only where supported; the fan can review the transcription before sending.

The UI uses labels, buttons, keyboard-accessible controls, visible status messages and a polite score announcement. It has mobile layouts and respects reduced motion. Describe these concrete features rather than claiming a formal accessibility audit.

## 12. Performance, free tier and scale

The app uses compact static assets, a persistent WebSocket instead of repeatedly polling, a short deterministic delivery path, batched browser rendering, a bounded visible feed, and background AI work. This helps on weaker networks, but real 3G performance and competitor comparisons need controlled device measurements.

The current public evidence is 50 connected listeners and reconnect replay. In one recorded run all 50 received a ball within a 101 ms spread, with a conservative clock-adjusted server-to-last-listener upper bound of 406 ms. A test computer/server clock difference initially produced a misleading raw timestamp result; the public test now bounds that difference from HTTP Date response windows.

At 100,000 fans, the single room's outgoing WebSocket workload and slow clients are the first scaling risk. The contest version does not implement two-instance Redis fan-out. A next version would keep one source of truth for sequence, publish committed events to regional fan-out relays, preserve indexed history for replay, and scale chat/rankings separately. Measure before promising a capacity number. Cloudflare free-tier request, write, storage and AI-provider quotas also limit sustained traffic.

## 13. Testing and deployment story

- Unit/frontend suite: 20 passing tests for cricket rules, AI guardrails, storage, offline behavior, push and replay UI.
- Isolated integration tests: OTP, push and emoji paths passed using disposable local services.
- Full local suite: 7 enabled API/WebSocket tests passed; the optional local admin simulation case was skipped without local test credentials. A separate public admin sign-in and console check passed.
- Live test: health, 50 WebSocket listeners, replay and HTTP history passed on the public workers.dev link.
- Device checks: the founder confirmed live email signup, password reset and a wicket notification. An offline Chrome reload displayed the cached scorecard. These are bounded observations, not a formal production certification.
- GitHub keeps the source and multi-day commit history; Cloudflare runs the published Worker. Secrets are private settings, not committed files. The contest submission uses the fan URL, not the admin URL.

Know one bug story: a prediction input validation test found that an invalid over did not get the expected response. The server validation was corrected and the targeted test rerun. Know one measurement story: clock skew made the public timestamp comparison misleading; the test now calculates a conservative clock-offset bound rather than weakening the one-second target.

## 14. Common company interview questions and answer outlines

**Why did you use Cloudflare rather than FastAPI plus Neon?** The brief allowed any stack. Cloudflare combined an always-available Worker, a single ordered match coordinator, SQLite and native WebSockets on the free tier. This reduced services to configure for a short build. FastAPI and Postgres remain valid for other traffic or team needs.

**Why not React?** This is one match dashboard with limited page transitions. Plain browser JavaScript avoided extra dependencies and bundle weight. For a larger product with many contributors and reusable components, a framework could improve maintainability.

**Why WebSockets instead of polling?** A match produces events frequently. WebSockets keep one connection and let the server push new balls and chat immediately. HTTP still serves initial state and replay/history.

**How do you prevent missed or duplicated balls?** A committed monotonically increasing seq, an exclusive since cursor, replaying-socket state, server high-water checks, and client gap/duplicate handling.

**What if the database write fails?** The ball should not be broadcast as a committed event. The next alarm/retry needs to recover the room state; monitor failures rather than showing an unpersisted score.

**What if Gemini is unavailable?** The score continues. Commentary has validated cached or deterministic wording. Questions use stored facts when possible, and moderation falls back to the local filter with a stated quality limit.

**What if Brevo is unavailable?** New email verification/reset cannot complete until delivery recovers. Existing signed-in fans can still see the public match; explain the failure state and retry rather than bypassing verification in the UI.

**How do you secure chat and admin actions?** Server-side bearer token lookup, role checks, validation, rate limits and AI/local moderation. Client buttons are convenience only, not the security boundary.

**What would you improve next?** Regional fan-out for high connection counts, stronger moderation fallback, a licensed real cricket data feed if permitted, tested backup/restore and monitoring, and measured 3G/device performance. Pick improvements based on actual bottlenecks.

**What did AI do versus you?** Say clearly that Codex and specialist agents assisted implementation and testing; Gemini is part of runtime language features. Your ownership is in choosing constraints, reviewing behavior, running tests, understanding trade-offs and being able to explain the delivered code. Do not claim handwritten authorship of every line.

## 15. Tell the story in a company interview

Use a two-minute Situation–Task–Action–Result answer when asked about your best project:

> Situation: I had a five-day solo build brief for a mobile cricket match centre that had to stay live, deliver balls in under a second to 50 test clients, and recover after a lost connection. Task: I needed a working public app, exact API contract, persistent state, safe AI features and a codebase I could explain. Action: I chose a Cloudflare Worker with a SQLite Durable Object as the authoritative match owner, kept cricket rules in a pure engine, committed balls before WebSocket delivery, used sequence-based replay, and tested the API and user flows. I used AI tools for implementation and review, but checked the output with unit, integration, browser and public tests. Result: The recorded 50-listener public run passed replay with a 101 ms receipt spread and a conservative 406 ms delivery bound. I also learned that free-tier limits and a single room mean this is a bounded demonstration, not proven 100,000-fan infrastructure.

Then adapt the final 20 seconds to the company. For a frontend role, emphasize responsive layout, connection states and accessibility. For backend, emphasize transactions, ordered replay, authorization and failure handling. For full stack, trace one user action across browser, API, database and live event. For an AI role, emphasize grounded facts, validated commentary, quota controls and fallback behavior. Do not change the facts to fit the job.

If asked “What did you personally do?”, be precise: you selected the requirements and architecture constraints, directed AI-assisted development, inspected the running app, reviewed failures, chose fixes and verified outcomes. Point to commits and tests you actually understand. Never claim manual authorship of code you did not manually write.

## 16. A concrete study plan

1. Draw the six-box architecture from memory: browser, Worker, Durable Object, SQLite, Gemini, Brevo.
2. Trace one delivery in engine.deliver(), MatchRoom.advance(), broadcast(), and the frontend message handler.
3. Explain seq 100 to 104 reconnect aloud without looking at this guide.
4. Create a fan account yourself, place a prediction, send an emoji, ask a supported and unsupported question, and inspect the admin console privately.
5. Run the tests in README.md and explain one passing assertion in each area. Read AI_USAGE.md and the relevant commits.
6. Rehearse the 18-minute script twice. Ask someone to interrupt with “Why?”, “What failed?”, and “What would happen at 100,000 fans?”

You are ready for a company interview when you can explain these flows without memorizing exact wording, show the relevant file, and clearly separate measured behavior from future plans.
