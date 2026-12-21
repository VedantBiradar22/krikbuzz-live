# AI usage log

| Date | Tool | Contribution | Human review and verification |
| --- | --- | --- | --- |
| 21 Dec 2026 | Codex | Analyzed brief; designed free-tier architecture; implemented scoring, SQLite, API, WebSockets, authentication and AI features | Engine tests first failed for missing implementation, then passed |
| 21 Dec 2026 | Codex Frontend Developer agent | Implemented the original mobile-first match centre, accessible forms and offline shell | Syntax checks, actual browser inspection and analyst question |
| 21 Dec 2026 | Codex QA Automation agent | Created independent contract tests, 50-client fan-out, replay and prediction-settlement checks | Found invalid-over validation defect; corrected backend and reran the targeted test |
| 21 Dec 2026 | Gemini 3.5 Flash-Lite | Runtime question intent and chat moderation, innings highlights and generated commentary bank | Free-tier key verified. The running app returned model-backed Q&A and moderation; an abusive test message was blocked with 422. Innings highlights reported Gemini source. After a transient 503, the model generated all nine validated commentary outcomes for reuse in the simulator |

Runtime Gemini handles commentary language, question intent, abuse classification and summary ordering. Deterministic code controls scores, dates, sequence, permissions, database writes, and awards to avoid invented statistics. Fallback responses identify their source.

The participant must review and understand the implementation and give their own walkthrough. Add participant decisions, actual test results and changes to this log as they occur. No invented authorship, work dates or test results.
