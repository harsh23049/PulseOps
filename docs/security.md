# Account security and privacy

The browser holds short-lived access tokens in memory. HttpOnly refresh cookies rotate with reuse detection. Keep origin checks, Redis throttles and per-request PostgreSQL membership checks enabled. SDK API keys are a separate hashed credential and never authorize human operations.

Existing users retain their verification status and login access. Verification checks the signed-in identity. Recovery only issues mail for password accounts and returns a generic acceptance response. Registration retains its existing duplicate-address conflict. Verification and reset use 32 random bytes, SHA-256 digests, one-use claims and respective 24-hour and 30-minute deadlines. Open fragment links in a trusted browser. Never capture them in logs or analytics. Password changes require the current password. Changes and resets revoke active families and pending reset links. New bcrypt passwords must fit 72 bytes.

Google linking requires explicit intent, verified identity, verified local email and a live session family started within ten minutes. A matching email alone cannot link identities. Unlinking requires a usable local password and knowledge of it. OAuth-only users cannot remove their last method. Invitation mail contains a navigation link. Verify the invited address and accept the pending notification. Disable development token disclosure in production.

Only verified opted-in recipients with current membership receive incident or investigation email. Messages contain generic text. Review retention of addresses, uploads and evidence. Limit access to the private processor and queue. Model inputs are allowlisted projections. Treat model outputs as untrusted suggestions and record human findings separately. No model has access to execution tools.

## Production boundary

See the [deployment guide](deployment.md) for the single HTTPS origin, private network graph and secret handling. No credential belongs in a Vite variable or image layer. Only the Caddy service publishes a port. Production rejects missing storage, insecure cookie settings, absent Redis authentication and unsafe database pool settings. Probes and destructive retention are locked. See [current image findings](operations.md#release-blockers). This is an engineering assessment with outstanding findings, without independent certification.
