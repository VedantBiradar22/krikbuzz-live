# Free-tier release

1. Use Cloudflare Workers Free and an available free-tier Google AI Studio model. Do not enable paid billing.
2. Run all local tests, inspect the repo for secrets, and verify actual Gemini responses using ignored local configuration.
3. Obtain founder approval before public deployment. Sign in via npm exec wrangler login. Set GEMINI_API_KEY, ADMIN_EMAIL, ADMIN_PASSWORD, BREVO_API_KEY and BREVO_SENDER_EMAIL using interactive wrangler secret put commands. Do not disclose key values. Verify actual signup and reset email delivery with an inbox you control.
4. Run npm run deploy. Record the workers.dev URL and fetch /api/matches to start the simulator.
5. Open the public app without credentials and verify the health, live score, WebSocket replay and signed-in interactions. Run bounded 50-client live verification with authorization. Inspect free-tier usage after deployment and keep the link available through 31 January.
6. Publish the fresh public GitHub repository with genuine multi-day commits, README, environment example, AI log, architecture and test-login guidance. Check both links before submitting the locked form with the participant's approval.

## Production checklist review

Reviewed the supplied 65-page *Vibe Coding Production Notes* (recap and pre-launch checklist on pages 64–65). Apply the principles to the Cloudflare runtime and the mandatory API contract.

| Area | Current implementation and release check |
| --- | --- |
| Secrets and identity | Server-only secrets, opaque hashed bearer sessions, PBKDF2 salted password hashes, expiring hashed OTPs, role and ownership checks. Keep the contest's Bearer contract. Recheck secret history and enable repository push protection before the public release. |
| Injection and browser policy | Parameterized SQLite queries, DOM text rendering, content security policy, body limits and same-origin API access. Test rejection of malicious input and cross-origin reads. |
| Rate limits and abuse | Persistent signup/login, OTP/email, chat and AI quotas. Verify the free-tier counters and overload behavior on the live URL. |
| Database and recovery | Unique sequence and prediction keys, transactions, indexed replay, compact immutable ball history and bounded recent results. Rehearse restoring the local database from a backup and document the Cloudflare production rollback procedure. |
| Failures and monitoring | Health endpoint, admin aggregate metrics, redacted error logs, provider timeouts and local offline handling. Verify uptime alerts and actual email/push delivery after the approved local and public tests. |
| Dependencies and tests | Review package changes, run `npm audit`, `npm test`, `npm run test:otp`, `npm run test:integration`, bundle dry run and manual browser checks. Record evidence for the exact release commit. |

For wicket alerts, provision a stable P-256 VAPID key pair as `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` and supply a monitored `mailto:` contact as `VAPID_SUBJECT`. Keep the private key in Worker secrets. Confirm a signed-in fan can opt in and receive a wicket alert with the page closed, then turn alerts off and verify that further wickets stay silent. Check supported browsers separately.

The real local wicket notification, microphone capture and receipt of a Brevo signup email were observed on 23 Dec. A public Worker send also succeeded and the founder confirmed receipt, signup and sign-in. The founder reported a successful live password reset. Public wicket notification delivery was observed after a controlled demo wicket. A prior `/v3/account` probe returned 403 and may reflect that endpoint's separate key permission. Free Workers do not provide a fixed egress IP, so continue checking transactional email rather than assuming one IP can be pre-authorized. Public HTTPS, a 50-client WebSocket/replay check, admin simulation and data-grounded Q&A passed. A real Chrome offline reload displayed the cached scorecard and restored the live connection afterward. Remaining gates before contest submission include backup/restore review and personal walkthrough. The checklist is a release readiness aid; the sample Express/Postgres snippets are illustrative rather than project dependencies.

The pasted rules list 26 Dec at 11:59 PM. The newer portal screenshot lists 27 Dec at 11:59 PM IST. Target a completed solution by 24–25 Dec, genuine work across the required days, and submission by the earlier 26 Dec date.
