# INSTALL — Deploy guide

End-to-end procedure to deploy this codebase to your own AWS account
under your own apex domain. Reading time ≈ 10 minutes; total deploy
time ≈ 30–45 minutes (CloudFront's first deploy is the long pole).

## Table of contents

- [Prerequisites](#prerequisites)
- [Step 1 — Fork checklist](#step-1--fork-checklist)
- [Step 2 — Bootstrap CDK](#step-2--bootstrap-cdk)
- [Step 3 — Provision the Route 53 hosted zone](#step-3--provision-the-route-53-hosted-zone)
- [Step 4 — Deploy `<NamePrefix>CicdStack`](#step-4--deploy-nameprefixcicdstack)
- [Step 5 — Wire GitHub Actions](#step-5--wire-github-actions)
- [Step 6 — Push to main](#step-6--push-to-main)
- [Post-deploy verification](#post-deploy-verification)
- [Admin user setup](#admin-user-setup)
- [Tearing it down](#tearing-it-down)
- [Day-zero summary (TL;DR)](#day-zero-summary-tldr)
- [Troubleshooting](#troubleshooting)

---

## Prerequisites

- An AWS account with admin-equivalent credentials available locally
  (export `AWS_PROFILE=<your-profile>` or set `AWS_ACCESS_KEY_ID` etc.).
- A registered domain that you can point at AWS name servers.
- A GitHub repository (this fork).
- Locally installed: `node` 20+, `npm` 10+, `aws` CLI v2,
  optionally the GitHub CLI (`gh`).
- The repo cloned and dependencies installed:

  ```sh
  npm ci
  npm ci --prefix infra
  ```

CloudFront's ACM cert must live in `us-east-1`, so all CDK commands
target that region regardless of where the rest of your AWS work
happens.

---

## Step 1 — Fork checklist

Before you run any `cdk deploy`, customise three files. The repository
is structured so a single fork edits **two** files for personalisation
(plus `LICENSE`/`SECURITY.md`/`CONTRIBUTING.md` if you want to update
attribution).

### 1a. CDK context — `infra/cdk.json`

Edit the `context` block in [`infra/cdk.json`](./infra/cdk.json):

```json
{
  "context": {
    "apexDomain": "<your-domain>",
    "namePrefix": "<your-prefix>",
    "displayName": "<your-display-name>",
    "gitHubRepo": "<your-github-owner>/<your-repo>",
    "alarmEmail": "<you@example.com>"
  }
}
```

| Key | What it controls | Notes |
| --- | --- | --- |
| `apexDomain` | ACM cert, CloudFront aliases, Route 53 record, CORS allow-origins | e.g. `example.com` |
| `namePrefix` | Prefix for every named AWS resource (DynamoDB table, asset bucket prefix, Cognito pool, deploy role, etc.) | lowercase, 3-32 chars, e.g. `example` |
| `displayName` | Human-readable label in CFN stack descriptions, RSS channel | e.g. `example.com` |
| `gitHubRepo` | `owner/repo` slug — locks the OIDC trust policy to a single repo + main branch | **required**; synth fails when missing or invalid |
| `alarmEmail` | Email address that receives CloudWatch alarm notifications (currently just the 4xx-rate alarm; future alarms will share the topic) | Optional; omit to provision the SNS topic with no subscribers. AWS sends a one-time SUBSCRIBE confirmation email on first deploy — confirm within 3 days. |

The S3 asset bucket name is automatically suffixed with
`-<account>-<region>` so it is globally unique per AWS account — no
need to set a bucket name yourself.

### 1b. Site content — `src/lib/site-config.ts`

Edit [`src/lib/site-config.ts`](./src/lib/site-config.ts) to update
the personalised copy that appears on every page:

| Constant | Where it shows up |
| --- | --- |
| `SITE_OWNER.name` | Hero h1, About lead, footer copyright, default page titles, `<img alt>` |
| `SITE_OWNER.tagline` | Hero tagline, page-title suffix |
| `SITE_OWNER.role` | About first paragraph, page descriptions |
| `SITE_BRAND.short` | Page-title template (`%s | <short>`) |
| `SITE_BRAND.long` | RSS channel title |
| `SITE_BRAND.description` / `homepageDescription` / `blogDescription` / `rssDescription` | `<meta name="description">` for layout, homepage, blog, and RSS |
| `SITE_PROFILES.github` / `linkedin` | About-section profile links |

The longer prose blocks (Hero summary paragraph, About body
paragraph) live in
[`components/sections/hero.tsx`](./components/sections/hero.tsx) and
[`components/sections/about.tsx`](./components/sections/about.tsx)
respectively — edit those two files to match your bio.

### 1c. Attribution and policy files (optional but recommended)

| File | What to change |
| --- | --- |
| [`LICENSE`](./LICENSE) | Year and copyright holder |
| [`SECURITY.md`](./SECURITY.md) | The `https://github.com/<owner>/<repo>/...` advisory link |
| [`CONTRIBUTING.md`](./CONTRIBUTING.md) | Project-owner wording |

### 1d. Verify the customisation

Run a synth to confirm the context is wired up correctly:

```sh
SITE_USE_DUMMY_HOSTED_ZONE=1 npm run cdk:synth
```

Synth should succeed. If `gitHubRepo` is missing or invalid, you will
see a hard error referring to audit S-14 — that's the intentional
guard against accidentally trusting the wrong GitHub repo.

---

## Step 2 — Bootstrap CDK

CDK bootstrap provisions the staging S3 bucket, ECR repository, and
IAM roles CDK uses to deploy CloudFormation stacks. Run once per
account/region:

```sh
AWS_REGION=us-east-1 npx cdk bootstrap aws://<account-id>/us-east-1
```

**Verify** the bootstrap stack came up:

```sh
aws cloudformation describe-stacks \
  --stack-name CDKToolkit \
  --region us-east-1 \
  --query "Stacks[0].StackStatus" \
  --output text
```

Expect `CREATE_COMPLETE`. If you see `ROLLBACK_COMPLETE` or any
`FAILED` status, inspect events with `describe-stack-events` and
delete + retry.

---

## Step 3 — Provision the Route 53 hosted zone

If your domain is registered through Route 53, the public hosted zone
was auto-created during registration — **skip to step 4**. Otherwise:

### 3a. Create the zone

```sh
aws route53 create-hosted-zone \
  --name <your-domain> \
  --caller-reference "$(date +%s)"
```

The response includes four name servers in
`HostedZone.NameServers` / `DelegationSet.NameServers`.

### 3b. Update your registrar

Log into your domain registrar (Namecheap, GoDaddy, Cloudflare
Registrar, etc.) and replace the existing NS records with the four
AWS name servers from step 3a.

### 3c. WAIT for NS propagation

Verify before continuing — ACM certificate validation in step 4
will silently hang for up to 60 minutes if NS records haven't
propagated:

```sh
dig +short NS <your-domain>
```

This should return exactly the four AWS name servers from anywhere on
the public internet. **Do not proceed until it does.** Propagation
typically takes 5–60 minutes after updating registrar records.

If `dig` returns the old name servers or nothing, wait and retry.
Common causes:
- Registrar UI hasn't pushed the change yet (check the registrar's
  audit log for "NS records updated").
- Local DNS resolver is caching the old answer; try a different
  resolver: `dig @1.1.1.1 +short NS <your-domain>`.

---

## Step 4 — Deploy `<NamePrefix>CicdStack`

The CI/CD stack provisions the GitHub OIDC identity provider and the
IAM deploy role. It must be deployed once by a human before GitHub
Actions can take over.

```sh
cd infra
AWS_REGION=us-east-1 npx cdk deploy <NamePrefix>CicdStack \
  --require-approval never
```

(For example, with `namePrefix=example`, the stack name is `ExampleCicdStack`.)

`<NamePrefix>CicdStack` depends on the storage, api, and frontend
stacks via `addDependency`, so this single command brings up **all
four stacks** in dependency order:

1. `<NamePrefix>StorageStack` (≈ 30 seconds — DynamoDB + S3)
2. `<NamePrefix>ApiStack` (≈ 2 minutes — Cognito + Lambdas + API Gateway)
3. `<NamePrefix>FrontendStack` (≈ 20–30 minutes — ACM validation +
   CloudFront initial deploy)
4. `<NamePrefix>CicdStack` (≈ 30 seconds — IAM role + OIDC provider)

The CloudFront step is the long pole. It is normal for the deploy to
sit at `CREATE_IN_PROGRESS` on the SiteDistribution resource for 15+
minutes — that is CloudFront propagating to all edge POPs.

**Read the deploy role ARN from outputs:**

```sh
aws cloudformation describe-stacks \
  --stack-name <NamePrefix>CicdStack \
  --region us-east-1 \
  --query "Stacks[0].Outputs[?OutputKey=='GitHubDeployRoleArn'].OutputValue" \
  --output text
```

Save this ARN — you will paste it into GitHub in step 5.

---

## Step 5 — Wire GitHub Actions

### 5a. Add the deploy-role secret

Add the deploy role ARN from step 4 to the repo's secrets:

**Web UI:** repo → Settings → Secrets and variables → Actions →
New repository secret. Name `AWS_DEPLOY_ROLE_ARN`, value is the role
ARN from step 4.

**`gh` CLI:**

```sh
gh secret set AWS_DEPLOY_ROLE_ARN \
  --body "arn:aws:iam::<account>:role/<namePrefix>-github-deploy-role"
```

### 5b. Set the deploy-workflow variables

The `Deploy` workflow looks up two repo variables to bake the right
values into the static export. Set them under repo Settings → Secrets
and variables → Actions → Variables:

| Variable | Value |
| --- | --- |
| `SITE_DOMAIN` | Your apex domain (matches `apexDomain` from step 1) |
| `NAME_PREFIX` | Your name prefix (matches `namePrefix` from step 1) |

Optionally:

| Variable | Default | Notes |
| --- | --- | --- |
| `AWS_REGION` | `us-east-1` | Override only if you have a strong reason — CloudFront's ACM cert must live in `us-east-1` regardless |

With `gh`:

```sh
gh variable set SITE_DOMAIN  --body "<your-domain>"
gh variable set NAME_PREFIX  --body "<your-prefix>"
```

The defaults baked into [`.github/workflows/deploy.yml`](./.github/workflows/deploy.yml)
are `example.com` / `example` / `us-east-1`, so forks **must** set
`SITE_DOMAIN` and `NAME_PREFIX` to their own values before the first
deploy will succeed.

---

## Step 6 — Push to main

If this is a freshly forked repo and you have not yet pushed:

```sh
git remote add origin git@github.com:<owner>/<repo>.git
git push -u origin main
```

The `Deploy` workflow runs in two phases on every push:

1. **Phase 1 — infra deploy.**
   `cdk deploy --all StorageStack ApiStack FrontendStack` (the cicd
   stack is intentionally excluded so a faulty role change can't lock
   CI out of the account).
2. **Phase 2 — content deploy.**
   Reads CFN outputs to resolve the Cognito IDs, site bucket, and
   distribution ID; runs `next build` with the resolved env vars
   baked in; then `s3 sync out/ s3://<site-bucket>/ --delete`; then a
   CloudFront invalidation for `/*`.

The workflow gates on `npm run test` and `npm run type-check`.
Either failure halts the deploy and leaves the previously deployed
site untouched.

Watch progress on the Actions tab. Expect ~5 minutes for the second
and subsequent deploys; the first deploy may be longer because the
CloudFront distribution from step 4 may still be propagating when
the workflow's `s3 sync` runs.

---

## Post-deploy verification

| What to check | Command |
| --- | --- |
| All four stacks `CREATE_COMPLETE` | `aws cloudformation list-stacks --query "StackSummaries[?contains(StackName,'<NamePrefix>')&&StackStatus=='CREATE_COMPLETE'].StackName"` |
| DNS resolves to CloudFront | `dig +short <your-domain>` returns CloudFront IPs |
| HTTPS responds | `curl -I https://<your-domain>` returns `HTTP/2 200` |
| HSTS header present | The same curl shows `strict-transport-security: max-age=31536000; includeSubDomains; preload` |
| `/feed.xml` valid XML | `curl -s https://<your-domain>/feed.xml | head -5` shows `<?xml version="1.0"?>` |
| `/sitemap.xml` valid XML | `curl -s https://<your-domain>/sitemap.xml | head -5` |
| Admin login page loads | Browse to `https://<your-domain>/admin/login/` |
| Public API responds | `curl https://<your-domain>/api/posts` returns valid JSON `{ items: [], pagination: { ... } }` |
| Series API responds | `curl https://<your-domain>/api/series` returns valid JSON `[]` |

---

## Admin user setup

Cognito self-registration is disabled, so the only way to create the
first admin user is the bundled bootstrap script. Run from a workstation
with admin AWS credentials:

```sh
SITE_ADMIN_USERNAME=admin \
SITE_ADMIN_EMAIL=admin@example.com \
./scripts/setup-admin-user.sh
```

The script prompts for the password interactively (so it does not
land in shell history). The Cognito password policy requires 12+
characters with upper, lower, digit, and symbol classes.

### Enrol TOTP MFA

TOTP MFA is **required** (`Mfa.REQUIRED` in the Cognito User Pool).
The first sign-in after account creation triggers an in-browser
enrolment flow: the login page detects the `MFA_SETUP` challenge,
presents a QR code and secret key, and prompts for a verification
code from the authenticator app before establishing the session.
No AWS console access is needed.

1. Browse to `https://<your-domain>/admin/login/`.
2. Sign in with the username and password set by
   `scripts/setup-admin-user.sh`.
3. The page transitions to the TOTP setup screen. Scan the QR code
   with Authy, 1Password, Google Authenticator, or any standard TOTP
   app.
4. Enter the 6-digit code to complete enrolment. Subsequent sign-ins
   go directly to the TOTP challenge screen (no re-enrolment needed).

---

## Auto-rebuild on admin write (optional)

The Content API and the static export run on different cadences:
the API serves DynamoDB live, while the static export (blog post
pages, series pages, RSS) is regenerated only on `git push` to `main`.
Without anything else in the loop, a post created via the admin
exists in DynamoDB immediately but doesn't get a real `/blog/<slug>/`
static file until the next deploy.

The site already falls back to client-side rendering for missing
static files (the smart `app/not-found.tsx`), so users see new posts
right away — but search engines won't index them until the static
file exists (HTTP 200 + canonical metadata, not the 404 fallback).

To close that gap, the WriteHandler can fire a GitHub Actions
`workflow_dispatch` on the deploy workflow after every successful
admin write.  Within ~5 minutes the static export catches up and the
new content is indexable.

### 1. Generate a fine-grained PAT in GitHub

GitHub → **Settings** → **Developer settings** → **Personal access
tokens** → **Fine-grained tokens** → **Generate new token**.

| Field | Value |
| --- | --- |
| Token name | `<your-site> — admin auto-rebuild` (any label works) |
| Expiration | 90 or 180 days — set a calendar reminder to rotate |
| Resource owner | Your GitHub user/org that owns the fork |
| Repository access | **Only select repositories** → pick your fork |
| Repository permissions | **Actions: Read and write** (all others stay "No access") |

Click **Generate token** and copy the `github_pat_…` string — it's
shown once.

### 2. Store the PAT in SSM SecureString

```sh
aws ssm put-parameter \
  --name /<your-name-prefix>/github-pat \
  --type SecureString \
  --value 'github_pat_THE_TOKEN_YOU_JUST_COPIED' \
  --region us-east-1
```

The parameter path uses your `namePrefix` (so with `namePrefix=example`
the path is `/example/github-pat`).  The CDK already grants the
WriteHandler `ssm:GetParameter` on this exact ARN — no IAM changes
needed.

### 3. Verify

1. Sign in to `/admin` and edit any record (a post, the profile,
   anything).
2. Watch the **Actions** tab of your GitHub repo — a new `Deploy`
   run should appear within a few seconds, triggered by
   `workflow_dispatch`.
3. After the run finishes (~5 min), the static export has caught up
   and `curl -s https://<your-domain>/blog/<new-slug>/` returns HTTP
   200 with the post's HTML.

### Rotation

When the PAT is about to expire, generate a new one and re-run the
`aws ssm put-parameter` command (without `--type` — the existing
parameter's type is already SecureString).  The WriteHandler caches
the value for 5 minutes per warm container, so the new PAT is
effective within 5 minutes of the update.

### Disabling

Either delete the SSM parameter (`aws ssm delete-parameter --name
/<your-name-prefix>/github-pat`) or unset the
`REBUILD_PAT_SSM_PARAM_NAME` env var on the lambda.  The trigger
silently no-ops when the PAT can't be read.

---

## Tearing it down

`RemovalPolicy.RETAIN` and DynamoDB deletion-protection mean the
storage layer survives a `cdk destroy`. To fully tear down:

1. Sign in to the AWS console with admin credentials.
2. Empty the asset bucket and the site bucket (S3 console → bucket →
   "Empty"). `cdk destroy` refuses to delete non-empty buckets.
3. Disable DynamoDB deletion protection:
   ```sh
   aws dynamodb update-table \
     --table-name <namePrefix>-content \
     --no-deletion-protection-enabled \
     --region us-east-1
   ```
4. Destroy the stacks:
   ```sh
   cd infra
   AWS_REGION=us-east-1 npx cdk destroy --all --force
   ```
5. Delete the Cognito user pool from the console (it is
   `RemovalPolicy.RETAIN`).
6. Delete the Route 53 hosted zone if you no longer need it (and the
   GitHub OIDC provider in IAM if no other repo uses it).

---

## Day-zero summary (TL;DR)

For experienced operators who just want the command list:

```sh
# 1. Fork checklist
$EDITOR infra/cdk.json src/lib/site-config.ts

# 2. Bootstrap
AWS_REGION=us-east-1 npx cdk bootstrap aws://<account-id>/us-east-1

# 3. Hosted zone (skip if Route 53 registered the domain)
aws route53 create-hosted-zone --name <your-domain> --caller-reference "$(date +%s)"
# update registrar NS records, then:
dig +short NS <your-domain>   # wait until this returns the AWS NS

# 4. Deploy CicdStack (brings up all four stacks)
cd infra
AWS_REGION=us-east-1 npx cdk deploy <NamePrefix>CicdStack --require-approval never

# 5. Wire GitHub
ROLE_ARN=$(aws cloudformation describe-stacks \
  --stack-name <NamePrefix>CicdStack --region us-east-1 \
  --query "Stacks[0].Outputs[?OutputKey=='GitHubDeployRoleArn'].OutputValue" --output text)
gh secret set AWS_DEPLOY_ROLE_ARN --body "$ROLE_ARN"
gh variable set SITE_DOMAIN --body "<your-domain>"
gh variable set NAME_PREFIX --body "<your-prefix>"

# 6. Push (kicks off the GitHub Actions deploy)
git remote add origin git@github.com:<owner>/<repo>.git
git push -u origin main

# 7. After ~5 min (and CloudFront propagation), bootstrap the admin user
SITE_ADMIN_USERNAME=admin SITE_ADMIN_EMAIL=admin@example.com \
  ./scripts/setup-admin-user.sh
```

---

## Troubleshooting

### `cdk deploy` hangs at `CREATE_IN_PROGRESS` on `SiteCertificate`
ACM DNS validation can't complete because the registrar hasn't
delegated to Route 53 yet. Confirm `dig +short NS <your-domain>`
returns the AWS name servers, then wait — the certificate validates
once propagation completes (up to 60 minutes).

### `cdk deploy` hangs at `CREATE_IN_PROGRESS` on `SiteDistribution`
This is normal. CloudFront takes 15–25 minutes to propagate a new
distribution to all edge POPs. The deploy completes when propagation
finishes — no action required.

### `BucketAlreadyExists` on first deploy
The S3 bucket name embeds your account ID and region for global
uniqueness, so this should be rare. If you do see it, another
installation in your account collided. Choose a different
`namePrefix` in `infra/cdk.json` and redeploy.

### GitHub Actions deploy fails with `AccessDenied`
Almost always `AWS_DEPLOY_ROLE_ARN` is missing/wrong, or `gitHubRepo`
in `infra/cdk.json` doesn't match the repo the workflow is running
in. Verify both. The OIDC trust policy locks to
`repo:<owner>/<repo>:ref:refs/heads/main` exactly.

### Admin sign-in returns `Invalid username or password.`
Per Requirement 9.3 the form deliberately shows the same generic
error for every failure (wrong username, wrong password, MFA
challenge, missing config). Most common causes for a fresh deploy:
1. `NEXT_PUBLIC_COGNITO_USER_POOL_ID` / `NEXT_PUBLIC_COGNITO_CLIENT_ID`
   weren't baked in at build time. Check the GitHub Actions deploy
   log under the "Resolve stack outputs" step — both values must be
   non-empty there.
2. The user wasn't created — re-run `scripts/setup-admin-user.sh`.
3. The deploy ran before CloudFront finished propagating. Wait 15
   minutes and retry.

### CDK synth fails with `gitHubRepo` is required
The CicdStack synth-time guard (audit S-14) refused to construct
the deploy role because no `gitHubRepo` was provided. Either set it
in `infra/cdk.json` or pass `-c gitHubRepo=owner/repo` on the
command line.

### Where do I find logs?
- GitHub Actions: repo → Actions tab → workflow run.
- CloudFormation events: AWS console → CloudFormation → stack →
  Events tab, or `aws cloudformation describe-stack-events`.
- Lambda logs: AWS console → CloudWatch Logs → Log groups
  `/aws/lambda/<NamePrefix>ApiStack-ReadHandler*` /
  `/aws/lambda/<NamePrefix>ApiStack-WriteHandler*`.
- API Gateway access logs: not enabled by default (see audit S-8 in
  `SECURITY.md`); add `AccessLogSettings` on the HTTP API stage if
  you need them.
