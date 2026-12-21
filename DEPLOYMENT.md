# Free-tier release

1. Use Cloudflare Workers Free and an available free-tier Google AI Studio model. Do not enable paid billing.
2. Run all local tests, inspect the repo for secrets, and verify actual Gemini responses using ignored local configuration.
3. Obtain founder approval before public deployment. Sign in via npm exec wrangler login. Set GEMINI_API_KEY, ADMIN_EMAIL, ADMIN_PASSWORD, BREVO_API_KEY and BREVO_SENDER_EMAIL using interactive wrangler secret put commands. Do not disclose key values. Verify actual signup and reset email delivery with an inbox you control.
4. Run npm run deploy. Record the workers.dev URL and fetch /api/matches to start the simulator.
5. Open the public app without credentials and verify the health, live score, WebSocket replay and signed-in interactions. Run bounded 50-client live verification with authorization. Inspect free-tier usage after deployment and keep the link available through 31 January.
6. Publish the fresh public GitHub repository with genuine multi-day commits, README, environment example, AI log, architecture and test-login guidance. Check both links before submitting the locked form with the participant's approval.

The pasted rules list 26 Dec at 11:59 PM. The newer portal screenshot lists 27 Dec at 11:59 PM IST. Target a completed solution by 24–25 Dec, genuine work across the required days, and submission by the earlier 26 Dec date.
