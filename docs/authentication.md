# PulseOps Authentication Architecture

PulseOps uses a unified, session-backed authentication architecture supporting **email/password** and **Google OAuth 2.0** while keeping all session issuance and revocation under PulseOps control.

---

## 1. Email/Password Flow

- **Register (`POST /api/v1/auth/register`):** Normalizes email (`trim().toLowerCase()`), hashes password with `bcryptjs`, creates `User` + initial `UserSession` atomically, issues a short-lived `HS256` JWT access token (`15m`), and sets an `HttpOnly` refresh cookie (`Path=/api/v1/auth`).
- **Login (`POST /api/v1/auth/login`):** Verifies password against `User.passwordHash`. Google-only accounts (`passwordHash === null`) are rejected with generic `401 Invalid email or password`. Creates a new `sessionFamilyId` per login.

---

## 2. Google OAuth 2.0 Authorization Code Flow (with PKCE)

1. Frontend navigates the browser to `GET /api/v1/auth/google`.
2. Backend generates a 256-bit CSPRNG `state` and PKCE `codeVerifier` (`S256` `codeChallenge`), signs them into a 10-minute `HttpOnly` cookie (`pulseops_oauth_state`, `Path=/api/v1/auth/google`), and redirects to Google (`scope=openid email profile`, `response_type=code`).
3. Google redirects to `GET /api/v1/auth/google/callback`.
4. Backend validates and consumes the one-time `state` cookie (clearing it immediately), exchanges the authorization code using `google-auth-library` (`OAuth2Client`) + `codeVerifier`, and verifies the Google ID token (`iss`, `aud === GOOGLE_CLIENT_ID`, `exp`, `sub`, `email`, `email_verified === true`).
5. **Account Resolution Policy:**
   - **Existing OAuth identity (`google`, `sub`):** Authenticates the linked `User`.
   - **New verified Google identity + unused email:** Atomically creates `User` (`passwordHash: null`, `emailVerified: true`) and `OAuthAccount`.
   - **Existing email/password account (no OAuth link):** **Never auto-linked.** Redirects to `/login?oauth_error=OAUTH_ACCOUNT_LINK_REQUIRED` instructing the user to sign in with their password and link Google explicitly.
   - **Concurrent callback race (`P2002`):** Re-reads `OAuthAccount` / `User` safely without creating duplicates or bypassing the linking policy.
6. Backend issues a standard PulseOps `UserSession` + `HttpOnly` refresh cookie (never persisting Google access/refresh tokens) and redirects to `${FRONTEND_URL}/auth/callback`, where `AuthContext` exchanges the cookie via `/api/v1/auth/refresh` and loads `GET /api/v1/auth/me`.

---

## 3. Explicit Account Linking

- `GET /api/v1/auth/google/link` (requires `Authorization: Bearer <accessToken>`) binds `userId` and `flow: 'link'` into the signed one-time `pulseops_oauth_state` cookie.
- `GET /api/v1/auth/google/link/callback` verifies the Google ID token, rejects if the Google `sub` belongs to another PulseOps user (`409 OAUTH_IDENTITY_LINKED_TO_OTHER_USER`), and otherwise creates `OAuthAccount` without altering the user's primary `email`.

---

## 4. Access Tokens, Refresh Rotation & Cookies

- **Access Tokens:** Stored in JavaScript memory only (never `localStorage`/`sessionStorage`), attached via Axios request interceptor, and coordinated across tabs with Web Locks (`navigator.locks`) + `BroadcastChannel`.
- **Refresh Rotation:** `POST /api/v1/auth/refresh` atomically revokes the current `UserSession` (`revokedAt`, `rotatedAt`, `lastUsedAt`) and creates a replacement session retaining the same `sessionFamilyId`. Replaying a rotated token revokes only its `sessionFamilyId`.
- **Cookies & CSRF:** Refresh cookie uses `HttpOnly`, `Secure` in production, `SameSite=Lax` (configurable), `Path=/api/v1/auth`. Cookie-authenticated `/refresh` and `/logout` enforce strict `Origin`/`Referer` validation in production and `SameSite=None` deployments.

---

## 5. Google Cloud Console Setup (Local Development)

1. Open [Google Cloud Console](https://console.cloud.google.com/) → **APIs & Services** → **Credentials**.
2. Configure the **OAuth consent screen** (External for testing; add your email as a Test User).
3. Click **Create Credentials → OAuth client ID → Web application**.
4. Add **Authorized JavaScript origins**:
   - `http://localhost:5173`
5. Add **Authorized redirect URIs**:
   - `http://localhost:4000/api/v1/auth/google/callback`
   - `http://localhost:4000/api/v1/auth/google/link/callback`
6. Copy the **Client ID** and **Client Secret** into `backend/.env` (never into `frontend/.env` or Git):
   ```env
   GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com
   GOOGLE_CLIENT_SECRET=your-client-secret
   GOOGLE_CALLBACK_URL=http://localhost:4000/api/v1/auth/google/callback
   GOOGLE_LINK_CALLBACK_URL=http://localhost:4000/api/v1/auth/google/link/callback
   FRONTEND_URL=http://localhost:5173
   ```

---

## 6. Local Testing

- **Backend unit & integration tests (mocked Google provider, isolated `pulseops_test` DB):**
  ```bash
  npm --workspace=@pulseops/backend run test
  ```
- **Frontend Playwright E2E tests (mocked Google consent/callback boundaries, isolated `pulseops_test` DB):**
  ```bash
  npm --workspace=@pulseops/frontend run test:e2e
  ```
