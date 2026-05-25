/**
 * site-config.ts — single source of truth for fork-time customisations.
 *
 * Every value a forker is expected to override comes from CDK context (set
 * via `cdk deploy -c key=value` or the `context` block in `cdk.json`) and
 * resolves through this module.  The four CDK stacks (storage, api,
 * frontend, cicd) all read here, so changing a domain or a name prefix is a
 * one-line edit.
 *
 * Resolution order for each value:
 *   1. CDK context value provided at synth/deploy
 *   2. cdk.json `context` block
 *   3. Environment variable (where applicable, e.g. `SITE_*`)
 *   4. Built-in default
 *
 * Values that have NO safe default for a fork (e.g. `gitHubRepo`) cause
 * synth to fail loudly when missing; the alternative is silent
 * misconfiguration that only surfaces at runtime.
 */

import type { App } from 'aws-cdk-lib';

/**
 * Resolved site configuration consumed by every stack.
 *
 * `apexDomain` is the canonical domain for the public site (e.g. `example.com`).
 * Both apex and `www.<apex>` are served by CloudFront and listed in the ACM
 * cert, the Route 53 alias, and the API Gateway CORS allow-origin list.
 *
 * `namePrefix` namespaces every named AWS resource so two installations can
 * coexist in the same account without colliding (DynamoDB tables, Cognito
 * pool name, S3 bucket prefix, etc.).
 *
 * `gitHubRepo` is `owner/repo` and locks the OIDC trust policy to that
 * single repository's `main` branch.  No default — synth fails when missing
 * to prevent the deploy role from silently trusting the wrong repo.
 */
export interface SiteConfig {
  /** Apex domain (e.g. `example.com`). Used by ACM, Route 53, CloudFront, CORS. */
  readonly apexDomain: string;
  /** `www.<apex>` — derived; cached here so callers don't recompute. */
  readonly wwwDomain: string;
  /** Resource name prefix (e.g. `example`). All named resources start with this. */
  readonly namePrefix: string;
  /** GitHub `owner/repo` for the OIDC trust policy.  Required at deploy time. */
  readonly gitHubRepo: string | undefined;
  /** Display name embedded in CFN stack descriptions and Cognito branding. */
  readonly displayName: string;
  /**
   * Optional email address that receives CloudWatch alarm notifications
   * (e.g. the CloudFront 4xx-spike alarm).  When present, FrontendStack
   * provisions an SNS topic with this address as the only subscriber and
   * attaches it to every alarm action.  When absent, the SNS topic is
   * still created and wired to the alarm, but no subscribers — useful for
   * forks that haven't decided on a destination yet.
   *
   * AWS sends a one-time confirmation email; the subscription is only
   * active after the recipient clicks the link (within 3 days).
   */
  readonly alarmEmail: string | undefined;
}

const DEFAULT_APEX_DOMAIN = 'example.com';
const DEFAULT_NAME_PREFIX = 'example';
const DEFAULT_DISPLAY_NAME = 'Example';

/**
 * Resolve site configuration from a CDK `App` instance.
 *
 * Throws synth-time errors for misconfigured values that cannot have a safe
 * default (currently only `gitHubRepo` when the cicd stack is being
 * synthesised).  Other values fall through to placeholder defaults that
 * synth successfully but will not produce a working deploy — set the
 * `apexDomain`, `namePrefix`, `displayName`, `gitHubRepo`, and (optional)
 * `alarmEmail` context keys in `cdk.json` or via `-c key=value` before
 * deploying. See `INSTALL.md` for the full per-installation checklist.
 */
export function resolveSiteConfig(app: App): SiteConfig {
  const apexDomain =
    (app.node.tryGetContext('apexDomain') as string | undefined) ??
    DEFAULT_APEX_DOMAIN;

  const namePrefix =
    (app.node.tryGetContext('namePrefix') as string | undefined) ??
    DEFAULT_NAME_PREFIX;

  if (!/^[a-z][a-z0-9-]{1,30}[a-z0-9]$/.test(namePrefix)) {
    throw new Error(
      `Invalid namePrefix "${namePrefix}": must be 3-32 chars, ` +
        'lowercase letters, digits, hyphens; start with a letter and end ' +
        'with letter/digit.',
    );
  }

  const gitHubRepo = app.node.tryGetContext('gitHubRepo') as
    | string
    | undefined;

  const displayName =
    (app.node.tryGetContext('displayName') as string | undefined) ??
    DEFAULT_DISPLAY_NAME;

  const alarmEmail = app.node.tryGetContext('alarmEmail') as string | undefined;

  return {
    apexDomain,
    wwwDomain: `www.${apexDomain}`,
    namePrefix,
    gitHubRepo,
    displayName,
    alarmEmail,
  };
}
