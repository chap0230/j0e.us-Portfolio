'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import type { CognitoUser } from 'amazon-cognito-identity-js';
import QRCode from 'qrcode';

import { signIn, confirmTotp, verifyTotpSetup } from '../../../src/lib/auth';
import { SITE_BRAND } from '../../../src/lib/site-config';

/**
 * LoginForm — admin sign-in form with TOTP MFA support.
 *
 * Three-stage flow:
 *   1. `credentials` — username + password. On success either navigates to
 *      /admin (no MFA) or advances to stage 2 or 3.
 *   2. `totp`        — user enters a 6-digit code from their authenticator
 *      app to complete sign-in.
 *   3. `mfa_setup`   — user scans the QR / enters the secret, then enters the
 *      verification code to enrol TOTP for the first time.
 *
 * Req 9.2: on success navigate via `router.replace` so the login page is
 * removed from the back stack.
 * Req 9.3: every failure surfaces the same generic message; the underlying
 * error code is never exposed.
 * Req 13.5: every input has an explicitly associated `<label>`; live error
 * regions use `role="alert"`.
 */

const GENERIC_AUTH_ERROR = 'Invalid username or password.';
const GENERIC_MFA_ERROR = 'Incorrect code. Please try again.';

type Stage = 'credentials' | 'totp' | 'mfa_setup';

