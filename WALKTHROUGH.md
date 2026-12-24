# Krikbuzz Live — walkthrough practice guide

You have about 15–20 minutes in a solo interview. Read the source and run each flow yourself before submission. Explain in your own words and disclose the exact AI assistance from [AI_USAGE.md](AI_USAGE.md).

For a complete spoken rehearsal, use [CONTEST_WALKTHROUGH_SCRIPT.md](CONTEST_WALKTHROUGH_SCRIPT.md). For fundamentals and other company interviews, use [INTERVIEW_FOUNDATIONS.md](INTERVIEW_FOUNDATIONS.md).

## 1. The app in plain English

Krikbuzz Live is a live cricket match centre that recreates the experience of following a match on a phone. A simulator sends a delivery approximately every 2.5 seconds in a repeating five-over India–Australia match. The app updates each connected fan, even if they temporarily lose the network. Fans can predict over scores, see their rankings, chat respectfully and ask AI about verified statistics.

No external cricket API is necessary because the brief explicitly requires a simulator. Every match event is labelled as simulated.

## 2. What you can show on screen

Open the [fan view](https://krikbuzz-live.veduuuuuuuuuu18.workers.dev/#live). The [administrator view](https://krikbuzz-live.veduuuuuuuuuu18.workers.dev/#admin) opens the same site with a sign-in gate and server-checked controls. The contest submission should use the fan link so evaluators can immediately see the live match. The app is one responsive dashboard and a sign-in/sign-up dialog. It has seven main feature areas.

| Area | What to demonstrate |
| --- | --- |
| 1. Live scoreboard | Both teams, batting innings, total runs, wickets, cricket overs, run rate, chase target and recent deliveries |
| 2. Scorecard | Individual batter runs, balls, fours, sixes, strike rate; first-innings score and completed innings highlights |
| 3. Live commentary | The newest ball appears first. Filter important moments such as fours, sixes and wickets. Commentary carries its source |
| 4. Predictions | Sign in, select 0–5, 6–10 or 11+ and lock in the next-over forecast. The server rejects late and duplicate attempts |
| 5. AI analyst | Ask who the top scorer is, the current run rate or the target. Try an unrelated question and observe refusal |
| 6. Leaderboard | Wait for the predicted over to finish; points update. Correct earns 10, adjacent earns 3, distant earns 0 |
| 7. Live fan chat | Fictional demo fans react to actual simulated balls with visible Demo fan labels. A signed-in participant can send text and emojis; a real message appears without the demo label. Abuse returns 422 and the sixth message within ten seconds is rate-limited |
| Sign-in dialog | Create a test account or log in. The fan role permits predictions and chat. Only configured admin credentials can use manual simulation |

The offline view is the same dashboard using its cached last score. Voice input is optional in browsers supporting the speech recognition API. Sign in using the configured administrator account to reveal the Admin button and match control console. The administrator can inspect the current score, cycle, innings and sequence, query aggregate connection and fan counts and AI quota usage, then manually generate a selected delivery while the automatic simulator continues.

### Walkthrough data

The names Aarav K., Meera S., Kabir P., Tara N., Ishaan R., Nisha V., Dev M. and Riya B. are fictional. Their chat reactions depend on the ball outcome, and each message is saved and delivered over the same WebSocket route as human chat. The interface and API mark them as demo fans. They do not represent real traffic. A small emoji picker adds cricket reactions without an external package; ordinary Unicode emoji typed by a fan also work.

To populate a **local** leaderboard before practice, start the local Worker on port 8787 and run `npm run demo:seed` once. It creates three clearly labelled fictional accounts, places real next-over predictions through the public API and lets the standard over settlement award points. It is hard-coded to localhost, never runs automatically, and has no access to a public deployment. Production rankings begin empty and reflect participant predictions.

## 3. Technologies and why they fit

| Part | Technology | Meaning |
| --- | --- | --- |
| Frontend | HTML5, CSS3, JavaScript | HTML organizes the content. CSS controls layout and colors. JavaScript handles interactions and updates the page |
| Realtime | Native WebSockets | A long-lived connection sends each event to the browser without repeatedly requesting the score |
| Backend | JavaScript, Cloudflare Workers | Receives API requests, validates input and checks sessions and roles |
| Match coordinator | Cloudflare Durable Object | One authoritative process for the demo match, ensuring a single ordered timeline and coordinating connections |
| Database | SQLite | Persistent storage for ball history, users, tokens, predictions, rankings and chat |
| AI | Gemini API | Commentary language, classifying questions, moderation and ordering innings highlights |
| Email verification | Brevo transactional email | One-time signup and password-reset codes, delivered from a verified sender |
| Security | Web Crypto | PBKDF2-SHA256 password digests, secure random opaque session tokens and SHA-256 token digests |
| Offline | Service worker and localStorage | Store the UI shell and most recent score locally |
| Test tools | Node.js built-in test runner | Unit and contract tests plus a 50-WebSocket fan-out check |
| Development and deployment | Wrangler CLI and Git/GitHub | Run a local Cloudflare environment, validate the bundle and track genuine changes. The public app runs on Workers Free |

No frontend framework is necessary for this single-page application. Fewer dependencies simplify the code, deployment, and walkthrough.

### Product design and competitive positioning

Public store reviews mention intrusive advertising, slow peak-match commentary, lag and uncomfortable bright themes. These are individual reports; comparative latency has not been measured. Krikbuzz prioritizes uncluttered match information and keeps score access public. The match layout uses country flags, readable scores, live connection feedback, ball-by-ball commentary, a next-over prediction game, a moderated fan chat and a grounded match analyst. Catch-up uses the exact persisted delivery sequence so a returning fan can resume without gaps. Lightweight static assets and native WebSockets reduce browser and network overhead, while async Gemini work stays out of the delivery path.

Sources: [Cricbuzz Google Play listing and reviews](https://play.google.com/store/apps/details?gl=IN&hl=en&id=com.cricbuzz.android), [Cricbuzz India App Store reviews](https://apps.apple.com/in/app/cricbuzz-live-cricket-scores/id360466413?platform=iphone&see-all=reviews), [Cricket Guru Google Play listing and reviews](https://play.google.com/store/apps/details?gl=in&id=com.app.cricketapp).

The contest version follows its simulated-match brief. A consumer release would need a reliable licensed real-match feed and public geographic load testing; the 50-client local benchmark is the measured contest evidence.

## 4. Find the important code

| File | Responsibility | Start here |
| --- | --- | --- |
| frontend/index.html | Interface structure | Sections and sign-in form |
| frontend/styles.css | Responsive visual design | Grid, scoreboard, cards and media queries |
| frontend/app.js | Frontend behavior | loadMatch, connect, rememberBall, renderMatch, form handlers |
| frontend/service-worker.js | Offline shell | Install, activate and cache/fetch handlers |
| backend/worker.js | Server routes, room and database | MatchRoom constructor, fetch, advance, alarm, replay, predict, postChat, ask |
| backend/engine.js | Cricket rules | deliver, snapshot, predictionTarget, bucketFor, pointsFor |
| backend/storage.js | Lossless compact history | encodeState, decodeState, encodeBall, decodeBall |
| backend/auth.js | Passwords and sessions | hashPassword, verifyPassword, digest |
| backend/email.js | OTP and transactional email | generateCode, codeDigest, sendCode |
| backend/ai.js | Gemini boundary and grounded rules | MatchAI, safeCommentary, localIntent, facts |
| wrangler.jsonc | Cloud configuration | Worker entry, static assets, Durable Object binding, SQLite migration and cron |
| test/engine.test.js | Cricket tests | Legal deliveries, innings, buckets and all-out |
| test/ai.test.js | AI guardrail tests | Reject invented or contradictory commentary and unsupported topics |
| test/integration.test.mjs | End-to-end API checks | Auth, 50 clients, replay, live score, predictions, chat and ask |

## 5. Explain a single ball end to end

```mermaid
sequenceDiagram
    participant S as Simulator alarm
    participant E as Cricket engine
    participant D as SQLite
    participant W as WebSocket hub
    participant F as Fan browser
    S->>E: Generate a delivery
    E-->>S: New score, ball, sequence
    S->>D: Commit ball and due prediction results
    S->>W: Broadcast committed event
    W-->>F: Ball JSON with new scoreboard
    F->>F: Update UI and save last sequence
```

The match room owns the clock. A random outcome goes through the pure cricket engine. The engine computes the result and the next sequence. The database commits it before it is broadcast. The browser receives the event and renders the scoreboard. Model calls happen independently and cannot delay the score.

## 6. Judging questions to practise

**How does a reconnecting fan get missed balls?**

The browser stores the last applied seq. If it last saw 100, it reconnects with since=100. The server sends 101, 102 and all later committed deliveries in order. While replay runs, the socket is excluded from the live delivery broadcast. The server checks the latest sequence again; once caught up it switches the socket into live mode in the same execution step. The next ball arrives normally. The browser discards duplicate events and reconnects if it detects a gap.

**How do you stop Gemini from making up stats?**

The server computes all numbers from the match data. For Q&A the model chooses a permitted intent, such as top_scorer. The answer is assembled from the stored match snapshot and includes the sequence used. The model never supplies the numeric answer. Unknown topics are refused. Commentary uses validated language tied to the actual outcome. Fallback is explicitly labelled when model service is unavailable.

**Why store an integer sequence instead of a timestamp?**

Timestamps can repeat and clocks are not a reliable total order. A strictly increasing integer creates an unambiguous cursor and simplifies replay.

**Why count only legal balls for overs?**

A wide or no-ball adds a run but the bowler must deliver another legal ball. After 6 legal balls the over completes. Seven legal deliveries are 1.1 overs; the next digit counts balls, not decimal tenths of an over.

**How are predictions locked and scored?**

The target identifies the next unstarted over. The server compares the submitted cycle, innings and over to the current target. The first delivery, including an illegal one, locks the current over. A composite database key prevents two predictions for the same player, cycle, innings and over. When an over ends, its actual runs determine the bucket and points. The ball and awards are committed in one transaction.

**How are auth and roles protected?**

The server derives password hashes with Web Crypto and a random salt. It creates a random bearer token on successful login, storing only its digest with an expiry. Signup always creates a fan; role is read from the server's user record. The simulate endpoint returns 401 without a session and 403 for a fan.

**What breaks first at 100,000 fans?**

A single room could struggle with broadcasting hundreds of thousands of messages and slow client buffers. Keep the authoritative sequence producer, distribute events to regional fan-out relays, use the durable history for replay, and independently scale moderation/chat/rankings. The live contest only requires a 50-client test; do not claim 100,000 has been tested.

**Where did AI help during development?**

Codex helped implement and review the application, a frontend specialist built the original interface, and a QA specialist made independent test cases. A real integration test caught a wrong status code when an invalid over was submitted. The validation was corrected and the targeted prediction test passed. Review the actual commits and [AI_USAGE.md](AI_USAGE.md), and describe personally confirmed decisions and tests.

**What are current limitations?**

Free hosting has quotas, and two-instance Redis fan-out is outside the current implementation. The runtime uses a labelled data fallback when Gemini is unavailable; local moderation remains but cannot guarantee detection of every abusive phrase. The founder verified microphone capture, public email delivery and signup, password reset, a public wicket notification, an offline scorecard reload and administrator sign-in. A public 50-client WebSocket and reconnect check passed. Those tests do not establish 100,000-fan capacity or a measured speed advantage over other sites. The three-field signup API creates an unverified fan to meet the evaluator contract; the browser signup uses email verification. Production backup/restore and a real cricket data feed remain future work.

## 7. Suggested 15–20 minute practice

- **Minutes 0–2:** What problem does the app solve and why simulate? Open the actual app and show the score updating.
- **Minutes 2–5:** Sign up and demonstrate predictions, rankings, analyst and fan chat. Explain the user journey.
- **Minutes 5–9:** Explain the Worker, Durable Object, SQLite and WebSockets. Open the architecture diagram and trace one delivery.
- **Minutes 9–12:** Explain reconnect replay, rules, authentication, duplicate prevention and the transaction.
- **Minutes 12–15:** Explain Gemini's guardrails, quota, source labels and refusal of unsupported questions.
- **Minutes 15–18:** Explain what the tests found, how you corrected the issue, measured latency, and what you would improve at larger scale.

Practise by running the app, changing a small piece yourself and reading the corresponding tests. Explain the behavior without relying on memorized text.
