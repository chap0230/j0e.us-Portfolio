/**
 * Cognito authentication service for the Admin UI.
 *
 * Wraps `amazon-cognito-identity-js` with a small, typed surface:
 *
 *  - `signIn(username, password)` — authenticates against the configured
 *    Cognito User Pool using SRP and stores the resulting tokens.
 *  - `signOut()` — clears every stored token. Best-effort calls
 *    `CognitoUser.signOut` on the current user when one is reachable.
 *  - `refreshToken()` — uses the stored refresh token to mint new ID and
 *    access tokens.
 *  - `getCurrentToken()` — returns the stored ID token, or `null` when none
 *    is present (or when invoked during server-side render).
 *  - `isAuthenticated()` — `true` iff a non-null ID token is stored AND its
 *    `exp` claim has not yet passed.
 *
 * Storage strategy (matches the design's auth flow and the API client):
 *
 *  | Key            | Storage          | Lifetime                |
 *  |----------------|------------------|-------------------------|
 *  | `idToken`      | `sessionStorage` | Cleared on tab close    |
 *  | `accessToken`  | `sessionStorage` | Cleared on tab close    |
 *  | `refreshToken` | `localStorage`   | Persists across sessions|
 *
 * SSR safety: every storage access is guarded by `typeof window !== 'undefined'`
 * so this module can be imported in Server Components / static prerender
 * without throwing.
 *
 * Error handling: every failure mode surfaces a typed `AuthError` with a
 * generic message. Per Requirement 9.3, login error responses MUST NOT
 * reveal whether the username or the password was wrong.
 *
 * Requirements: 9.1, 9.2, 9.3
 */

import {
  AuthenticationDetails,
  CognitoRefreshToken,
  CognitoUser,
  CognitoUserPool,
  type CognitoUserSession,
  type ICognitoStorage,
} from 'amazon-cognito-identity-js';

// ---------------------------------------------------------------------------
// Storage keys (must match `TOKEN_STORAGE_KEY` in `api-client.ts`)
// ---------------------------------------------------------------------------

const ID_TOKEN_KEY = 'idToken';
const ACCESS_TOKEN_KEY = 'accessToken';
const REFRESH_TOKEN_KEY = 'refreshToken';

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

/**
 * Codes carried on `AuthError` instances. `CONFIG_ERROR` is thrown when the
 * Cognito environment variables are not configured; everything else flows
 * through `AUTH_ERROR` with a generic message so callers cannot distinguish
 * between "wrong username" and "wrong password" failures (Req 9.3).
 */
export type AuthErrorCode = 'AUTH_ERROR' | 'CONFIG_ERROR';

export class AuthError extends Error {
  public readonly code: AuthErrorCode;

  constructor(message: string, code: AuthErrorCode = 'AUTH_ERROR') {
    super(message);
    this.name = 'AuthError';
    this.code = code;
  }
}

// ---------------------------------------------------------------------------
// Browser-safe storage helpers
// ---------------------------------------------------------------------------

/**
 * Minimal structural type for the subset of `Storage` we use. Avoids pulling
 * the DOM lib into the Lambda tsconfig (which is `ES2022`-only).
 */
interface MinimalStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  clear?(): void;
}

interface BrowserGlobals {
  sessionStorage?: MinimalStorage;
  localStorage?: MinimalStorage;
}

/**
 * Returns `true` only in a browser-like environment with a `window` global.
 * SSR (Next.js Server Components, static prerender, Lambda) returns `false`.
 *
 * The `window` reference goes through `globalThis` rather than the bare
 * `window` identifier so this module can be type-checked under both the
 * frontend tsconfig (DOM lib) and the Lambda tsconfig (no DOM lib).
 */
function isBrowser(): boolean {
  return typeof (globalThis as { window?: unknown }).window !== 'undefined';
}

function getSessionStore(): MinimalStorage | null {
  if (!isBrowser()) return null;
  const g = globalThis as BrowserGlobals;
  return g.sessionStorage ?? null;
}

function getLocalStore(): MinimalStorage | null {
  if (!isBrowser()) return null;
  const g = globalThis as BrowserGlobals;
  return g.localStorage ?? null;
}

