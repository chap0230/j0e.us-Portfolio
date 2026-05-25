# Security Policy

## Supported Versions

This is a personal portfolio site rather than a published library, so only
the `main` branch is "supported." Security fixes land directly on `main`
and ship through the standard GitHub Actions deploy.

## Reporting a Vulnerability

If you believe you have found a security issue in this repository, please
**do not file a public GitHub issue**. Instead, use one of the private
channels below so the issue can be triaged before disclosure.

- Open a private security advisory on the GitHub repository (preferred):
  `https://github.com/<owner>/<repo>/security/advisories/new`.
- Or email the maintainer directly at the address listed on the live
  site footer.

When reporting, please include:

- A brief description of the issue.
- Steps to reproduce, ideally with a minimal proof-of-concept.
- The commit SHA, branch, or deployment URL where you observed the issue.
- Your assessment of the impact (data exposure, privilege escalation,
  denial of service, etc.).

You should expect an acknowledgement within **5 business days**. The
maintainer will then work with you on a fix and a coordinated disclosure
window. Researchers who report in good faith and respect the disclosure
window will be credited in the release notes (with permission).

## Out of Scope

This site is fully static (S3 + CloudFront) for the public surface area
and uses a small Lambda + Cognito API for the admin surface. The
following are **not** considered vulnerabilities:

- Reports against `localhost` or non-production environments.
- Missing security headers that have no exploitable impact in this
  deployment topology (e.g., `X-XSS-Protection` is intentionally not set
  because modern browsers ignore it).
- Public information disclosure (the entire `out/` directory is meant to
  be public — that is the website).
- Self-XSS that requires the victim to paste attacker-controlled
  JavaScript into their own DevTools console.
- Vulnerabilities in third-party dependencies that are not reachable
  from the deployed surface. These are tracked via `npm audit` and
  patched on a normal cadence; see "Dependency posture" below.

## OWASP Top 10 (2021) Posture

A category-by-category audit of how this codebase stands up to the
OWASP Top 10. Cited line numbers and constructs are accurate as of
the last security pass (commit `3c1c731`).

### A01 — Broken Access Control

- Public reads have no access concept (static export).
- Every write route at API Gateway is gated by a Cognito JWT
  authorizer. The Lambda trusts the authorizer; defense in depth
  comes from API Gateway routing being declarative CDK (no dynamic
  path matching that could mis-route).
- Admin tokens travel in the `Authorization` header, not cookies, so
  CSRF is mostly N/A.

### A02 — Cryptographic Failures

- TLS 1.2_2021 minimum on CloudFront with HTTP/2 + HTTP/3 enabled.
- HSTS 1 year + `includeSubDomains` + `preload`.
- Both S3 buckets enforce `aws:SecureTransport=false` deny.
- DynamoDB encryption at rest (AWS-managed KMS).
- No secrets in source (verified via repo-wide scan); all secrets
  travel through SSM Parameter Store (SecureString) at runtime.

### A03 — Injection

- DynamoDB SDK uses parameterized commands (no string concatenation
  in query expressions).
- Rendered markdown goes through `marked` → DOMPurify in
  [`src/lib/markdown.ts`](./src/lib/markdown.ts).
- The two `dangerouslySetInnerHTML` sinks that bypass DOMPurify
  (JSON-LD and the GA bootstrap) defensively escape `<` or
  interpolate a hard-coded constant.
- The Lambda JSON parser caps request bodies at 1 MiB with a
  pre-decode raw-string check.

### A04 — Insecure Design

- Threat model documented in this file plus the per-stack rationale
  comments in `infra/lib/*.ts`.
- IAM deploy role is scoped per-verb with an explicit Deny on
  `cloudformation:DeleteStack` against `the storage stack` (so the
  DynamoDB table and asset bucket cannot be dropped or replaced by a
  faulty CI run).
- API Gateway throttles at 50 RPS sustained / 100 burst on every
  route.
- DynamoDB PITR + `DeletionProtection: true` + `RemovalPolicy.RETAIN`.
- **No AWS WAF on the distribution** — opted out for cost.
  Re-evaluate if probe traffic becomes routine.

### A05 — Security Misconfiguration

CloudFront `ResponseHeadersPolicy` ([`infra/lib/frontend-stack.ts`](./infra/lib/frontend-stack.ts))
ships the following on every public response:

| Header | Value |
| --- | --- |
| `Strict-Transport-Security` | `max-age=31536000; includeSubDomains; preload` |
| `Content-Security-Policy` | `default-src 'self'; script-src 'self' 'unsafe-inline' https://www.googletagmanager.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; img-src 'self' data: https:; font-src 'self' https://fonts.gstatic.com; connect-src 'self' https://cognito-idp.us-east-1.amazonaws.com https://www.google-analytics.com https://www.googletagmanager.com; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'; upgrade-insecure-requests` |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=(), payment=(), usb=(), magnetometer=(), gyroscope=(), accelerometer=(), interest-cohort=()` |
| `X-Frame-Options` | `DENY` (legacy companion to `frame-ancestors 'none'`) |
| `X-Content-Type-Options` | `nosniff` |
| `Referrer-Policy` | `strict-origin-when-cross-origin` |

CSP keeps `'unsafe-inline'` in `script-src` because the static-export
target has no SSR layer to inject per-request nonces. Even with that
relaxation, the policy still constrains every other dimension (origin
allow-list, `frame-ancestors`, `base-uri`, `form-action`,
`upgrade-insecure-requests`, `object-src 'none'`).

### A06 — Vulnerable and Outdated Components

- `npm audit` reports **0 vulnerabilities** at the time this file
  was last updated.
- `package.json#overrides` pins `js-cookie` to `^3.0.5` because
  `amazon-cognito-identity-js@6.3.16` (the latest version) still
  transitively pins `js-cookie@^2.2.1`, which carries a high-severity
  cookie-attribute-injection CVE. The Cognito SDK only uses
  `Cookies.set/get/remove`, whose signatures are identical between
  js-cookie 2 and 3, so the override is behavior-preserving.
- Stack runs on Node.js 24 (Lambda + CI) for the longest support
  runway. Next.js 15.5.x + React 19 for the latest patched framework
  layer.

### A07 — Identification and Authentication Failures

- Cognito User Pool with `Mfa.REQUIRED` (TOTP only; SMS explicitly
  disabled).
- Password policy: 12+ characters across 4 character classes.
- Self-registration disabled (`signUpEnabled: false` — admin user is
  manually provisioned).
- User-existence error suppression enabled.
- Refresh tokens bounded at 7 days; ID + access tokens at 1 hour.
- First sign-in walks the admin through TOTP enrolment in-browser
  (no AWS console step required).

### A08 — Software and Data Integrity Failures

- GitHub Actions auth to AWS via OIDC (no long-lived access keys).
- Deploy role least-privilege; explicit Deny on
  `cloudformation:DeleteStack` against `the storage stack`.
- The CicdStack is excluded from CI deploys so a faulty change to the
  trust policy cannot lock CI out of the account.
- DynamoDB PITR + deletion protection.
- No SRI on the Google `gtag.js` script — Google updates that file
  continuously and does not publish stable integrity hashes; the CSP
  `script-src` constraint to `googletagmanager.com` provides the
  equivalent protection.

### A09 — Security Logging and Monitoring Failures

- Lambda CloudWatch Logs on both read and write handlers.
- CloudFront access logs land in a dedicated S3 bucket
  (`<namePrefix>-cloudfront-logs-<account>-<region>`) with 90-day
  retention and `BUCKET_OWNER_PREFERRED` ownership.
- CloudWatch alarm `<namePrefix>-distribution-4xx-rate` fires when
  the 5-minute 4xxErrorRate exceeds 5% for 10 consecutive minutes —
  the canonical signal of probe traffic. Alarm fires on both ALARM
  and OK transitions so operators get the recovered-state
  notification too.
- Alarm sends to a dedicated SNS topic
  (`<namePrefix>-alarm-notifications`) which subscribes the email
  resolved from `siteConfig.alarmEmail`.

### A10 — Server-Side Request Forgery

- The only server-initiated outbound HTTP is the
  `WriteHandler` → `api.github.com/.../workflow_dispatch` call for
  the auto-rebuild trigger. The URL is hard-coded; no user input
  ever influences the destination.
- No image-proxy, no fetch-by-URL endpoints.

## Dependency posture

`npm audit` is the source of truth and is expected to report
**0 vulnerabilities** on `main`. When it doesn't:

1. Run `npm audit fix` if non-breaking. Commit the lockfile change
   straight to `main`.
2. If a fix requires a major version bump, weigh it against the
   real-world exposure (a static-export site is not exposed to most
   server-runtime CVEs). Document deferrals here with the GHSA id
   and the rationale.
3. For transitive deps that upstream is slow to patch, use
   `package.json#overrides` to pin a fixed version — but only after
   confirming the override is behavior-preserving against the
   surface area the dependent uses.
