import * as cdk from 'aws-cdk-lib';
import { Aws } from 'aws-cdk-lib';
import { IFunction } from 'aws-cdk-lib/aws-lambda';
import { IBucket } from 'aws-cdk-lib/aws-s3';
import {
  Effect,
  OpenIdConnectPrincipal,
  OpenIdConnectProvider,
  PolicyDocument,
  PolicyStatement,
  Role,
} from 'aws-cdk-lib/aws-iam';
import { Construct } from 'constructs';

import type { SiteConfig } from './site-config';

/**
 * Props for {@link CicdStack}.
 *
 * `gitHubRepo` is the `owner/repo` slug used in the trust-policy `sub`
 * condition.  When not present in `siteConfig`, synth FAILS.  An earlier
 * version of this stack had a silent fallback that caused forks to
 * provision a deploy role trusting the wrong repo (audit S-14 / M-4).
 */
export interface CicdStackProps extends cdk.StackProps {
  readonly siteConfig: SiteConfig;

  /** S3 bucket holding the Next.js static export (from FrontendStack). */
  readonly siteBucket: IBucket;

  /** CloudFront distribution ID (from FrontendStack). */
  readonly distributionId: string;

  /** Lambda ReadHandler (from ApiStack). */
  readonly readFn: IFunction;

  /** Lambda WriteHandler (from ApiStack). */
  readonly writeFn: IFunction;
}

/**
 * `CicdStack` provisions the GitHub-Actions OIDC deploy identity.
 *
 *   - `OpenIdConnectProvider` for `https://token.actions.githubusercontent.com`
 *     with audience `sts.amazonaws.com`.
 *   - `Role` named `<namePrefix>-github-deploy-role` whose trust policy
 *     restricts the `sub` claim to `repo:<owner>/<repo>:ref:refs/heads/main`.
 *   - Least-privilege inline policies covering the resources the
 *     `.github/workflows/deploy.yml` workflow actually touches: site-bucket
 *     writes, CloudFront invalidations, CloudFormation stack updates on the
 *     `<NamePrefixCfn>*Stack` family (with an explicit Deny on UpdateStack
 *     and DeleteStack against the storage stack), Lambda code updates on
 *     the read/write handlers, and the CDK bootstrap reads.
 *
 * Day-zero deployment note (chicken-and-egg)
 * ------------------------------------------
 * This stack creates the role that GitHub Actions assumes.  The role
 * itself must therefore be deployed BEFORE GitHub Actions can deploy
 * anything — including this stack.  The first deployment of the cicd
 * stack MUST be performed manually by an operator using human admin
 * credentials.
 *
 * After that initial bootstrap, the `.github/workflows/deploy.yml`
 * workflow excludes the cicd stack from the `cdk deploy --all` it runs on
 * push to `main` (audit B-8 — preventing the role from self-mutating into
 * a state where CI loses access).  Operators apply changes to this stack
 * manually, with admin credentials, exactly as on day zero.
 *
 * Requirements: 11.5, 11.6
 */
export class CicdStack extends cdk.Stack {
  /** ARN of the GitHub Actions deploy role.  Exposed as a CFN output. */
  public readonly deployRoleArn: string;

