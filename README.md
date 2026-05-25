# Personal Portfolio Site

[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178c6)](https://www.typescriptlang.org/)
[![Next.js](https://img.shields.io/badge/Next.js-15-000000)](https://nextjs.org/)
[![React](https://img.shields.io/badge/React-19-61dafb)](https://react.dev/)
[![AWS CDK](https://img.shields.io/badge/AWS%20CDK-2.x-ff9900)](https://docs.aws.amazon.com/cdk/v2/guide/home.html)
[![Lambda](https://img.shields.io/badge/Lambda-Node.js%2024-3c873a)](https://docs.aws.amazon.com/lambda/latest/dg/lambda-runtimes.html)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue)](#license)

A serverless personal-portfolio site on AWS. The public surface is a
Next.js static export served from CloudFront in front of S3; a small HTTP
API (API Gateway → Lambda → DynamoDB) powers the admin write paths and
the build-time content fetch. Everything is provisioned by AWS CDK.

The repository is designed to be forked and redeployed under any apex
domain, AWS account, and GitHub repo. **To deploy your own copy, follow
[`INSTALL.md`](./INSTALL.md).**

## Table of contents

- [Features](#features)
- [Architecture](#architecture)
- [Repository layout](#repository-layout)
- [Local development](#local-development)
- [Customization (fork checklist)](#customization)
- [Deployment](#deployment)
- [GitHub Actions deploy workflow](#github-actions-deploy-workflow)
- [Cost estimation](#cost-estimation)
- [Performance budgets](#performance-budgets)
- [Security](#security)
- [Testing](#testing)
- [Contributing](#contributing)
- [License](#license)

## Features

- Public homepage with `Hero`, `About`, `Projects`, `Writing`,
  `AI Exploration`, `Speaking`, `Series Highlight`, and `Skills`
  sections (composition varies by active layout).
- Public **`/about` long-form page** assembling the full bio in one
  scroll — about body, skills, projects, AI writing, publications,
  talks, series highlights, and a **Certifications** section sourced
  from the structured resume. Tail-end "View full resume →" CTA
  points at `/resume` for experience + education.
- **Compact mode toggle** on data-heavy sections (Projects, Writing,
  AI Exploration, Speaking, Certifications) — a small pill next to
  each heading collapses the card grid to a dense one-row-per-item
  list. Preference persists per-section in `localStorage`.
- **Sitewide layout switcher** — pick from 10 distinct layouts (theme +
  homepage composition) from `/admin/layouts`. Preview any layout
  against your own content via `/?preview-layout=<id>` before
  committing.
- Blog index with category filtering, individual post pages, RSS feed
  (`/feed.xml`), `sitemap.xml`, and `robots.txt`.
- **Tuned blog typography** via the `@tailwindcss/typography` plugin
  with a custom theme that gives H2 sections a hairline border-bottom
  + 3em top-margin, steps H3/H4 down proportionally, and beefs up
  `---` thematic breaks for clean long-form scannability.
- **Hybrid SSG for blog posts** — posts published 24+ hours ago get
  pre-rendered as static HTML with per-post OG tags; newer posts fall
  through CloudFront&apos;s 403 handler to a smart 404 router that
  fetches the post live and renders it client-side. Per-post override
  in the editor (Auto / Force SSG / Force dynamic).
- **Series** — group related posts into ordered, navigable sequences.
  Public `/series` index and `/series/[slug]` landing pages; prev/next
  navigation banner on each post page; admin CRUD at `/admin/series`.
  Posts can carry an explicit part number or sort automatically by
  publish date.
- Admin UI under `/admin` for content management (profile, layouts,
  resume, posts, series, projects, publications, talks, skills, and
  an "About build" page that renders this architecture + monthly cost
  estimate) protected by Cognito sign-in. TOTP MFA is **required**.
  First sign-in triggers an in-browser TOTP enrolment flow (QR code +
  authenticator app) before the session is established.
- **Publications schema with descriptions** — title / venue / date /
  external URL plus an optional long-form abstract surfaced on the
  public Writing section.
- **"Clean formatting" button** in the post editor that runs a shared
  `cleanPostBody()` helper to strip editor-noise escapes (`\~`, `\_`,
  `\=`, `\.`), normalise `***` thematic breaks to `---`, and remove a
  leading duplicate-title H1. Idempotent. Disabled when there is
  nothing to clean.
- **Structured resume editor** with a PDF seed flow that bootstraps
  initial values from an uploaded resume PDF.
- **Profile editor** — hero, about body, social links, and photo upload
  via S3 presigned URLs (no Lambda body bloat).
- **Auto-rebuild on admin writes** — every successful write triggers a
  GitHub Actions `workflow_dispatch` (PAT stored in SSM Parameter Store)
  so the static export and SSG slugs refresh within ~5 minutes.
- **Daily scheduled rebuild** — the deploy workflow also runs once
  daily so posts crossing the 24-hour SSG-eligibility threshold get
  statically migrated even without an admin write.
- Slug auto-generation with collision handling and manual override.
- Markdown editor with sanitised preview (DOMPurify) and an optional
  **WYSIWYG mode** (MDX Editor / Lexical) with smart paste from Gmail,
  Word, and Google Docs (HTML → GFM Markdown via Turndown).
- Dark and light themes with system-preference detection and a manual
  toggle.
- Simple SVG monogram favicon (`app/icon.svg`) — replace with your own.
- Responsive layout from 320 px up.
- WCAG 2.1 AA posture validated with axe-core component tests and
  Lighthouse CI.
- Cache invalidation triggered automatically on publish/unpublish.

### Security posture

OWASP Top 10 (2021) hardening shipped end-to-end on this stack — see
[`SECURITY.md`](./SECURITY.md) for the full per-category audit. Key
defenses worth calling out here:

- **A05** — CloudFront `ResponseHeadersPolicy` adds HSTS (1 year +
  preload), `Content-Security-Policy`, `Permissions-Policy`,
  `X-Content-Type-Options`, `X-Frame-Options: DENY`, and
  `Referrer-Policy: strict-origin-when-cross-origin` to every
  response. CSP locks `script-src` to googletagmanager.com,
  `style-src` to fonts.googleapis.com, `connect-src` to same-origin +
  Cognito + GA, `frame-ancestors 'none'`, and `upgrade-insecure-requests`.
- **A06** — `npm audit` clean (0 vulnerabilities at last run).
  Stays clean via `package.json#overrides` for transitive deps that
  upstream is slow to patch (e.g. `js-cookie` pinned to v3 to clear
  a high-severity CVE inherited via `amazon-cognito-identity-js`).
- **A07** — Cognito enforces TOTP MFA (`Mfa.REQUIRED`, no SMS
  fallback), 12+ character password policy across 4 character
  classes, user-existence error suppression, refresh tokens bounded
  at 7 days.
- **A09** — CloudFront access logs land in a dedicated S3 bucket
  (90-day retention, BUCKET_OWNER_PREFERRED) and a CloudWatch alarm
  on `4xxErrorRate >= 5%` (10-minute sustained) emails the operator
  via an SNS topic.

## Architecture

```mermaid
flowchart LR
  user([User browser])
  gh[GitHub Actions<br/>deploy.yml<br/>push · daily cron · dispatch]
  dev([Maintainer])

  subgraph aws[AWS account]
    direction LR

    subgraph edge[Edge - global]
      cf[CloudFront<br/>apex + www<br/>URL rewriter + HSTS<br/>TLS 1.2_2021, HTTP/2 + HTTP/3]
      r53[Route 53<br/>hosted zone]
      acm[ACM cert<br/>us-east-1]
    end

    subgraph storage[Storage - regional]
      sitebkt[(S3 SiteBucket<br/>static export<br/>OAC only)]
      assetbkt[(S3 AssetBucket<br/>media<br/>OAC only)]
      ddb[(DynamoDB<br/>single-table<br/>PITR + DeletionProtection)]
    end

    subgraph api[API - regional]
      apigw[API Gateway<br/>HTTP API + throttle]
      authz[JWT Authorizer]
      cog[Cognito User Pool<br/>TOTP MFA required]
      readfn[Lambda<br/>ReadHandler]
      writefn[Lambda<br/>WriteHandler]
      ssm[(SSM Parameter Store<br/>distribution id + GitHub PAT)]
    end

    subgraph cicd[CI/CD]
      oidc[GitHub OIDC<br/>provider]
      role[IAM Deploy Role<br/>least privilege]
      cfn[CloudFormation<br/>via CDK]
    end
  end

  user -->|HTTPS| cf
  r53 -.alias.-> cf
  acm -.attached.-> cf

  cf -->|default| sitebkt
  cf -->|/api/*<br/>forwards Authorization| apigw
  cf -->|/assets/*| assetbkt

  apigw --> authz
  authz -.validates JWT.-> cog
  apigw --> readfn
  apigw --> writefn

  readfn --> ddb
  writefn --> ddb
  writefn --> assetbkt
  writefn -->|CreateInvalidation| cf
  writefn -.reads dist id + PAT.-> ssm
  writefn -->|workflow_dispatch| gh

  dev -.sign-in.-> cog

  gh -->|OIDC token| oidc
  oidc --> role
  role --> cfn
  cfn -.provisions.-> aws
```

### Network and data flow

**Public reads.** Browsers resolve the apex domain to the CloudFront
distribution via Route 53. CloudFront terminates TLS (minimum
1.2_2021), routes by path (`/` → S3 site bucket; `/assets/*` → S3 asset
bucket; `/api/*` → API Gateway), and applies a security-headers policy
(HSTS, Frame-Options DENY, Referrer-Policy, X-Content-Type-Options) on
every static response. Both S3 buckets are private and reachable only
through CloudFront's Origin Access Control.

**Admin writes.** The admin UI signs in against the Cognito User Pool
with username and password. Cognito issues short-lived ID and access
tokens. The browser attaches the access token as
`Authorization: Bearer …` on every write request. CloudFront forwards
that header to API Gateway, which validates it via the JWT authorizer
and dispatches to the `WriteHandler` Lambda.

**Cache invalidation.** When the `WriteHandler` mutates published
content it issues a targeted `CreateInvalidation` against the
CloudFront distribution. The distribution ID lives in SSM Parameter
Store (written by the frontend stack at deploy time, read by the Lambda
at cold start) so the API stack does not need a circular dependency on
the frontend stack.

**Auto-rebuild on admin writes.** After a successful write the Lambda
also POSTs to GitHub&apos;s `workflow_dispatch` API to trigger
`deploy.yml`. The PAT is stored as an SSM SecureString
(`/<namePrefix>/github-pat`) — see
[INSTALL.md § Auto-rebuild](./INSTALL.md#auto-rebuild-on-admin-write-optional)
for the one-time setup. Combined with the hybrid SSG rule this means
a freshly-published post is visible immediately via the client-side
fallback path and gets statically promoted on the next CI run (~5
minutes later, or sooner if the post was already 24 h+ old).

**Deployment.** A push to `main`, a daily 06:17 UTC cron, or a
`workflow_dispatch` (manual or admin-write trigger) all kick off
GitHub Actions, which exchanges its workload-identity token for
short-lived AWS credentials via the OIDC provider and an IAM deploy
role. The role has just the permissions needed to run `cdk deploy`
against the storage / api / frontend stacks (not the cicd stack
itself), sync the static export to S3, and invalidate CloudFront.

## Repository layout

| Path | What lives there |
| --- | --- |
| `app/` | Next.js App Router pages (public site + admin UI) |
| `app/blog/` | Post detail pages with series nav banner |
| `app/series/` | Public series index (`/series`) and landing pages (`/series/[slug]`) |
| `app/admin/series/` | Admin series list, new, and edit pages |
| `components/` | React components shared across pages |
| `components/sections/series-highlight.tsx` | Homepage series highlight section |
| `src/lib/` | Shared TypeScript libraries (API client, auth, validators, **`site-config.ts`** for personalisation) |
| `src/handlers/` | Lambda handlers for the Content API |
| `src/__tests__/` | Vitest unit + property-based tests |
| `infra/lib/` | AWS CDK stacks — including `site-config.ts` for deploy-time customisation |
| `infra/test/` | CDK assertion tests (Jest) |
| `scripts/` | One-off developer scripts (admin-user bootstrap, placeholder image generator) |
| `.github/workflows/` | CI (lint/test/synth on PR) and Deploy (push to main) workflows |

## Local development

```sh
# One-time
npm ci
npm ci --prefix infra

# Day to day
npm run dev          # Next.js dev server on http://localhost:3000
npm run lint         # ESLint (zero warnings allowed)
npm run type-check   # TypeScript across both the Next.js and Lambda projects
npm run test         # Vitest unit + property + a11y tests
npm test --prefix infra   # CDK assertion tests
npm run next:build   # Static export to ./out
npm run cdk:synth    # Synthesise CloudFormation templates under ./infra/cdk.out
```

For local CDK synth without AWS credentials set
`SITE_USE_DUMMY_HOSTED_ZONE=1` to bypass the real `HostedZone.fromLookup`
call. Production deploys must NOT set this — the dummy zone fails
CloudFormation validation, which is the desired behaviour.

The admin UI at `/admin` requires `NEXT_PUBLIC_COGNITO_USER_POOL_ID` and
`NEXT_PUBLIC_COGNITO_CLIENT_ID` set to point at a real Cognito pool. For
local dev that means either deploying the api stack first or stubbing
the values with a sandbox user pool.

## Customization

Two files contain everything a fork needs to change. The full
checklist (with every field documented) lives in
[`INSTALL.md`](./INSTALL.md#step-1--fork-checklist) — what follows is
an overview.

### CDK context — `infra/cdk.json`

| Context key | What it controls |
| --- | --- |
| `apexDomain` | Apex domain on the ACM cert, CloudFront aliases, Route 53 record, CORS allow-origins |
| `namePrefix` | Lowercase prefix for every named AWS resource (DynamoDB table, asset-bucket prefix, Cognito pool, deploy role, etc.) |
| `displayName` | Human-readable label embedded in CFN stack descriptions and the RSS channel title |
| `gitHubRepo` | `owner/repo` slug — locks the OIDC trust policy. **Required**; synth fails when missing or invalid. |

The S3 asset bucket name is automatically suffixed with
`-<account>-<region>` so it is globally unique per AWS account.

### Site content — `src/lib/site-config.ts`

| Constant | What it controls |
| --- | --- |
| `SITE_OWNER.name` | Hero h1, About lead, footer copyright, default page titles, `<img alt>` |
| `SITE_OWNER.tagline` | Hero tagline, page-title suffix |
| `SITE_OWNER.role` | About first paragraph, page descriptions |
| `SITE_BRAND.short` / `long` | Page-title template and RSS channel title |
| `SITE_BRAND.description` / `homepageDescription` / `blogDescription` / `rssDescription` | `<meta name="description">` for layout, homepage, blog, and RSS |
| `SITE_PROFILES.github` / `linkedin` | About-section profile links |

The longer prose blocks (Hero summary, About body) live in
[`components/sections/hero.tsx`](./components/sections/hero.tsx) and
[`components/sections/about.tsx`](./components/sections/about.tsx) —
edit those two files to match your bio.

## Deployment

The full step-by-step deploy procedure lives in
**[`INSTALL.md`](./INSTALL.md)**. At a glance:

1. Customise `infra/cdk.json` and `src/lib/site-config.ts`.
2. `AWS_REGION=us-east-1 npx cdk bootstrap aws://<account-id>/us-east-1`
3. Provision the Route 53 hosted zone (skip if Route 53 registered
   the domain) and wait for NS propagation.
4. `cd infra && AWS_REGION=us-east-1 npx cdk deploy <NamePrefix>CicdStack`
   — brings up all four stacks via CDK dependency tracking.
5. Set the `AWS_DEPLOY_ROLE_ARN` GitHub secret + `SITE_DOMAIN` /
   `NAME_PREFIX` GitHub variables.
6. `git push origin main` — GitHub Actions takes over from here.
7. Bootstrap the admin user with
   [`scripts/setup-admin-user.sh`](./scripts/setup-admin-user.sh).

[`INSTALL.md`](./INSTALL.md) has the full procedure, post-deploy
verification commands, troubleshooting, and a teardown section.

## GitHub Actions deploy workflow

[`deploy.yml`](./.github/workflows/deploy.yml) runs on three triggers:

- **`push` to `main`** — normal code-change deploys.
- **`workflow_dispatch`** — manual reruns, plus the **auto-rebuild
  trigger** fired by `WriteHandler` after every successful admin write
  (see [INSTALL.md § Auto-rebuild](./INSTALL.md#auto-rebuild-on-admin-write-optional)
  for the PAT setup).
- **Daily `schedule` at 06:17 UTC** — guarantees that posts crossing
  the 24-hour SSG-eligibility threshold get statically promoted even
  without an admin write.

On each run it:

1. Checks out the repo, installs deps with `npm ci`.
2. Runs `npm run test` (gate; failure halts deploy).
3. Runs `npm run type-check`.
4. Configures AWS credentials via OIDC.
5. Phase 1: `cdk deploy StorageStack ApiStack FrontendStack`.
6. Reads CFN outputs (site bucket, dist ID, Cognito pool + client).
7. Phase 2: `next build` with the resolved env vars. The build calls
   the deployed Content API from `generateStaticParams`, enumerates
   the SSG-eligible blog slugs (per
   [`src/lib/post-ssg-eligibility.ts`](./src/lib/post-ssg-eligibility.ts)),
   and emits per-post HTML for each.
8. `aws s3 sync out/ s3://<bucket>/ --delete`.
9. `aws cloudfront create-invalidation --paths "/*"`.

`<NamePrefix>CicdStack` is intentionally **excluded** from the
`cdk deploy` call. The role this workflow runs under is defined
in that stack; a faulty change to its trust policy would lock CI out
of the account. Operators apply CicdStack updates manually with admin
credentials, exactly as on day zero — see
[`INSTALL.md`](./INSTALL.md#step-4--deploy-nameprefixcicdstack).

The `concurrency` block ensures only one deploy runs at a time
(in-flight deploys finish cleanly instead of being cancelled when the
next trigger fires).

### Required GitHub secrets

| Secret | Purpose |
| --- | --- |
| `AWS_DEPLOY_ROLE_ARN` | ARN of the IAM role provisioned by `<NamePrefix>CicdStack`; assumed by Actions via OIDC |

### Required GitHub variables

| Variable | Purpose | Default |
| --- | --- | --- |
| `SITE_DOMAIN` | Canonical apex domain — baked into `NEXT_PUBLIC_SITE_URL` | `example.com` |
| `NAME_PREFIX` | Stack name prefix used to find CFN stacks | `example` |
| `AWS_REGION` | Region the deploy targets | `us-east-1` |

## Cost estimation

The architecture is fully on-demand and is deliberately sized so that
a personal-portfolio traffic level stays almost entirely inside AWS
free tiers. Numbers below assume roughly 10,000 page views per month,
~100 admin operations, and ~50 published posts. Prices vary by region
and change over time — treat these as order-of-magnitude guidance as of
mid-2025.

> The same table is rendered live inside the admin at
> [`/admin/about-build`](./app/admin/about-build/) alongside the
> architecture diagram, so the operator can sanity-check the numbers
> at any time without leaving the app.

| Service | Estimated cost (USD/mo) | Notes |
| --- | --- | --- |
| Route 53 | $0.50 | $0.50 flat per hosted zone; DNS queries negligible |
| CloudFront | ~$0 | Always-free tier: 1 TB egress + 10 M requests/mo; a personal portfolio uses <1% of that |
| CloudFront Functions | ~$0 | Free tier 2 M invocations/mo; the URL rewriter runs at viewer-request on every hit but stays well under the cap |
| Lambda | ~$0 | Always-free tier: 1 M requests + 400,000 GB-s/mo; CloudFront caching means only cache-miss API calls reach Lambda |
| API Gateway HTTP API | ~$0.01 | $1.00 per million calls; ~10k–20k actual calls/mo |
| DynamoDB on-demand | ~$0.01 | Entire dataset <5 MB; PITR costs $0.20/GB-mo = fraction of a cent |
| S3 (2 buckets) | ~$0.02 | ~20–50 MB site export + ~100–500 MB assets at $0.023/GB |
| Cognito | Free | Always-free up to 10,000 MAU; this workload is 1 MAU |
| ACM | Free | Public certificate issued and renewed automatically |
| SSM Parameter Store | Free | Two standard parameters (distribution id + GitHub PAT) |
| CloudWatch Logs | ~$0.01 | $0.50/GB ingested; Lambda at low traffic emits a few MB/mo |
| **Recurring total** | **~$0.55 – $0.70 / month** | Dominated by the Route 53 hosted zone |
| **One-time / yearly** | varies by registrar | `.us` ~$5/yr; `.io`/`.dev` $30–60/yr |

### Why it stays cheap

CloudFront caches static pages and assets for up to 24 hours.
Actual CloudFront origin fetches (the only events that trigger Lambda
or DynamoDB) are therefore proportional to the number of unique paths
requested after each cache TTL window — not to raw page-view count.
At 10,000 page views/month the likely Lambda invocation count is
5,000–20,000, well under the 1 M free-tier limit.

### Scaling

At 10× traffic (~100,000 page views/month) all services remain inside
their free tiers — CloudFront egress would still be well under 1 TB.

The tier boundary that matters is CloudFront: once monthly egress
exceeds 1 TB the marginal rate is $0.0085/GB, so 2 TB/month would add
~$8.50. That requires roughly 10 million visitors per month — the
kind of traffic where server costs are the least of your concerns.

## Performance budgets

A Lighthouse CI check runs against the static export on every pull
request via [`.github/workflows/lighthouse.yml`](./.github/workflows/lighthouse.yml).
Thresholds in [`lighthouserc.json`](./lighthouserc.json):

| Category | Budget |
| --- | --- |
| Performance | ≥ 90 desktop |
| Accessibility | ≥ 95 |
| Best Practices | ≥ 90 |
| SEO | ≥ 95 |

The workflow is informational (`continue-on-error: true` plus `:warn`
assertions) until the budgets are calibrated against real production
numbers, at which point the assertions flip to `error` and the workflow
becomes a required check.

## Security

Vulnerability disclosure policy and threat-model exposure analysis live
in [`SECURITY.md`](./SECURITY.md). Day-to-day security posture:

- HTTPS-only edge: CloudFront enforces TLS 1.2_2021 minimum and supports
  HTTP/2 + HTTP/3.
- Security headers via CloudFront `ResponseHeadersPolicy`: HSTS (1y +
  preload + includeSubDomains), `X-Content-Type-Options: nosniff`,
  `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`.
- Both S3 buckets have all public-access blocks enabled and are
  reachable only through CloudFront's Origin Access Control. The
  asset bucket policy combines the OAC allow with an explicit
  `aws:SecureTransport=false` deny in a single resource (so the deny
  cannot be silently overwritten by a competing bucket policy).
- API Gateway HTTP API has per-route default throttling (50 RPS
  sustained, 100 burst). Every write route requires a valid Cognito
  JWT.
- Cognito enforces a strong password policy (12+ chars, upper / lower
  / digit / symbol), TOTP MFA **required** (`Mfa.REQUIRED` — no SMS
  fallback), self-registration disabled, user-existence error
  suppression enabled, refresh-token validity bounded at 7 days, ID +
  access tokens at 1 hour. First sign-in triggers an in-browser TOTP
  enrolment flow so the admin user never needs console access to enrol.
- IAM uses least-privilege scoping: the GitHub Actions deploy role is
  limited to specific verbs on specific resource ARNs and includes an
  explicit Deny on every CloudFormation write verb against the
  storage stack (so the DynamoDB table and asset bucket cannot be
  dropped or replaced by a faulty CI run).
- DynamoDB has point-in-time recovery + deletion protection enabled.
- The Lambda WriteHandler has `cloudfront:CreateInvalidation` scoped
  to the account-wide CloudFront resource, so unpublish flushes the
  edge cache within seconds (instead of waiting out the maxTtl).
- Markdown rendered in the admin preview and on the public site is
  sanitised with DOMPurify.
- The Lambda JSON parser caps request bodies at 1 MiB (with a
  pre-decode raw-string check to bound memory pressure during parse).
- No long-lived AWS access keys exist anywhere in the repo or in
  GitHub. Actions uses short-lived credentials obtained via OIDC.
- The CICD stack is excluded from CI deploys, so a faulty role
  change cannot lock CI out of the account.
- The codebase is linted, type-checked, and exercised by 392+ unit
  and property tests on every commit.

## Testing

- 392 unit and property tests across 36 files covering the lib layer,
  Lambda handlers, and React components.
- 79 CDK assertion tests across 5 stack suites.
- 11 fast-check property tests covering slug generation, the RSS
  feed, theme switching, post-write semantics, the AI section,
  publications, and talks.
- axe-core a11y component tests for `Hero`, `Nav`, `ThemeToggle`, and
  `PostCard`.
- Lighthouse CI as an informational gate (see
  [Performance budgets](#performance-budgets)).

## Contributing

The repo is primarily a personal portfolio, but the architecture is
intended to be forkable. PRs that improve the shared infrastructure
(CDK constructs, security posture, Lambda handlers, accessibility
fixes) are welcome. PRs that change the personal content rendered by
the maintainer's deploy probably are not.

## License

This project is released under the [MIT License](./LICENSE).
