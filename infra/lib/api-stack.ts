import * as path from 'path';
import * as cdk from 'aws-cdk-lib';
import {
  Mfa,
  UserPool,
  UserPoolClient,
  UserPoolClientIdentityProvider,
} from 'aws-cdk-lib/aws-cognito';
import { Runtime } from 'aws-cdk-lib/aws-lambda';
import { NodejsFunction } from 'aws-cdk-lib/aws-lambda-nodejs';
import { IBucket } from 'aws-cdk-lib/aws-s3';
import { ITable } from 'aws-cdk-lib/aws-dynamodb';
import { Aws, Duration } from 'aws-cdk-lib';
import {
  CorsHttpMethod,
  HttpApi,
  HttpMethod,
  IHttpApi,
} from 'aws-cdk-lib/aws-apigatewayv2';
import { HttpJwtAuthorizer } from 'aws-cdk-lib/aws-apigatewayv2-authorizers';
import { HttpLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import { Effect, PolicyStatement } from 'aws-cdk-lib/aws-iam';
import { Construct } from 'constructs';

import type { SiteConfig } from './site-config';
import { distributionIdSsmParamName } from './ssm-params';

/**
 * Props for {@link ApiStack}.
 *
 * Note (audit finding 4.13): the previous version of this interface required
 * a `distributionId: string` prop so the WriteHandler could be configured
 * with the live CloudFront distribution ID.  Because FrontendStack depends
 * on ApiStack (it imports the HTTP API as the `/api/*` origin), passing the
 * ID directly creates a cycle: Storage → Api → Frontend → Api.  We broke
 * that cycle by having FrontendStack publish the ID to a fixed SSM parameter
 * (see `lib/frontend-stack.ts`) and having the WriteHandler read it once
 * per cold start (see `src/lib/invalidation.ts`).
 */
export interface ApiStackProps extends cdk.StackProps {
  readonly siteConfig: SiteConfig;
  /** DynamoDB single-table from StorageStack. */
  readonly table: ITable;
  /** S3 asset bucket from StorageStack. */
  readonly assetBucket: IBucket;
}

/**
 * ApiStack provisions the API layer:
 *   - Cognito User Pool `<namePrefix>-admin-pool`
 *   - Cognito User Pool Client `<namePrefix>-admin-client`
 *   - Lambda ReadHandler + WriteHandler
 *   - API Gateway v2 HTTP API + routes
 *
 * Requirements: 11.2, 11.4, 11.6, 11.7, 11.8, 9.1, 9.2, 15.6
 */
export class ApiStack extends cdk.Stack {
  /** The Cognito User Pool used to authenticate the admin user. */
  public readonly userPool: UserPool;

  /** The Cognito User Pool Client used by the Admin UI (browser-based, no secret). */
  public readonly appClient: UserPoolClient;

  /** Lambda function handling all public GET requests (no auth required). */
  public readonly readFn: NodejsFunction;

  /** Lambda function handling all mutating requests (Cognito JWT required). */
  public readonly writeFn: NodejsFunction;

  /** The invoke URL of the HTTP API. */
  public readonly apiUrl: string;

  /** The HTTP API construct itself — exposed so FrontendStack can wire it as the `/api/*` origin. */
  public readonly httpApi: IHttpApi;

  constructor(scope: Construct, id: string, props: ApiStackProps) {
    super(scope, id, props);

    const { siteConfig } = props;
    const { namePrefix, apexDomain, wwwDomain } = siteConfig;
    const ssmParamName = distributionIdSsmParamName(namePrefix);

    // SSM SecureString parameter name for the GitHub PAT used by
    // `src/lib/rebuild-trigger.ts`.  The parameter is NOT created by
    // CDK — the operator populates it with a fine-grained PAT after
    // the stack deploys.  Until then, the rebuild trigger silently
    // no-ops on every write.  See README "Auto-rebuild on admin write".
    const githubPatSsmParamName = `/${namePrefix}/github-pat`;

    // -------------------------------------------------------------------------
    // Cognito User Pool: <namePrefix>-admin-pool
    //
    // Single admin user — self-registration is disabled.
    // SRP (Secure Remote Password) is the only supported auth flow.
    //
    // MFA strategy — Mfa.REQUIRED with TOTP only.
    // The Admin UI login form handles both the TOTP_REQUIRED challenge
    // (returning users) and the MFA_SETUP challenge (first sign-in), so
    // REQUIRED is safe to enforce here.
    //
    // Requirements: 11.4, 9.1, 9.2
    // -------------------------------------------------------------------------
    this.userPool = new UserPool(this, 'AdminPool', {
      userPoolName: `${namePrefix}-admin-pool`,
      selfSignUpEnabled: false,
      signInAliases: {
        username: true,
        email: true,
      },
      mfa: Mfa.REQUIRED,
      mfaSecondFactor: {
        otp: true,
        sms: false,
      },
      passwordPolicy: {
        minLength: 12,
        requireLowercase: true,
        requireUppercase: true,
        requireDigits: true,
        requireSymbols: true,
      },
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });

    // -------------------------------------------------------------------------
    // Cognito User Pool Client: <namePrefix>-admin-client
    //
    // Browser-based client — no client secret (cannot be kept secret in a
    // SPA).  USER_SRP_AUTH only.  Token validity:
    //   - ID token:      1 hour
    //   - Access token:  1 hour
    //   - Refresh token: 7 days
    //
    // Audit Fix 5: refresh token validity reduced from 30 days → 7 days
    // because the Admin UI persists tokens in localStorage; a shorter
    // window bounds the blast radius of an XSS or device compromise.
    //
    // Requirements: 9.1, 9.2
    // -------------------------------------------------------------------------
    this.appClient = this.userPool.addClient('AdminClient', {
      userPoolClientName: `${namePrefix}-admin-client`,
      generateSecret: false,
      authFlows: {
        userSrp: true,
        userPassword: false,
        adminUserPassword: false,
        custom: false,
      },
      supportedIdentityProviders: [UserPoolClientIdentityProvider.COGNITO],
      idTokenValidity: Duration.hours(1),
      accessTokenValidity: Duration.hours(1),
      refreshTokenValidity: Duration.days(7),
      // Audit S-16: explicitly opt in to user-existence error suppression
      // so a wrong username and a wrong password produce identical Cognito
      // error responses.  The CDK 2.x default already enables this, but
      // pinning it explicitly makes the intent visible to future readers.
      preventUserExistenceErrors: true,
    });

    new cdk.CfnOutput(this, 'UserPoolId', {
      value: this.userPool.userPoolId,
      description: 'Cognito User Pool ID',
      exportName: `${namePrefix}-UserPoolId`,
    });

    new cdk.CfnOutput(this, 'UserPoolClientId', {
      value: this.appClient.userPoolClientId,
      description: 'Cognito User Pool Client ID',
      exportName: `${namePrefix}-UserPoolClientId`,
    });

    // -------------------------------------------------------------------------
    // Lambda ReadHandler — no authentication required for public GETs.
    // reservedConcurrentExecutions: 100 caps fan-out (Requirement 15.6).
    // -------------------------------------------------------------------------
    this.readFn = new NodejsFunction(this, 'ReadHandler', {
      entry: path.join(__dirname, '../../src/handlers/read.ts'),
      projectRoot: path.resolve(__dirname, '../..'),
      depsLockFilePath: path.resolve(__dirname, '../../package-lock.json'),
      runtime: Runtime.NODEJS_24_X,
      handler: 'handler',
      reservedConcurrentExecutions: 100,
      environment: {
        TABLE_NAME: props.table.tableName,
      },
      bundling: {
        minify: true,
        sourceMap: true,
        externalModules: ['@aws-sdk/*'],
      },
    });

    props.table.grantReadData(this.readFn);

    // -------------------------------------------------------------------------
    // Lambda WriteHandler — JWT required (validated by API Gateway authorizer).
    //
    // env.CLOUDFRONT_DISTRIBUTION_ID_SSM_PARAM is the parameter NAME (not
    // value) that FrontendStack publishes the live distribution ID to.
    // The Lambda reads it once per cold start and caches the value (see
    // `src/lib/invalidation.ts`) — that's the cycle-breaker for
    // Api ↔ Frontend (audit finding 4.13).
    //
    // Requirements: 11.2, 11.6, 11.7, 15.6
    // -------------------------------------------------------------------------
    this.writeFn = new NodejsFunction(this, 'WriteHandler', {
      entry: path.join(__dirname, '../../src/handlers/write.ts'),
      projectRoot: path.resolve(__dirname, '../..'),
      depsLockFilePath: path.resolve(__dirname, '../../package-lock.json'),
      runtime: Runtime.NODEJS_24_X,
      handler: 'handler',
      reservedConcurrentExecutions: 100,
      // 10s timeout: the default 3s wasn't enough for cold starts that
      // include presigned-URL signing on top of DynamoDB transactWrites.
      timeout: Duration.seconds(10),
      environment: {
        TABLE_NAME: props.table.tableName,
        ASSET_BUCKET: props.assetBucket.bucketName,
        CLOUDFRONT_DISTRIBUTION_ID_SSM_PARAM: ssmParamName,
        // Auto-rebuild trigger (best-effort) — every successful admin
        // write fires a GitHub Actions `workflow_dispatch` on
        // `deploy.yml`, so static-export pages catch up to the API.
        // The PAT is read from SSM at runtime; if either env var
        // is empty or the SSM parameter is missing, the trigger
        // silently no-ops.  `gitHubRepo` is optional at the
        // site-config level (only CicdStack hard-requires it), so
        // we tolerate it being unset here too.
        REBUILD_GITHUB_REPO: siteConfig.gitHubRepo ?? '',
        REBUILD_PAT_SSM_PARAM_NAME: githubPatSsmParamName,
      },
      bundling: {
        minify: true,
        sourceMap: true,
        externalModules: ['@aws-sdk/*'],
      },
    });

    props.table.grantReadWriteData(this.writeFn);
    props.assetBucket.grantReadWrite(this.writeFn);

    // -------------------------------------------------------------------------
    // SSM read permission — distribution ID parameter (audit finding 4.13)
    // and the optional GitHub PAT used by the auto-rebuild trigger.
    // Scoped to those two parameter ARNs only.
    // -------------------------------------------------------------------------
    this.writeFn.addToRolePolicy(
      new PolicyStatement({
        effect: Effect.ALLOW,
        actions: ['ssm:GetParameter'],
        resources: [
          `arn:${Aws.PARTITION}:ssm:${Aws.REGION}:${Aws.ACCOUNT_ID}:parameter${ssmParamName}`,
          `arn:${Aws.PARTITION}:ssm:${Aws.REGION}:${Aws.ACCOUNT_ID}:parameter${githubPatSsmParamName}`,
        ],
      }),
    );

    // -------------------------------------------------------------------------
    // CloudFront invalidation permission (audit S-1)
    //
    // The WriteHandler issues `CreateInvalidation` against the live
    // CloudFront distribution on publish/unpublish/delete to ensure
    // edge caches purge stale content within seconds rather than waiting
    // out the maxTtl window.  Without this grant, every invalidation
    // call returns AccessDenied and the invalidator (which intentionally
    // swallows errors so a successful DynamoDB write isn't undone) silently
    // logs them — leaving unpublished posts publicly served from the cache
    // until the maxTtl expires.
    //
    // CloudFront ARNs are partition+account scoped but region-less.  We
    // can't scope to a single distribution ID at synth time without a
    // cross-stack reference back to FrontendStack (which would re-create
    // the cycle 4.13 already broke), so the resource is widened to all
    // distributions in this account.  An attacker who already gained
    // execution on the WriteHandler could invalidate any distribution in
    // the same account, but invalidations are idempotent and non-
    // destructive — the blast radius is the cost of a few extra origin
    // pulls.
    // -------------------------------------------------------------------------
    this.writeFn.addToRolePolicy(
      new PolicyStatement({
        sid: 'CloudFrontInvalidation',
        effect: Effect.ALLOW,
        actions: ['cloudfront:CreateInvalidation', 'cloudfront:GetInvalidation'],
        resources: [
          `arn:${Aws.PARTITION}:cloudfront::${Aws.ACCOUNT_ID}:distribution/*`,
        ],
      }),
    );

    // -------------------------------------------------------------------------
    // API Gateway v2 HTTP API
    //
    // CORS allow-origins are derived from `siteConfig.apexDomain` so a fork
    // automatically gets the right origin without editing this file.
    //
    // Audit S-3: per-route throttling caps the request rate (and burst)
    // any one route can absorb.  The values are set generously enough that
    // a normal admin session and reasonable public traffic stay well under
    // the cap, but a runaway script or malicious flood is bounded.
    //
    // Requirements: 11.2, 11.7, 11.8
    // -------------------------------------------------------------------------
    const api = new HttpApi(this, 'ContentApi', {
      apiName: `${namePrefix}-content-api`,
      description: `${siteConfig.displayName} Content API — read/write routes for portfolio content`,
      corsPreflight: {
        allowOrigins: [`https://${apexDomain}`, `https://${wwwDomain}`],
        allowMethods: [
          CorsHttpMethod.GET,
          CorsHttpMethod.POST,
          CorsHttpMethod.PUT,
          CorsHttpMethod.DELETE,
          CorsHttpMethod.OPTIONS,
        ],
        allowHeaders: ['Content-Type', 'Authorization'],
        maxAge: Duration.days(1),
      },
      // Audit S-3 — throttling guard.  HTTP API stages do not honour
      // `defaultRouteSettings` directly; the underlying CFN stage's
      // `defaultRouteSettings` is the right knob.  L2 escape hatch below.
    });

    // Audit S-3: configure default-route throttling on the auto-created
    // `$default` stage.  Use the L1 escape hatch because the L2 doesn't
    // surface stage-level throttle settings.  Limits chosen for a personal
    // portfolio: 50 RPS sustained, 100 burst.
    const defaultStage = api.defaultStage?.node.defaultChild as
      | cdk.aws_apigatewayv2.CfnStage
      | undefined;
    if (defaultStage) {
      defaultStage.addPropertyOverride('DefaultRouteSettings', {
        ThrottlingRateLimit: 50,
        ThrottlingBurstLimit: 100,
      });
    }

    const cognitoAuthorizer = new HttpJwtAuthorizer(
      'CognitoAuth',
      this.userPool.userPoolProviderUrl,
      {
        authorizerName: `${namePrefix}-cognito-authorizer`,
        jwtAudience: [this.appClient.userPoolClientId],
      },
    );

    const readIntegration = new HttpLambdaIntegration('ReadIntegration', this.readFn);
    const writeIntegration = new HttpLambdaIntegration('WriteIntegration', this.writeFn);

    // Read routes — public.
    api.addRoutes({ path: '/api/posts', methods: [HttpMethod.GET], integration: readIntegration });
    api.addRoutes({ path: '/api/posts/{slug}', methods: [HttpMethod.GET], integration: readIntegration });
    api.addRoutes({ path: '/api/projects', methods: [HttpMethod.GET], integration: readIntegration });
    api.addRoutes({ path: '/api/publications', methods: [HttpMethod.GET], integration: readIntegration });
    api.addRoutes({ path: '/api/talks', methods: [HttpMethod.GET], integration: readIntegration });
    api.addRoutes({ path: '/api/skills', methods: [HttpMethod.GET], integration: readIntegration });
    api.addRoutes({ path: '/api/series', methods: [HttpMethod.GET], integration: readIntegration });
    api.addRoutes({ path: '/api/series/{slug}', methods: [HttpMethod.GET], integration: readIntegration });
    api.addRoutes({ path: '/api/profile', methods: [HttpMethod.GET], integration: readIntegration });
    api.addRoutes({ path: '/api/resume', methods: [HttpMethod.GET], integration: readIntegration });

    // Admin read routes — JWT required.
    api.addRoutes({
      path: '/api/admin/posts',
      methods: [HttpMethod.GET],
      integration: readIntegration,
      authorizer: cognitoAuthorizer,
    });
    api.addRoutes({
      path: '/api/admin/series/{id}/posts',
      methods: [HttpMethod.GET],
      integration: readIntegration,
      authorizer: cognitoAuthorizer,
    });

    // Write routes — JWT required.
    api.addRoutes({ path: '/api/posts', methods: [HttpMethod.POST], integration: writeIntegration, authorizer: cognitoAuthorizer });
    api.addRoutes({ path: '/api/posts/{id}', methods: [HttpMethod.PUT, HttpMethod.DELETE], integration: writeIntegration, authorizer: cognitoAuthorizer });
    api.addRoutes({ path: '/api/projects', methods: [HttpMethod.POST], integration: writeIntegration, authorizer: cognitoAuthorizer });
    api.addRoutes({ path: '/api/projects/{id}', methods: [HttpMethod.PUT, HttpMethod.DELETE], integration: writeIntegration, authorizer: cognitoAuthorizer });
    api.addRoutes({ path: '/api/publications', methods: [HttpMethod.POST], integration: writeIntegration, authorizer: cognitoAuthorizer });
    api.addRoutes({ path: '/api/publications/{id}', methods: [HttpMethod.PUT, HttpMethod.DELETE], integration: writeIntegration, authorizer: cognitoAuthorizer });
    api.addRoutes({ path: '/api/talks', methods: [HttpMethod.POST], integration: writeIntegration, authorizer: cognitoAuthorizer });
    api.addRoutes({ path: '/api/talks/{id}', methods: [HttpMethod.PUT, HttpMethod.DELETE], integration: writeIntegration, authorizer: cognitoAuthorizer });
    api.addRoutes({ path: '/api/skills', methods: [HttpMethod.POST], integration: writeIntegration, authorizer: cognitoAuthorizer });
    api.addRoutes({ path: '/api/skills/{id}', methods: [HttpMethod.PUT, HttpMethod.DELETE], integration: writeIntegration, authorizer: cognitoAuthorizer });
    api.addRoutes({ path: '/api/series', methods: [HttpMethod.POST], integration: writeIntegration, authorizer: cognitoAuthorizer });
    api.addRoutes({ path: '/api/series/{id}', methods: [HttpMethod.PUT, HttpMethod.DELETE], integration: writeIntegration, authorizer: cognitoAuthorizer });
    api.addRoutes({ path: '/api/admin/profile', methods: [HttpMethod.PUT], integration: writeIntegration, authorizer: cognitoAuthorizer });
    api.addRoutes({ path: '/api/admin/resume', methods: [HttpMethod.PUT], integration: writeIntegration, authorizer: cognitoAuthorizer });
    api.addRoutes({ path: '/api/admin/uploads/presign', methods: [HttpMethod.POST], integration: writeIntegration, authorizer: cognitoAuthorizer });

    this.apiUrl = api.url ?? `https://${api.apiId}.execute-api.${this.region}.amazonaws.com/`;
    this.httpApi = api;

    new cdk.CfnOutput(this, 'ApiUrl', {
      value: this.apiUrl,
      description: 'API Gateway v2 HTTP API invoke URL',
      exportName: `${namePrefix}-ApiUrl`,
    });
  }
}