  constructor(scope: Construct, id: string, props: CicdStackProps) {
    super(scope, id, props);

    const { siteConfig } = props;
    const { namePrefix, gitHubRepo, displayName } = siteConfig;

    // ------------------------------------------------------------------------
    // gitHubRepo MUST be provided.  Audit S-14 / M-4: an earlier silent
    // fallback made forks silently trust the wrong repo.  Better to fail
    // synth loudly than to ship a broken role.
    // ------------------------------------------------------------------------
    if (!gitHubRepo || !/^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/.test(gitHubRepo)) {
      throw new Error(
        '`gitHubRepo` is required for CicdStack (audit S-14). Pass it via ' +
          'CDK context: `cdk deploy <Prefix>CicdStack -c gitHubRepo=owner/repo` ' +
          'or set the `gitHubRepo` key in `infra/cdk.json` context.',
      );
    }

    // ------------------------------------------------------------------------
    // OIDC provider for GitHub Actions.
    //
    // Audit B-2 — single-thumbprint config breaks the moment GitHub
    // rotates its leaf certificate.  AWS now performs library-managed
    // validation when the issuer is a well-known cloud provider, but we
    // still pass both currently-published GitHub thumbprints as a defense
    // in depth.
    // ------------------------------------------------------------------------
    const githubOidcProvider = new OpenIdConnectProvider(this, 'GitHubOidcProvider', {
      url: 'https://token.actions.githubusercontent.com',
      clientIds: ['sts.amazonaws.com'],
      thumbprints: [
        '6938fd4d98bab03faadb97b34396831e3780aea1',
        '1c58a3a8518e8759bf075b76b750d4f2df264fcd',
      ],
    });

    // ------------------------------------------------------------------------
    // Trust policy — restrict to a single repo + branch via the `sub`
    // claim.  GitHub's OIDC tokens carry `sub: repo:<owner>/<repo>:ref:
    // refs/heads/<branch>`; we pin to `main`.
    // ------------------------------------------------------------------------
    const trustConditions = {
      StringEquals: {
        'token.actions.githubusercontent.com:aud': 'sts.amazonaws.com',
        'token.actions.githubusercontent.com:sub': `repo:${gitHubRepo}:ref:refs/heads/main`,
      },
    };

    // The CFN stack-name prefix used by all stacks in this app.  Stack
    // names are PascalCase so we capitalise the first letter of namePrefix
    // here (e.g. `example` → `Example`).
    const stackNamePrefix =
      namePrefix.charAt(0).toUpperCase() + namePrefix.slice(1);
    const allStacksGlob = `${stackNamePrefix}*Stack/*`;
    const storageStackArn = `arn:${Aws.PARTITION}:cloudformation:${this.region}:${this.account}:stack/${stackNamePrefix}StorageStack/*`;

    // ------------------------------------------------------------------------
    // Inline least-privilege policy.
    //
    // Each statement is scoped to the smallest viable resource set.  The
    // policy intentionally mirrors the steps performed by the
    // `.github/workflows/deploy.yml` workflow.
    //
    // Audit S-2 (storage-stack write protection)
    // ------------------------------------------
    // The previous policy permitted every CFN write verb on the entire
    // `<Prefix>*Stack/*` family, with only `DeleteStack` denied on the
    // storage stack.  An attacker (or buggy commit) could `UpdateStack` /
    // `ExecuteChangeSet` against the storage stack and replace the
    // DynamoDB table or asset bucket — RETAIN doesn't help if the
    // template authored by the attacker simply renames the resources.
    //
    // The replacement uses TWO statements:
    //   1. Allow CFN write verbs on EVERY `<Prefix>*Stack/*` EXCEPT the
    //      storage stack (`NotResource` style).
    //   2. Allow only DESCRIBE/READ verbs on the storage stack.
    // Plus an explicit Deny on every CFN write verb against the storage
    // stack — Deny wins, so even a future grant can't override it.
    // ------------------------------------------------------------------------
    const deployPolicy = new PolicyDocument({
      statements: [
        // ---- 1. Site-bucket write access (aws s3 sync out/ s3://<bucket>/) -
        new PolicyStatement({
          sid: 'SiteBucketRead',
          effect: Effect.ALLOW,
          actions: ['s3:ListBucket', 's3:GetBucketLocation'],
          resources: [props.siteBucket.bucketArn],
        }),
        new PolicyStatement({
          sid: 'SiteBucketWrite',
          effect: Effect.ALLOW,
          actions: ['s3:PutObject', 's3:DeleteObject', 's3:GetObject'],
          resources: [props.siteBucket.arnForObjects('*')],
        }),

        // ---- 2. CloudFront cache invalidation -----------------------------
        new PolicyStatement({
          sid: 'CloudFrontInvalidation',
          effect: Effect.ALLOW,
          actions: ['cloudfront:CreateInvalidation', 'cloudfront:GetInvalidation'],
          resources: [
            `arn:${Aws.PARTITION}:cloudfront::${Aws.ACCOUNT_ID}:distribution/${props.distributionId}`,
          ],
        }),

        // ---- 3a. CloudFormation reads on the entire <Prefix>* family ------
        new PolicyStatement({
          sid: 'CloudFormationReadsOnFamily',
          effect: Effect.ALLOW,
          actions: [
            'cloudformation:DescribeStacks',
            'cloudformation:DescribeStackEvents',
            'cloudformation:DescribeStackResources',
            'cloudformation:DescribeStackResource',
            'cloudformation:GetTemplate',
            'cloudformation:GetTemplateSummary',
            'cloudformation:ListStackResources',
            'cloudformation:DescribeChangeSet',
          ],
          resources: [
            `arn:${Aws.PARTITION}:cloudformation:${this.region}:${this.account}:stack/${allStacksGlob}`,
          ],
        }),

        // ---- 3b. CloudFormation writes — EXCLUDE the storage stack --------
        // Allow on every <Prefix>* stack...
        new PolicyStatement({
          sid: 'CloudFormationWritesOnNonStorage',
          effect: Effect.ALLOW,
          actions: [
            'cloudformation:CreateStack',
            'cloudformation:UpdateStack',
            'cloudformation:CreateChangeSet',
            'cloudformation:DeleteChangeSet',
            'cloudformation:ExecuteChangeSet',
            'cloudformation:RollbackStack',
            'cloudformation:ContinueUpdateRollback',
            'cloudformation:SignalResource',
          ],
          resources: [
            `arn:${Aws.PARTITION}:cloudformation:${this.region}:${this.account}:stack/${allStacksGlob}`,
          ],
        }),
        // ...and explicitly Deny those same writes against the storage
        // stack.  IAM evaluates Deny statements globally before Allow, so
        // this overrides the broader allow above.
        new PolicyStatement({
          sid: 'DenyStorageStackWrites',
          effect: Effect.DENY,
          actions: [
            'cloudformation:CreateStack',
            'cloudformation:UpdateStack',
            'cloudformation:DeleteStack',
            'cloudformation:CreateChangeSet',
            'cloudformation:ExecuteChangeSet',
            'cloudformation:RollbackStack',
            'cloudformation:ContinueUpdateRollback',
          ],
          resources: [storageStackArn],
        }),
        // CDK CLI also performs a few resource-scoped-`*` reads on
        // bootstrap and listing.  Read-only verbs only.
        new PolicyStatement({
          sid: 'CloudFormationReadOnlyAccount',
          effect: Effect.ALLOW,
          actions: [
            'cloudformation:DescribeStacks',
            'cloudformation:ListStacks',
            'cloudformation:GetTemplate',
            'cloudformation:GetTemplateSummary',
            'cloudformation:ValidateTemplate',
          ],
          resources: ['*'],
        }),

        // ---- 4. Lambda code updates on the Read & Write handlers ----------
        new PolicyStatement({
          sid: 'LambdaUpdateCode',
          effect: Effect.ALLOW,
          actions: ['lambda:UpdateFunctionCode', 'lambda:UpdateFunctionConfiguration'],
          resources: [props.readFn.functionArn, props.writeFn.functionArn],
        }),

        // ---- 5. CDK bootstrap support -------------------------------------
        new PolicyStatement({
          sid: 'CdkBootstrapSsm',
          effect: Effect.ALLOW,
          actions: ['ssm:GetParameter', 'ssm:GetParameters'],
          resources: [
            `arn:${Aws.PARTITION}:ssm:${this.region}:${this.account}:parameter/cdk-bootstrap/*`,
          ],
        }),
        new PolicyStatement({
          sid: 'CdkAssumeBootstrapRoles',
          effect: Effect.ALLOW,
          actions: ['sts:AssumeRole'],
          resources: [
            `arn:${Aws.PARTITION}:iam::${this.account}:role/cdk-*`,
          ],
        }),
        new PolicyStatement({
          sid: 'CdkPassExecutionRole',
          effect: Effect.ALLOW,
          actions: ['iam:PassRole'],
          resources: [
            `arn:${Aws.PARTITION}:iam::${this.account}:role/cdk-*`,
          ],
        }),
      ],
    });

    // ------------------------------------------------------------------------
    // The deploy role itself.
    //
    // `roleName` is fixed to `<namePrefix>-github-deploy-role` so the
    // GitHub Actions workflow can reference it as a stable ARN without
    // importing a CFN output at workflow-edit time.
    // ------------------------------------------------------------------------
    const deployRole = new Role(this, 'GitHubDeployRole', {
      roleName: `${namePrefix}-github-deploy-role`,
      assumedBy: new OpenIdConnectPrincipal(githubOidcProvider, trustConditions),
      description:
        `${displayName} GitHub Actions deploy role - assumable only by the ` +
        `${gitHubRepo} main branch via OIDC.`,
      inlinePolicies: {
        DeployPolicy: deployPolicy,
      },
      maxSessionDuration: cdk.Duration.hours(1),
    });

    this.deployRoleArn = deployRole.roleArn;

    // ------------------------------------------------------------------------
    // CFN output — surfaced as `GitHubDeployRoleArn` so the operator can
    // copy it into the GitHub repo's `AWS_DEPLOY_ROLE_ARN` secret after
    // the day-zero deployment.
    // ------------------------------------------------------------------------
    new cdk.CfnOutput(this, 'GitHubDeployRoleArn', {
      value: this.deployRoleArn,
      description: 'ARN of the GitHub Actions OIDC deploy role',
      exportName: `${namePrefix}-GitHubDeployRoleArn`,
    });
  }
}