function readSession(key: string): string | null {
  const s = getSessionStore();
  if (!s) return null;
  try {
    return s.getItem(key);
  } catch {
    return null;
  }
}

function writeSession(key: string, value: string): void {
  const s = getSessionStore();
  if (!s) return;
  try {
    s.setItem(key, value);
  } catch {
    // Storage may be unavailable (private mode, quota); ignore.
  }
}

function removeSession(key: string): void {
  const s = getSessionStore();
  if (!s) return;
  try {
    s.removeItem(key);
  } catch {
    // ignore
  }
}

function readLocal(key: string): string | null {
  const s = getLocalStore();
  if (!s) return null;
  try {
    return s.getItem(key);
  } catch {
    return null;
  }
}

function writeLocal(key: string, value: string): void {
  const s = getLocalStore();
  if (!s) return;
  try {
    s.setItem(key, value);
  } catch {
    // ignore
  }
}

function removeLocal(key: string): void {
  const s = getLocalStore();
  if (!s) return;
  try {
    s.removeItem(key);
  } catch {
    // ignore
  }
}

// ---------------------------------------------------------------------------
// JWT helpers (manual decode — avoids pulling a JWT library)
// ---------------------------------------------------------------------------

/**
 * Decode the payload (middle segment) of a JWT. Returns `null` for any
 * malformed input. Does NOT verify the signature — verification is the API
 * Gateway's responsibility.
 */
