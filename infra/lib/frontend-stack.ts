import * as path from 'path';
import * as cdk from 'aws-cdk-lib';
import { Aws, Duration, RemovalPolicy } from 'aws-cdk-lib';
import { IHttpApi } from 'aws-cdk-lib/aws-apigatewayv2';
import { DnsValidatedCertificate } from 'aws-cdk-lib/aws-certificatemanager';
import {
  AllowedMethods,
  CachePolicy,
  Distribution,
  Function as CloudFrontFunction,
  FunctionCode,
  FunctionEventType,
  HeadersFrameOption,
  HeadersReferrerPolicy,
  HttpVersion,
  OriginRequestPolicy,
  ResponseHeadersPolicy,
  SecurityPolicyProtocol,
  ViewerProtocolPolicy,
} from 'aws-cdk-lib/aws-cloudfront';
import { HttpOrigin, S3BucketOrigin } from 'aws-cdk-lib/aws-cloudfront-origins';
import {
  Alarm,
  ComparisonOperator,
  TreatMissingData,
} from 'aws-cdk-lib/aws-cloudwatch';
import { SnsAction } from 'aws-cdk-lib/aws-cloudwatch-actions';
import {
  AnyPrincipal,
  Effect,
  PolicyStatement,
  ServicePrincipal,
} from 'aws-cdk-lib/aws-iam';
import {
  ARecord,
  HostedZone,
  IHostedZone,
  RecordTarget,
} from 'aws-cdk-lib/aws-route53';
import { CloudFrontTarget } from 'aws-cdk-lib/aws-route53-targets';
import {
  BlockPublicAccess,
  Bucket,
  BucketEncryption,
  CfnBucketPolicy,
  IBucket,
  ObjectOwnership,
} from 'aws-cdk-lib/aws-s3';
import { Topic } from 'aws-cdk-lib/aws-sns';
import { EmailSubscription } from 'aws-cdk-lib/aws-sns-subscriptions';
import { StringParameter } from 'aws-cdk-lib/aws-ssm';
import { Construct } from 'constructs';

import type { SiteConfig } from './site-config';
import { distributionIdSsmParamName } from './ssm-params';

/**
 * Props for {@link FrontendStack}.
 *
 * The asset bucket is passed by *name* (not as `IBucket`) to avoid the
 * cross-stack circular dependency that would otherwise arise from
 * `S3BucketOrigin.withOriginAccessControl` mutating StorageStack's bucket
 * policy with a reference to the CloudFront distribution that lives in
 * *this* stack.
 */
export interface FrontendStackProps extends cdk.StackProps {
  readonly siteConfig: SiteConfig;
  /** The HTTP API created by ApiStack — used as the `/api/*` origin. */
  readonly httpApi: IHttpApi;
  /** Asset bucket name (not the `IBucket` — see file header comment). */
  readonly assetBucketName: string;
  /**
   * Optional pre-resolved hosted zone.  When omitted, the stack performs a
   * `HostedZone.fromLookup` keyed by `siteConfig.apexDomain`.  Provide an
   * explicit zone in tests to avoid the lookup.
   */
  readonly hostedZone?: IHostedZone;
}

/**
 * FrontendStack provisions the public-facing edge:
 *   - Private S3 bucket for the Next.js static export (OAC access only)
 *   - ACM TLS certificate in us-east-1 covering `<apex>` and `www.<apex>`
 *   - CloudFront `Distribution` with three behaviors:
 *       * default → S3 site bucket + URL-rewriter CloudFront Function
 *       * /api/*   → API Gateway HTTP API (no caching, all methods)
 *       * /assets/* → S3 asset bucket from StorageStack
 *   - Route 53 A alias record for the apex pointing at the distribution
 *
 * Requirements: 11.1, 11.9, 11.10, 11.12, 15.1
 */
export class FrontendStack extends cdk.Stack {
  /** The CloudFront distribution ID — exported for use in the CI/CD pipeline. */
  public readonly distributionId: string;

  /** The CloudFront distribution domain name. */
  public readonly distributionDomainName: string;