export function LoginForm(): JSX.Element {
  const router = useRouter();

  // --- stage state ---
  const [stage, setStage] = useState<Stage>('credentials');
  const [pendingUser, setPendingUser] = useState<CognitoUser | null>(null);
  const [totpSecret, setTotpSecret] = useState<string>('');

  // --- field state ---
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [setupCode, setSetupCode] = useState('');

  // --- ui state ---
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);

  // Generate the TOTP QR code as a data URL whenever we enter the
  // mfa_setup stage.  Done client-side so the seed never leaves the
  // browser — a third-party QR service would log it.
  useEffect(() => {
    if (stage !== 'mfa_setup' || !totpSecret) {
      setQrDataUrl(null);
      return;
    }
    const otpauthUri = `otpauth://totp/${SITE_BRAND.short}:${encodeURIComponent(username)}?secret=${totpSecret}&issuer=${SITE_BRAND.short}`;
    let cancelled = false;
    QRCode.toDataURL(otpauthUri, { width: 200, margin: 1 })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [stage, totpSecret, username]);

  async function handleCredentialsSubmit(
    event: FormEvent<HTMLFormElement>,
  ): Promise<void> {
    event.preventDefault();
    if (submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      const result = await signIn(username, password);
      if (result.kind === 'success') {
        router.replace('/admin');
        return;
      }
      if (result.kind === 'totp') {
        setPendingUser(result.cognitoUser);
        setStage('totp');
        setSubmitting(false);
        return;
      }
      if (result.kind === 'mfa_setup') {
        setPendingUser(result.cognitoUser);
        setTotpSecret(result.secretCode);
        setStage('mfa_setup');
        setSubmitting(false);
        return;
      }
    } catch {
      setError(GENERIC_AUTH_ERROR);
      setSubmitting(false);
    }
  }

  async function handleTotpSubmit(
    event: FormEvent<HTMLFormElement>,
  ): Promise<void> {
    event.preventDefault();
    if (submitting || !pendingUser) return;
    setError(null);
    setSubmitting(true);
    try {
      await confirmTotp(pendingUser, totpCode);
      router.replace('/admin');
    } catch {
      setError(GENERIC_MFA_ERROR);
      setSubmitting(false);
    }
  }

  async function handleSetupSubmit(
    event: FormEvent<HTMLFormElement>,
  ): Promise<void> {
    event.preventDefault();
    if (submitting || !pendingUser) return;
    setError(null);
    setSubmitting(true);
    try {
      await verifyTotpSetup(pendingUser, setupCode);
      router.replace('/admin');
    } catch {
      setError(GENERIC_MFA_ERROR);
      setSubmitting(false);
    }
  }

  const cardClass =
    'w-full rounded-lg border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900';
  const inputClass =
    'block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-slate-900 shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-50';
  const labelClass =
    'mb-1 block text-sm font-medium text-slate-700 dark:text-slate-200';
  const buttonClass =
    'mt-4 inline-flex w-full items-center justify-center rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white shadow-sm transition-colors hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-slate-50 dark:text-slate-900 dark:hover:bg-slate-200';
  const errorRegion = (id: string) => (
    <div
      id={id}
      role="alert"
      aria-live="polite"
      className="min-h-[1.25rem] text-sm text-red-600 dark:text-red-400"
    >
      {error}
    </div>
  );

  const centered =
    'mx-auto flex min-h-[calc(100vh-8rem)] w-full max-w-md items-center px-4 py-12';

  if (stage === 'totp') {
    return (
      <div className={centered}>
        <form
          onSubmit={handleTotpSubmit}
          noValidate
          aria-describedby={error ? 'totp-error' : undefined}
          className={cardClass}
        >
          <h1 className="mb-2 text-2xl font-semibold text-slate-900 dark:text-slate-50">
            Two-factor authentication
          </h1>
          <p className="mb-6 text-sm text-slate-600 dark:text-slate-400">
            Enter the 6-digit code from your authenticator app.
          </p>

          <div className="mb-4">
            <label htmlFor="totp-code" className={labelClass}>
              Authentication code
            </label>
            <input
              id="totp-code"
              name="totpCode"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              maxLength={6}
              required
              value={totpCode}
              onChange={(e) => setTotpCode(e.target.value)}
              disabled={submitting}
              className={inputClass}
            />
          </div>

          {errorRegion('totp-error')}

          <button type="submit" disabled={submitting} className={buttonClass}>
            {submitting ? 'Verifying…' : 'Verify'}
          </button>
        </form>
      </div>
    );
  }

  if (stage === 'mfa_setup') {
    return (
      <div className={centered}>
        <form
          onSubmit={handleSetupSubmit}
          noValidate
          aria-describedby={error ? 'setup-error' : undefined}
          className={cardClass}
        >
          <h1 className="mb-2 text-2xl font-semibold text-slate-900 dark:text-slate-50">
            Set up two-factor authentication
          </h1>
          <p className="mb-4 text-sm text-slate-600 dark:text-slate-400">
            Scan the code below with your authenticator app, or enter the
            secret key manually.
          </p>

          {qrDataUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={qrDataUrl}
              alt="TOTP QR code"
              width={200}
              height={200}
              className="mb-4 rounded-md bg-white p-2"
            />
          ) : (
            <div
              role="status"
              aria-label="Generating QR code"
              className="mb-4 h-[200px] w-[200px] animate-pulse rounded-md bg-slate-200 dark:bg-slate-800"
            />
          )}

          <p className="mb-6 break-all rounded-md bg-slate-100 px-3 py-2 font-mono text-xs text-slate-700 dark:bg-slate-800 dark:text-slate-300">
            {totpSecret}
          </p>

          <div className="mb-4">
            <label htmlFor="setup-code" className={labelClass}>
              Verification code
            </label>
            <input
              id="setup-code"
              name="setupCode"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              maxLength={6}
              required
              value={setupCode}
              onChange={(e) => setSetupCode(e.target.value)}
              disabled={submitting}
              className={inputClass}
            />
          </div>

          {errorRegion('setup-error')}

          <button type="submit" disabled={submitting} className={buttonClass}>
            {submitting ? 'Activating…' : 'Activate two-factor auth'}
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className={centered}>
      <form
        onSubmit={handleCredentialsSubmit}
        noValidate
        aria-describedby={error ? 'login-error' : undefined}
        className={cardClass}
      >
        <h1 className="mb-6 text-2xl font-semibold text-slate-900 dark:text-slate-50">
          Sign in
        </h1>

        <div className="mb-4">
          <label htmlFor="login-username" className={labelClass}>
            Username
          </label>
          <input
            id="login-username"
            name="username"
            type="text"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            required
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            disabled={submitting}
            className={inputClass}
          />
        </div>

        <div className="mb-4">
          <label htmlFor="login-password" className={labelClass}>
            Password
          </label>
          <input
            id="login-password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={submitting}
            className={inputClass}
          />
        </div>

        {errorRegion('login-error')}

        <button type="submit" disabled={submitting} className={buttonClass}>
          {submitting ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </div>
  );
}