function decodeJwtPayload(token: string): Record<string, unknown> | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const segment = parts[1];
  if (!segment) return null;

  try {
    // base64url → base64
    const base64 = segment.replace(/-/g, '+').replace(/_/g, '/');
    const padding = (4 - (base64.length % 4)) % 4;
    const padded = base64 + '='.repeat(padding);

    let json: string;
    if (typeof atob === 'function') {
      json = atob(padded);
    } else if (typeof globalThis.Buffer !== 'undefined') {
      // Node fallback (test runner runs in Node)
      json = globalThis.Buffer.from(padded, 'base64').toString('utf-8');
    } else {
      return null;
    }

    const parsed: unknown = JSON.parse(json);
    if (typeof parsed !== 'object' || parsed === null) return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

/**
 * Returns `true` if the JWT is present, well-formed, and has an `exp` claim
 * strictly in the future. Anything else (no token, no `exp`, malformed,
 * already-expired) returns `false`.
 */
function isJwtFresh(token: string | null): boolean {
  if (!token) return false;
  const payload = decodeJwtPayload(token);
  if (!payload) return false;
  const exp = payload['exp'];
  if (typeof exp !== 'number' || !Number.isFinite(exp)) return false;
  const nowSeconds = Math.floor(Date.now() / 1000);
  return exp > nowSeconds;
}

// ---------------------------------------------------------------------------
// Cognito pool factory
// ---------------------------------------------------------------------------

/**
 * No-op storage handed to every `CognitoUser`/`CognitoUserPool` instance so
 * the SDK does not write its own keys to `localStorage` alongside ours. We
 * own the storage layout exclusively via the helpers above.
 */
const noopStorage: ICognitoStorage = {
  getItem(_key: string): string | null {
    return null;
  },
  setItem(_key: string, _value: string): void {
    // ignore
  },
  removeItem(_key: string): void {
    // ignore
  },
  clear(): void {
    // ignore
  },
};

/**
 * Reads pool config from `NEXT_PUBLIC_COGNITO_USER_POOL_ID` and
 * `NEXT_PUBLIC_COGNITO_CLIENT_ID`. Throws an `AuthError(CONFIG_ERROR)` when
 * either is missing — this surfaces a clear failure during local dev rather
 * than passing empty strings into the Cognito SDK.
 */
function getUserPool(): CognitoUserPool {
  const userPoolId = process.env['NEXT_PUBLIC_COGNITO_USER_POOL_ID'];
  const clientId = process.env['NEXT_PUBLIC_COGNITO_CLIENT_ID'];
  if (!userPoolId || !clientId) {
    throw new AuthError(
      'Cognito configuration missing: NEXT_PUBLIC_COGNITO_USER_POOL_ID and NEXT_PUBLIC_COGNITO_CLIENT_ID must be set',
      'CONFIG_ERROR',
    );
  }
  return new CognitoUserPool({
    UserPoolId: userPoolId,
    ClientId: clientId,
    Storage: noopStorage,
  });
}

function persistSession(session: CognitoUserSession): void {
  writeSession(ID_TOKEN_KEY, session.getIdToken().getJwtToken());
  writeSession(ACCESS_TOKEN_KEY, session.getAccessToken().getJwtToken());
  // The refresh token is only present on the initial sign-in response; on
  // refresh it MAY be omitted (Cognito does not always rotate). Only persist
  // when the SDK actually returned one with a non-empty value.
  const refresh = session.getRefreshToken();
  const refreshValue = refresh ? refresh.getToken() : '';
  if (refreshValue) {
    writeLocal(REFRESH_TOKEN_KEY, refreshValue);
  }
}

// ---------------------------------------------------------------------------
// MFA challenge types
// ---------------------------------------------------------------------------

/**
 * Discriminated union returned by `signIn`. Callers should check `result.kind`
 * before assuming authentication is complete.
 *
 * - `'success'`    — tokens stored, user is authenticated.
 * - `'totp'`       — user must supply a TOTP code; call `confirmTotp`.
 * - `'mfa_setup'`  — user must set up TOTP; call `associateTotp` then
 *                    `verifyTotpSetup`.
 */
export type SignInResult =
  | { kind: 'success' }
  | { kind: 'totp'; cognitoUser: CognitoUser }
  | { kind: 'mfa_setup'; cognitoUser: CognitoUser; secretCode: string };

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Authenticate against Cognito using SRP.
 *
 * Returns a {@link SignInResult} discriminated union:
 *   - `'success'`   — tokens stored, done.
 *   - `'totp'`      — TOTP code required; pass the CognitoUser to `confirmTotp`.
 *   - `'mfa_setup'` — TOTP not yet enrolled; call `associateTotp` then
 *                     `verifyTotpSetup` with the returned `secretCode`.
 *
 * On any authentication failure (wrong credentials, network error, unsupported
 * challenge) throws a typed `AuthError` with a generic message — the caller
 * MUST surface only this generic message to the UI per Req 9.3.
 */
export function signIn(
  username: string,
  password: string,
): Promise<SignInResult> {
  const pool = getUserPool();
  const user = new CognitoUser({
    Username: username,
    Pool: pool,
    Storage: noopStorage,
  });
  user.setAuthenticationFlowType('USER_SRP_AUTH');
  const authDetails = new AuthenticationDetails({
    Username: username,
    Password: password,
  });

  return new Promise<SignInResult>((resolve, reject) => {
    const fail = (): void => {
      reject(new AuthError('Authentication failed'));
    };

    user.authenticateUser(authDetails, {
      onSuccess: (session) => {
        try {
          persistSession(session);
          resolve({ kind: 'success' });
        } catch {
          fail();
        }
      },
      onFailure: fail,
      newPasswordRequired: fail,
      customChallenge: fail,
      selectMFAType: fail,
      mfaRequired: fail,

      totpRequired: (_challengeName, _challengeParameters) => {
        resolve({ kind: 'totp', cognitoUser: user });
      },

      mfaSetup: (_challengeName, _challengeParameters) => {
        // Retrieve the TOTP secret so the UI can render a QR code / manual
        // entry string for the authenticator app enrollment flow.
        user.associateSoftwareToken({
          associateSecretCode: (secretCode) => {
            resolve({ kind: 'mfa_setup', cognitoUser: user, secretCode });
          },
          onFailure: fail,
        });
      },
    });
  });
}

/**
 * Complete a TOTP sign-in challenge. Called when `signIn` returns
 * `{ kind: 'totp' }`. Throws `AuthError` on an incorrect code.
 */
export function confirmTotp(
  cognitoUser: CognitoUser,
  totpCode: string,
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const fail = (): void => {
      reject(new AuthError('Authentication failed'));
    };
    cognitoUser.sendMFACode(
      totpCode,
      {
        onSuccess: (session) => {
          try {
            persistSession(session);
            resolve();
          } catch {
            fail();
          }
        },
        onFailure: fail,
      },
      'SOFTWARE_TOKEN_MFA',
    );
  });
}