  /** The private S3 bucket holding the Next.js static export. */
  public readonly siteBucket: IBucket;

  constructor(scope: Construct, id: string, props: FrontendStackProps) {
    super(scope, id, props);

    const { siteConfig } = props;
    const { namePrefix, apexDomain, wwwDomain } = siteConfig;
    const ssmParamName = distributionIdSsmParamName(namePrefix);

    // -------------------------------------------------------------------------
    // Hosted zone — required for the ACM DNS validation record and the
    // final A alias record.  `SITE_USE_DUMMY_HOSTED_ZONE=1` falls back to a
    // dummy zone reference for `cdk synth` without AWS credentials.
    // -------------------------------------------------------------------------
    const dummyZoneOptIn =
      process.env.SITE_USE_DUMMY_HOSTED_ZONE === '1' ||
      this.node.tryGetContext('useDummyHostedZone') === true;

    const hostedZone =
      props.hostedZone ??
      (dummyZoneOptIn
        ? HostedZone.fromHostedZoneAttributes(this, 'HostedZone', {
            hostedZoneId: 'Z0000000000000000DUMMY',
            zoneName: apexDomain,
          })
        : HostedZone.fromLookup(this, 'HostedZone', {
            domainName: apexDomain,
          }));

    // -------------------------------------------------------------------------
    // Asset bucket — re-import by name (cross-stack OAC cycle workaround).
    // The OAC grant + TLS-only deny lives in `AssetBucketCloudFrontPolicy`
    // below; both statements are owned by this stack so they don't fight
    // over the bucket policy resource (audit B-7).
    // -------------------------------------------------------------------------
    const assetBucket = Bucket.fromBucketName(
      this,
      'ImportedAssetBucket',
      props.assetBucketName,
    );

    // -------------------------------------------------------------------------
    // S3 site bucket — holds the Next.js static export.  Private; CloudFront
    // reaches it via OAC.  Site bucket has only one bucket policy resource
    // (CDK's auto-generated OAC + the `enforceSSL` deny) — no second
    // `CfnBucketPolicy` competes for it, so `enforceSSL` is safe here.
    // Requirements: 11.1
    // -------------------------------------------------------------------------
    const siteBucket = new Bucket(this, 'SiteBucket', {
      blockPublicAccess: BlockPublicAccess.BLOCK_ALL,
      removalPolicy: RemovalPolicy.RETAIN,
      enforceSSL: true,
    });

    this.siteBucket = siteBucket;

    // -------------------------------------------------------------------------
    // ACM TLS certificate — must live in us-east-1 for CloudFront to use it.
    //
    // `DnsValidatedCertificate` is deprecated in newer aws-cdk-lib versions
    // (the comment in the original called this out).  The migration path is
    // a separate cert-only stack pinned to us-east-1 + cross-region refs;
    // tracked in the README upgrade notes.  Until that lands, keep the
    // existing path so we don't change behaviour during a security pass.
    //
    // Requirements: 11.10, 11.12
    // -------------------------------------------------------------------------
    const certificate = new DnsValidatedCertificate(this, 'SiteCertificate', {
      domainName: apexDomain,
      subjectAlternativeNames: [wwwDomain],
      hostedZone,
      region: 'us-east-1',
    });

    // -------------------------------------------------------------------------
    // CloudFront Function — URL rewriter.  Keeps clean URLs working for the
    // static export and rewrites admin dynamic routes onto the placeholder.
    // -------------------------------------------------------------------------
    const urlRewriterFn = new CloudFrontFunction(this, 'UrlRewriter', {
      code: FunctionCode.fromFile({
        filePath: path.join(__dirname, 'cf-url-rewriter.js'),
      }),
      comment: 'Rewrites clean URLs to /index.html for the Next.js static export',
    });

    const apiOrigin = new HttpOrigin(
      `${props.httpApi.apiId}.execute-api.${this.region}.amazonaws.com`,
    );

    // -------------------------------------------------------------------------
    // Custom cache policy — TTL window per Requirement 15.1.
    // [60 s, 86 400 s] ⇒ 1 minute floor (post-invalidation settling) up to
    // 24 hours ceiling (so missed invalidations can never wedge stale
    // content longer than that).
    // -------------------------------------------------------------------------
    const staticCachePolicy = new CachePolicy(this, 'StaticCachePolicy', {
      cachePolicyName: `${namePrefix}-static-cache`,
      comment: `${siteConfig.displayName} static cache policy — TTL window [60 s, 86 400 s].`,
      minTtl: Duration.seconds(60),
      defaultTtl: Duration.minutes(60),
      maxTtl: Duration.seconds(86400),
      enableAcceptEncodingGzip: true,
      enableAcceptEncodingBrotli: true,
    });

    // -------------------------------------------------------------------------
    // ResponseHeadersPolicy — security headers (audit S-5; OWASP A05)
    //
    // Adds HSTS, X-Content-Type-Options, X-Frame-Options, Referrer-Policy,
    // Content-Security-Policy, and Permissions-Policy to every response
    // served from the default and `/assets/*` behaviours.  `/api/*` skips
    // this policy because the API controls its own response headers and
    // the JSON content-type already forbids the framing/sniffing concerns
    // these headers address.
    //
    // Header-by-header rationale:
    //   - HSTS — 1 year, includeSubDomains, preload-eligible.  Safe for a
    //     site that already enforces HTTPS at CloudFront and serves no
    //     plain-HTTP content.
    //   - X-Content-Type-Options: nosniff — disables MIME sniffing.
    //   - X-Frame-Options: DENY — refuse to be framed by any origin.
    //     Modern browsers prefer `frame-ancestors 'none'` (in the CSP
    //     below) over X-Frame-Options; we ship both for old-browser
    //     coverage.
    //   - Referrer-Policy: strict-origin-when-cross-origin — modern default.
    //
    // Content-Security-Policy
    // -----------------------
    // A static-export Next.js site can't use per-request CSP nonces
    // (there's no SSR layer to inject them), so `script-src` keeps
    // `'unsafe-inline'` for Next's RSC hydration payload, the inline
    // theme-detection script next-themes injects, the JSON-LD blocks,
    // and the GA bootstrap snippet.  Even with `'unsafe-inline'` the
    // policy still meaningfully:
    //
    //   - Restricts external script origins to GA only
    //     (any XSS-inserted `<script src="https://evil/...">` is blocked).
    //   - Restricts external style origins to Google Fonts only.
    //   - Forbids `<object>` / `<embed>` (legacy Flash + plugin sinks).
    //   - Prevents framing from any origin via `frame-ancestors 'none'`.
    //   - Locks `<base href>` to same-origin via `base-uri 'self'`.
    //   - Locks form submissions to same-origin via `form-action 'self'`.
    //   - Upgrades any accidental HTTP subresource to HTTPS via
    //     `upgrade-insecure-requests`.
    //
    // `connect-src` lists the runtime XHR/fetch destinations: same-origin
    // (the `/api/*` proxy), the Cognito User Pool endpoint that
    // amazon-cognito-identity-js calls during sign-in/MFA, and the GA
    // collect endpoint.  `img-src` is intentionally permissive
    // (`https:`) so blog-post markdown can embed external images.
    //
    // Permissions-Policy
    // ------------------
    // Denies access to every powerful feature the site doesn't use
    // (camera, mic, geo, payment, sensors).  `interest-cohort=()` opts
    // out of Chrome's FLoC.
    // -------------------------------------------------------------------------
    const COGNITO_ENDPOINT = `https://cognito-idp.${this.region}.amazonaws.com`;
    const contentSecurityPolicy = [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' https://www.googletagmanager.com",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "img-src 'self' data: https:",
      "font-src 'self' https://fonts.gstatic.com",
      `connect-src 'self' ${COGNITO_ENDPOINT} https://www.google-analytics.com https://www.googletagmanager.com`,
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "object-src 'none'",
      'upgrade-insecure-requests',
    ].join('; ');

    const permissionsPolicy = [
      'camera=()',
      'microphone=()',
      'geolocation=()',
      'payment=()',
      'usb=()',
      'magnetometer=()',
      'gyroscope=()',
      'accelerometer=()',
      'interest-cohort=()',
    ].join(', ');

    const securityHeadersPolicy = new ResponseHeadersPolicy(
      this,
      'SecurityHeaders',
      {
        responseHeadersPolicyName: `${namePrefix}-security-headers`,
        comment: `${siteConfig.displayName} default security headers.`,
        securityHeadersBehavior: {
          strictTransportSecurity: {
            accessControlMaxAge: Duration.days(365),
            includeSubdomains: true,
            preload: true,
            override: true,
          },
          contentTypeOptions: { override: true },
          frameOptions: {
            frameOption: HeadersFrameOption.DENY,
            override: true,
          },
          referrerPolicy: {
            referrerPolicy:
              HeadersReferrerPolicy.STRICT_ORIGIN_WHEN_CROSS_ORIGIN,
            override: true,
          },
          contentSecurityPolicy: {
            contentSecurityPolicy,
            override: true,
          },
        },
        customHeadersBehavior: {
          customHeaders: [
            {
              header: 'Permissions-Policy',
              value: permissionsPolicy,
              override: true,
            },
          ],
        },
      },
    );

    // -------------------------------------------------------------------------
    // CloudFront access-log bucket (OWASP A09 — logging & monitoring)
    //
    // CloudFront writes standard-format access logs (one gzipped record per
    // viewer request) to this bucket.  Retention is 90 days — long enough
    // to investigate a security incident, short enough that storage cost
    // stays in cents/month at this site's traffic.
    //
    // Logs are useful for:
    //   - Audit trail of who-saw-what after a suspected compromise
    //   - Bot/probe traffic patterns (4xx spikes by IP / path)
    //   - Performance investigation (origin-fetch vs cache-hit ratios)
    //
    // Object ownership must be `BUCKET_OWNER_PREFERRED` so CloudFront can
    // write objects ACL-attributed to the awslogsdelivery group without
    // those objects becoming inaccessible to the bucket owner.
    // -------------------------------------------------------------------------
    const accessLogBucket = new Bucket(this, 'CloudFrontLogs', {
      bucketName: `${namePrefix}-cloudfront-logs-${Aws.ACCOUNT_ID}-${Aws.REGION}`,
      blockPublicAccess: BlockPublicAccess.BLOCK_ALL,
      encryption: BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      objectOwnership: ObjectOwnership.BUCKET_OWNER_PREFERRED,
      lifecycleRules: [
        {
          id: 'expire-after-90-days',
          enabled: true,
          expiration: Duration.days(90),
          abortIncompleteMultipartUploadAfter: Duration.days(7),
        },
      ],
      removalPolicy: RemovalPolicy.RETAIN,
    });

    const distribution = new Distribution(this, 'SiteDistribution', {
      defaultBehavior: {
        origin: S3BucketOrigin.withOriginAccessControl(siteBucket),
        viewerProtocolPolicy: ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        cachePolicy: staticCachePolicy,
        responseHeadersPolicy: securityHeadersPolicy,
        functionAssociations: [
          {
            function: urlRewriterFn,
            eventType: FunctionEventType.VIEWER_REQUEST,
          },
        ],
      },
      enableLogging: true,
      logBucket: accessLogBucket,
      logFilePrefix: 'cloudfront/',
      logIncludesCookies: false,
      additionalBehaviors: {
        '/api/*': {
          origin: apiOrigin,
          viewerProtocolPolicy: ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
          cachePolicy: CachePolicy.CACHING_DISABLED,
          allowedMethods: AllowedMethods.ALLOW_ALL,
          // Audit 4.10 — forward `Authorization` (and everything else
          // except Host) to API Gateway so the JWT reaches the authorizer.
          originRequestPolicy: OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
        },
        '/assets/*': {
          origin: S3BucketOrigin.withOriginAccessControl(assetBucket),
          viewerProtocolPolicy: ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
          cachePolicy: staticCachePolicy,
          responseHeadersPolicy: securityHeadersPolicy,
        },
      },
      domainNames: [apexDomain, wwwDomain],
      certificate,
      httpVersion: HttpVersion.HTTP2_AND_3,
      minimumProtocolVersion: SecurityPolicyProtocol.TLS_V1_2_2021,
      defaultRootObject: 'index.html',
      // Audit 4.11 — graceful 404 mapping.  Site bucket blocks public list,
      // so a missing object surfaces as 403; map that onto Next's 404 page.
      //
      // The previous version also mapped 404 → /404.html, but CloudFront's
      // errorResponses are distribution-level — that mapping silently
      // clobbered legitimate 404 JSON responses from the `/api/*` behaviour
      // (e.g. GET /api/posts/missing-slug, or a 404 from any future
      // endpoint).  Removed; the 403 mapping alone covers the static-page
      // case because S3 returns 403, not 404, for missing objects when
      // ListBucket is blocked.
      errorResponses: [
        {
          httpStatus: 403,
          responseHttpStatus: 404,
          responsePagePath: '/404.html',
          ttl: Duration.minutes(5),
        },
      ],
      comment: `${siteConfig.displayName} — public site distribution`,
    });

    // -------------------------------------------------------------------------
    // Alarm-destination SNS topic (OWASP A09 — security monitoring)
    //
    // A single topic backs every CloudWatch alarm in this stack so
    // alarm-action wiring stays uniform.  We always create the topic;
    // an email subscription is added only when `siteConfig.alarmEmail`
    // is set, so forks that haven't picked a destination still get a
    // valid (but silent) alarm pipeline.
    //
    // AWS sends a one-time SUBSCRIBE confirmation email when the
    // subscription is first created; the recipient has 3 days to click
    // the link or the subscription is dropped.
    // -------------------------------------------------------------------------
    const alarmTopic = new Topic(this, 'AlarmTopic', {
      topicName: `${namePrefix}-alarm-notifications`,
      displayName: `${siteConfig.displayName} alarm notifications`,
    });
    if (siteConfig.alarmEmail) {
      alarmTopic.addSubscription(new EmailSubscription(siteConfig.alarmEmail));
    }

    // -------------------------------------------------------------------------
    // 4xx error-rate alarm (OWASP A09 — security monitoring)
    //
    // Sustained 4xx spikes are the canonical signal of probe traffic —
    // attackers scanning for admin paths, SQL-injection probes against
    // `/api/*`, brute-force auth attempts, etc.  This alarm fires when
    // the 5-minute 4xx-error-rate exceeds 5% for two consecutive periods
    // (10 minutes sustained), which is well above the normal baseline
    // for a healthy site (typically <1%) but low enough to catch real
    // probe activity.
    //
    // `TreatMissingData.NOT_BREACHING` is important for a low-traffic
    // site — long quiet periods between requests must NOT silently
    // flip the alarm into ALARM state.
    //
    // Both ALARM and OK transitions fire so the operator gets the
    // "recovered" notification too — otherwise the inbox accumulates
    // alarms with no closure.
    // -------------------------------------------------------------------------
    const fourXxAlarm = new Alarm(this, 'Distribution4xxAlarm', {
      alarmName: `${namePrefix}-distribution-4xx-rate`,
      alarmDescription:
        'Sustained 4xx response rate at the CloudFront edge exceeds 5%. ' +
        'Investigate access logs for probe/scan traffic.',
      metric: distribution.metric4xxErrorRate({
        period: Duration.minutes(5),
        statistic: 'Average',
      }),
      threshold: 5,
      evaluationPeriods: 2,
      comparisonOperator:
        ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
      treatMissingData: TreatMissingData.NOT_BREACHING,
    });
    fourXxAlarm.addAlarmAction(new SnsAction(alarmTopic));
    fourXxAlarm.addOkAction(new SnsAction(alarmTopic));

    // -------------------------------------------------------------------------
    // Asset bucket policy — single resource owned by this stack (audit B-7).
    //
    // Combines (a) the OAC `s3:GetObject` allow for CloudFront and (b) the
    // `aws:SecureTransport=false` deny that StorageStack used to install
    // via `enforceSSL: true`.  CloudFormation only honours one bucket
    // policy resource per bucket, so both statements MUST live in the same
    // `CfnBucketPolicy`.  The Storage stack's auto-generated `enforceSSL`
    // policy has been removed; the deny lives here instead.
    //
    // Requirements: 11.1, 11.3
    // -------------------------------------------------------------------------
    new CfnBucketPolicy(this, 'AssetBucketCloudFrontPolicy', {
      bucket: props.assetBucketName,
      policyDocument: {
        Version: '2012-10-17',
        Statement: [
          new PolicyStatement({
            sid: 'AllowCloudFrontOacRead',
            effect: Effect.ALLOW,
            principals: [new ServicePrincipal('cloudfront.amazonaws.com')],
            actions: ['s3:GetObject'],
            resources: [`arn:${Aws.PARTITION}:s3:::${props.assetBucketName}/*`],
            conditions: {
              StringEquals: {
                'AWS:SourceArn': `arn:${Aws.PARTITION}:cloudfront::${Aws.ACCOUNT_ID}:distribution/${distribution.distributionId}`,
              },
            },
          }).toJSON(),
          new PolicyStatement({
            sid: 'DenyInsecureTransport',
            effect: Effect.DENY,
            principals: [new AnyPrincipal()],
            actions: ['s3:*'],
            resources: [
              `arn:${Aws.PARTITION}:s3:::${props.assetBucketName}`,
              `arn:${Aws.PARTITION}:s3:::${props.assetBucketName}/*`,
            ],
            conditions: {
              Bool: { 'aws:SecureTransport': 'false' },
            },
          }).toJSON(),
        ],
      },
    });

    // -------------------------------------------------------------------------
    // Route 53 A alias records — apex AND www → distribution.
    //
    // CloudFront itself accepts both names (they're both in
    // `domainNames` above and both covered by the ACM cert).  The
    // CF URL rewriter Function checks the Host header on each viewer
    // request and 301-redirects www → apex so the apex is the
    // canonical hostname and there's only one indexable origin for
    // SEO.  Visitors hitting www.<apex> would get a TLS cert error
    // without this DNS record (CF accepts the host but can't be
    // reached without a route to it).
    // -------------------------------------------------------------------------
    new ARecord(this, 'SiteAliasRecord', {
      zone: hostedZone,
      recordName: apexDomain,
      target: RecordTarget.fromAlias(new CloudFrontTarget(distribution)),
      comment: `Apex alias for ${apexDomain} → CloudFront`,
    });

    new ARecord(this, 'SiteAliasRecordWww', {
      zone: hostedZone,
      recordName: wwwDomain,
      target: RecordTarget.fromAlias(new CloudFrontTarget(distribution)),
      comment: `www alias for ${wwwDomain} → CloudFront (301-redirects to apex)`,
    });

    // -------------------------------------------------------------------------
    // Stack outputs — consumed by the CI/CD pipeline (s3 sync, invalidation)
    // and by ApiStack's WriteHandler (via SSM) for targeted invalidations.
    // -------------------------------------------------------------------------
    this.distributionId = distribution.distributionId;
    this.distributionDomainName = distribution.distributionDomainName;

    new cdk.CfnOutput(this, 'DistributionId', {
      value: this.distributionId,
      description: 'CloudFront distribution ID',
      exportName: `${namePrefix}-DistributionId`,
    });

    new cdk.CfnOutput(this, 'DistributionDomainName', {
      value: this.distributionDomainName,
      description: 'CloudFront distribution domain name',
      exportName: `${namePrefix}-DistributionDomainName`,
    });

    new cdk.CfnOutput(this, 'SiteBucketName', {
      value: siteBucket.bucketName,
      description: 'S3 bucket holding the Next.js static export',
      exportName: `${namePrefix}-SiteBucketName`,
    });

    // -------------------------------------------------------------------------
    // SSM Parameter — distribution ID cycle-breaker (audit 4.13).
    // -------------------------------------------------------------------------
    new StringParameter(this, 'DistributionIdParameter', {
      parameterName: ssmParamName,
      stringValue: this.distributionId,
      description: `${siteConfig.displayName} CloudFront distribution ID — read by the WriteHandler Lambda at cold start.`,
    });
  }
}
