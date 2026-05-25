#!/usr/bin/env node
import 'source-map-support/register';
import * as cdk from 'aws-cdk-lib';

import { ApiStack } from '../lib/api-stack';
import { CicdStack } from '../lib/cicd-stack';
import { FrontendStack } from '../lib/frontend-stack';
import { resolveSiteConfig } from '../lib/site-config';
import { StorageStack } from '../lib/storage-stack';

/**
 * CDK app entry point — wires the four stacks (Storage → Api → Frontend →
 * Cicd) in dependency order and configures explicit `addDependency` calls
 * so CloudFormation deploys them sequentially.
 *
 * Requirements: 11.5
 *
 * Configuration
 * -------------
 * Per-installation values (apex domain, name prefix, GitHub `owner/repo`)
 * live in `site-config.ts` and resolve from CDK context.  See the README
 * "Customization" section for the full set of context keys.
 *
 * Cross-stack circular-dependency note (audit finding 4.13)
 * ---------------------------------------------------------
 * The `WriteHandler` Lambda in ApiStack needs the CloudFront distribution
 * ID to issue cache invalidations.  FrontendStack depends on ApiStack
 * (for the `/api/*` HTTP origin), so FrontendStack cannot be the source
 * of that ID directly without creating a cycle.  We resolve it via SSM
 * Parameter Store: FrontendStack writes the live distribution ID, ApiStack
 * passes only the parameter name to the Lambda, the Lambda reads it once
 * per cold start.
 *
 * Asset bucket OAC cycle (audit finding 4.13 cont.)
 * -------------------------------------------------
 * FrontendStack imports the asset bucket by *name* (not by `IBucket`
 * instance) so its OAC bucket policy is owned by FrontendStack rather
 * than mutating StorageStack — avoiding a Storage → Frontend → Storage
 * cycle.  See `FrontendStackProps` doc for details.
 */
const app = new cdk.App();
const siteConfig = resolveSiteConfig(app);

// Stack-name prefix — capitalised first letter of namePrefix.  All four
// stacks share this prefix (`Example*Stack`, `Acme*Stack`, etc.) so the
// deploy role's IAM policy can use a single `<Prefix>*Stack/*` glob.
const stackNamePrefix =
  siteConfig.namePrefix.charAt(0).toUpperCase() + siteConfig.namePrefix.slice(1);

const env: cdk.Environment = {
  account: process.env.CDK_DEFAULT_ACCOUNT,
  region: process.env.CDK_DEFAULT_REGION ?? 'us-east-1',
};

// -----------------------------------------------------------------------------
// 1. StorageStack — DynamoDB + S3 asset bucket
// -----------------------------------------------------------------------------
const storageStack = new StorageStack(app, `${stackNamePrefix}StorageStack`, {
  env,
  siteConfig,
  description: `${siteConfig.displayName} — DynamoDB content table and S3 asset bucket`,
});

// -----------------------------------------------------------------------------
// 2. ApiStack — Cognito + Lambda + API Gateway
// -----------------------------------------------------------------------------
const apiStack = new ApiStack(app, `${stackNamePrefix}ApiStack`, {
  env,
  siteConfig,
  description: `${siteConfig.displayName} — Cognito, Lambda handlers, and API Gateway HTTP API`,
  table: storageStack.table,
  assetBucket: storageStack.assetBucket,
});

apiStack.addDependency(storageStack);

// -----------------------------------------------------------------------------
// 3. FrontendStack — CloudFront + S3 site bucket + ACM cert + Route 53 alias
// -----------------------------------------------------------------------------
const frontendStack = new FrontendStack(app, `${stackNamePrefix}FrontendStack`, {
  env,
  siteConfig,
  description: `${siteConfig.displayName} — CloudFront, S3 site bucket, ACM cert, Route 53 alias`,
  httpApi: apiStack.httpApi,
  assetBucketName: storageStack.assetBucket.bucketName,
});

frontendStack.addDependency(apiStack);

// -----------------------------------------------------------------------------
// 4. CicdStack — GitHub Actions OIDC deploy role
//
// This stack synthesises the IAM identity GitHub Actions assumes via OIDC.
// Day-zero deployment of this stack must be performed by a human operator
// using admin credentials (chicken-and-egg) — see the file header in
// `lib/cicd-stack.ts`.  After day zero, this stack is NOT updated by the
// `deploy.yml` workflow (audit B-8) — operators apply changes manually
// with admin creds to prevent the role from self-mutating into a state
// where CI loses access.
//
// The stack is only synthesised when `gitHubRepo` is set in CDK context;
// without it, `CicdStack`'s constructor throws (audit S-14 / M-4) so a
// fork that forgets to set the slug fails synth loudly.
// -----------------------------------------------------------------------------
if (siteConfig.gitHubRepo) {
  const cicdStack = new CicdStack(app, `${stackNamePrefix}CicdStack`, {
    env,
    siteConfig,
    description: `${siteConfig.displayName} — GitHub Actions OIDC deploy role with least-privilege CI/CD permissions`,
    siteBucket: frontendStack.siteBucket,
    distributionId: frontendStack.distributionId,
    readFn: apiStack.readFn,
    writeFn: apiStack.writeFn,
  });

  cicdStack.addDependency(frontendStack);
  cicdStack.addDependency(apiStack);
}

app.synth();
