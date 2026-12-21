# AI usage log

| Date | Tool | Contribution | Verification and participant decisions |
| --- | --- | --- | --- |
| 21 Dec 2026 | Codex | Analyzed brief; designed free-tier architecture; implemented scoring, SQLite, API, WebSockets, authentication and AI features | Engine tests first failed for missing implementation, then passed |
| 21 Dec 2026 | Codex Frontend Developer agent | Implemented the original mobile-first match centre, accessible forms and offline shell | Syntax checks, actual browser inspection and analyst question |
| 21 Dec 2026 | Codex QA Automation agent | Created independent contract tests, 50-client fan-out, replay and prediction-settlement checks | Found invalid-over validation defect; corrected backend and reran the targeted test |
| 21 Dec 2026 | Gemini 3.5 Flash-Lite | Runtime question intent and chat moderation, innings highlights and generated commentary bank | Free-tier key verified. The running app returned model-backed Q&A and moderation; an abusive test message was blocked with 422. Innings highlights reported Gemini source. After a transient 503, the model generated all nine validated commentary outcomes for reuse in the simulator |
| 21 Dec 2026 | Codex and Frontend Developer specialist | Adapted the participant's original UI references; added country flags, light/dark theme, restrained motion, connection catch-up and browser-tab live score, OTP and admin health views | Participant requested the premium cricket treatment, mobile/slow-network focus, and email OTP. Desktop and 390-pixel mobile views inspected; role-gated admin simulation recorded a manual six. |
| 21 Dec 2026 | Codex and QA specialist | Revised ball storage for free-tier capacity, reviewed OTP concurrency, verified rate limits and increased local WebSocket load | Independent 100,000-delivery SQLite simulation projected approximately 594 MB of ball history over 42 days. 200 concurrent local clients received the same two balls within 162 ms and reconnect replay succeeded. OTP tests caught and verified a concurrent resend fix. Real Brevo delivery remains blocked by IP authorization. |

Runtime Gemini handles commentary language, question intent, abuse classification and summary ordering. Deterministic code controls scores, dates, sequence, permissions, database writes, and awards to avoid invented statistics. Fallback responses identify their source.

The participant must review and understand the implementation and give their own walkthrough. Add participant decisions, actual test results and changes to this log as they occur. No invented authorship, work dates or test results.