/**
 * Verify the TOTP setup code entered by the user during enrollment. Called
 * when `signIn` returns `{ kind: 'mfa_setup' }` and the user has scanned
 * the QR code and entered the 6-digit verification code.
 *
 * On success, sets TOTP as the preferred MFA method and stores the session
 * tokens. Throws `AuthError` on failure.
 */
export function verifyTotpSetup(
  cognitoUser: CognitoUser,
  totpCode: string,
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const fail = (): void => {
      reject(new AuthError('Authentication failed'));
    };
    cognitoUser.verifySoftwareToken(totpCode, 'My TOTP device', {
      onSuccess: (session) => {
        cognitoUser.setUserMfaPreference(
          null,
          { PreferredMfa: true, Enabled: true },
          (err) => {
            if (err) {
              fail();
              return;
            }
            try {
              persistSession(session);
              resolve();
            } catch {
              fail();
            }
          },
        );
      },
      onFailure: fail,
    });
  });
}

/**
 * Clear every stored token. Best-effort calls `CognitoUser.signOut` on the
 * current user when one is reachable through the pool's default storage —
 * we use a no-op storage internally, so `getCurrentUser` typically returns
 * `null` and this is a no-op. The local clear-out is still performed.
 */
export function signOut(): void {
  // Best-effort SDK signOut. With our no-op SDK storage this is usually a
  // no-op; we still try in case a future change surfaces a current user.
  try {
    if (
      process.env['NEXT_PUBLIC_COGNITO_USER_POOL_ID'] &&
      process.env['NEXT_PUBLIC_COGNITO_CLIENT_ID']
    ) {
      const pool = getUserPool();
      const current = pool.getCurrentUser();
      if (current) {
        current.signOut();
      }
    }
  } catch {
    // ignore — local storage clear-out below is the source of truth
  }

  removeSession(ID_TOKEN_KEY);
  removeSession(ACCESS_TOKEN_KEY);
  removeLocal(REFRESH_TOKEN_KEY);
}

/**
 * Refresh the ID and access tokens using the stored refresh token. On
 * success, updates the values in `sessionStorage`. Throws `AuthError` on
 * any failure, including the absence of a stored refresh token.
 */
export function refreshToken(): Promise<void> {
  const stored = readLocal(REFRESH_TOKEN_KEY);
  if (!stored) {
    return Promise.reject(new AuthError('No refresh token available'));
  }

  // We need a `CognitoUser` to call `refreshSession`. The SDK uses the
  // username embedded in the ID token (`cognito:username` claim) to address
  // the user. If the ID token is missing we cannot refresh.
  const idToken = readSession(ID_TOKEN_KEY);
  const payload = idToken ? decodeJwtPayload(idToken) : null;
  const username =
    payload && typeof payload['cognito:username'] === 'string'
      ? (payload['cognito:username'] as string)
      : payload && typeof payload['username'] === 'string'
        ? (payload['username'] as string)
        : null;
  if (!username) {
    return Promise.reject(new AuthError('No active session to refresh'));
  }

  let pool: CognitoUserPool;
  try {
    pool = getUserPool();
  } catch (err) {
    return Promise.reject(err);
  }

  const user = new CognitoUser({
    Username: username,
    Pool: pool,
    Storage: noopStorage,
  });
  const refresh = new CognitoRefreshToken({ RefreshToken: stored });

  return new Promise<void>((resolve, reject) => {
    user.refreshSession(refresh, (err, session) => {
      if (err || !session) {
        reject(new AuthError('Failed to refresh session'));
        return;
      }
      try {
        persistSession(session as CognitoUserSession);
        resolve();
      } catch {
        reject(new AuthError('Failed to refresh session'));
      }
    });
  });
}

/**
 * Returns the stored ID token, or `null` when none is present (including
 * during server-side render).
 */
export function getCurrentToken(): string | null {
  return readSession(ID_TOKEN_KEY);
}

/**
 * `true` iff a non-null ID token is stored AND its `exp` claim has not yet
 * passed. SSR-safe: returns `false` on the server.
 */
export function isAuthenticated(): boolean {
  return isJwtFresh(getCurrentToken());
}
