import * as cdk from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { HttpApi } from 'aws-cdk-lib/aws-apigatewayv2';
import { HostedZone } from 'aws-cdk-lib/aws-route53';

import { FrontendStack } from '../lib/frontend-stack';
import type { SiteConfig } from '../lib/site-config';
import { distributionIdSsmParamName } from '../lib/ssm-params';

/**
 * CDK assertion tests for FrontendStack.
 *
 * Requirements: 11.1, 11.9, 11.10, 11.12
 */
describe('FrontendStack', () => {
  let template: Template;

  const siteConfig: SiteConfig = {
    apexDomain: 'example.com',
    wwwDomain: 'www.example.com',
    namePrefix: 'example',
    displayName: 'example.com',
    gitHubRepo: 'example-owner/example-repo',
    alarmEmail: 'alerts@example.com',
  };
  const ssmParamName = distributionIdSsmParamName(siteConfig.namePrefix);

  beforeAll(() => {
    const app = new cdk.App();
    const env = { account: '123456789012', region: 'us-east-1' };

    const stubStack = new cdk.Stack(app, 'StubStack', { env });

    const hostedZone = HostedZone.fromHostedZoneAttributes(
      stubStack,
      'StubZone',
      {
        hostedZoneId: 'Z0123456789ABCDEFGHIJ',
        zoneName: 'example.com',
      },
    );

    const httpApi = HttpApi.fromHttpApiAttributes(stubStack, 'StubApi', {
      httpApiId: 'abcd1234ef',
    });

    const stack = new FrontendStack(app, 'TestFrontendStack', {
      env,
      siteConfig,
      httpApi,
      assetBucketName: 'example-test-assets',
      hostedZone,
    });

    template = Template.fromStack(stack);
  });

  it('default cache behavior redirects HTTP to HTTPS', () => {
    template.hasResourceProperties('AWS::CloudFront::Distribution', {
      DistributionConfig: Match.objectLike({
        DefaultCacheBehavior: Match.objectLike({
          ViewerProtocolPolicy: 'redirect-to-https',
        }),
      }),
    });
  });

  it('distribution has both apex and www aliases', () => {
    template.hasResourceProperties('AWS::CloudFront::Distribution', {
      DistributionConfig: Match.objectLike({
        Aliases: Match.arrayWith(['example.com', 'www.example.com']),
      }),
    });
  });

  it('viewer certificate enforces minimum TLS v1.2_2021', () => {
    template.hasResourceProperties('AWS::CloudFront::Distribution', {
      DistributionConfig: Match.objectLike({
        ViewerCertificate: Match.objectLike({
          MinimumProtocolVersion: 'TLSv1.2_2021',
        }),
      }),
    });
  });

  it('default cache behavior associates the URL rewriter on viewer-request', () => {
    template.resourceCountIs('AWS::CloudFront::Function', 1);
    template.hasResourceProperties('AWS::CloudFront::Distribution', {
      DistributionConfig: Match.objectLike({
        DefaultCacheBehavior: Match.objectLike({
          FunctionAssociations: Match.arrayWith([
            Match.objectLike({
              EventType: 'viewer-request',
              FunctionARN: Match.anyValue(),
            }),
          ]),
        }),
      }),
    });
  });

  it('/api/* behavior uses CACHING_DISABLED and allows all HTTP methods', () => {
    template.hasResourceProperties('AWS::CloudFront::Distribution', {
      DistributionConfig: Match.objectLike({
        CacheBehaviors: Match.arrayWith([
          Match.objectLike({
            PathPattern: '/api/*',
            CachePolicyId: '4135ea2d-6df8-44a3-9df3-4b5a84be39ad',
            AllowedMethods: Match.arrayWith([
              'GET',
              'HEAD',
              'OPTIONS',
              'PUT',
              'PATCH',
              'POST',
              'DELETE',
            ]),
          }),
        ]),
      }),
    });
  });

  it('creates a custom static cache policy with the spec TTL window', () => {
    template.resourceCountIs('AWS::CloudFront::CachePolicy', 1);
    template.hasResourceProperties('AWS::CloudFront::CachePolicy', {
      CachePolicyConfig: Match.objectLike({
        Name: 'example-static-cache',
        MinTTL: 60,
        DefaultTTL: 3600,
        MaxTTL: 86400,
      }),
    });
  });

  it('/api/* forwards Authorization via AllViewerExceptHostHeader (audit 4.10)', () => {
    template.hasResourceProperties('AWS::CloudFront::Distribution', {
      DistributionConfig: Match.objectLike({
        CacheBehaviors: Match.arrayWith([
          Match.objectLike({
            PathPattern: '/api/*',
            OriginRequestPolicyId: 'b689b0a8-53d0-40ab-baf2-68738e2966ac',
          }),
        ]),
      }),
    });
  });

  it('maps S3 403 to /404.html (audit 4.11)', () => {
    // The previous version of this stack also mapped CloudFront's own
    // 404 → /404.html, but `errorResponses` is distribution-level —
    // that mapping silently clobbered legitimate 404 JSON responses
    // from the `/api/*` behaviour (e.g. GET /api/posts/missing-slug).
    // The 403 mapping alone covers the static-page case because S3
    // returns 403 (not 404) for missing objects when ListBucket is
    // blocked.  See frontend-stack.ts:280-296 for the matching prose.
    template.hasResourceProperties('AWS::CloudFront::Distribution', {
      DistributionConfig: Match.objectLike({
        CustomErrorResponses: Match.arrayWith([
          Match.objectLike({
            ErrorCode: 403,
            ResponseCode: 404,
            ResponsePagePath: '/404.html',
          }),
        ]),
      }),
    });
  });

  it('does NOT map CloudFront 404 to /404.html (would clobber API 404s)', () => {
    template.hasResourceProperties('AWS::CloudFront::Distribution', {
      DistributionConfig: Match.objectLike({
        CustomErrorResponses: Match.not(
          Match.arrayWith([
            Match.objectLike({
              ErrorCode: 404,
              ResponsePagePath: '/404.html',
            }),
          ]),
        ),
      }),
    });
  });

  it('publishes the distribution ID to SSM', () => {
    template.resourceCountIs('AWS::SSM::Parameter', 1);
    template.hasResourceProperties('AWS::SSM::Parameter', {
      Name: ssmParamName,
      Type: 'String',
      Value: Match.anyValue(),
    });
  });

  // ---------------------------------------------------------------------------
  // Audit S-5 — security headers via ResponseHeadersPolicy
  // ---------------------------------------------------------------------------

  it('attaches a security-headers ResponseHeadersPolicy (audit S-5)', () => {
    template.hasResourceProperties('AWS::CloudFront::ResponseHeadersPolicy', {
      ResponseHeadersPolicyConfig: Match.objectLike({
        Name: 'example-security-headers',
        SecurityHeadersConfig: Match.objectLike({
          StrictTransportSecurity: Match.objectLike({
            AccessControlMaxAgeSec: 365 * 24 * 60 * 60,
            IncludeSubdomains: true,
            Preload: true,
            Override: true,
          }),
          ContentTypeOptions: { Override: true },
          FrameOptions: Match.objectLike({
            FrameOption: 'DENY',
            Override: true,
          }),
          ReferrerPolicy: Match.objectLike({
            ReferrerPolicy: 'strict-origin-when-cross-origin',
            Override: true,
          }),
        }),
      }),
    });
  });

  // ---------------------------------------------------------------------------
  // OWASP A05 — Content-Security-Policy + Permissions-Policy
  // ---------------------------------------------------------------------------

  it('ships a Content-Security-Policy with the expected directives', () => {
    // We assert the *directives we expect to see* rather than the
    // exact serialised string, so the test survives whitespace tweaks
    // and additive future-proofing (e.g. a new connect-src host).
    template.hasResourceProperties('AWS::CloudFront::ResponseHeadersPolicy', {
      ResponseHeadersPolicyConfig: Match.objectLike({
        SecurityHeadersConfig: Match.objectLike({
          ContentSecurityPolicy: Match.objectLike({
            Override: true,
            ContentSecurityPolicy: Match.stringLikeRegexp(
              [
                "default-src 'self'",
                'script-src .* https://www\\.googletagmanager\\.com',
                'style-src .* https://fonts\\.googleapis\\.com',
                'font-src .* https://fonts\\.gstatic\\.com',
                'connect-src .* https://cognito-idp\\..*\\.amazonaws\\.com',
                "frame-ancestors 'none'",
                "base-uri 'self'",
                "form-action 'self'",
                "object-src 'none'",
                'upgrade-insecure-requests',
              ].join('.*'),
            ),
          }),
        }),
      }),
    });
  });

  it('ships a Permissions-Policy via the custom-headers behavior', () => {
    template.hasResourceProperties('AWS::CloudFront::ResponseHeadersPolicy', {
      ResponseHeadersPolicyConfig: Match.objectLike({
        CustomHeadersConfig: Match.objectLike({
          Items: Match.arrayWith([
            Match.objectLike({
              Header: 'Permissions-Policy',
              Override: true,
              // The exact value enumerates several disabled features;
              // we just verify the most-likely-to-be-abused ones are
              // covered.
              Value: Match.stringLikeRegexp(
                'camera=\\(\\).*microphone=\\(\\).*geolocation=\\(\\)',
              ),
            }),
          ]),
        }),
      }),
    });
  });

  // ---------------------------------------------------------------------------
  // OWASP A09 — access logs + alarm on probe traffic
  // ---------------------------------------------------------------------------

  it('creates a dedicated CloudFront access-log bucket with 90-day retention', () => {
    // `BucketName` is a CFN Fn::Join (Aws.ACCOUNT_ID + Aws.REGION are
    // unresolved tokens at synth time), so we identify the log bucket
    // by its uniquely-named lifecycle rule and verify the other
    // hardening props on the same resource.
    template.hasResourceProperties(
      'AWS::S3::Bucket',
      Match.objectLike({
        PublicAccessBlockConfiguration: Match.objectLike({
          BlockPublicAcls: true,
          BlockPublicPolicy: true,
          IgnorePublicAcls: true,
          RestrictPublicBuckets: true,
        }),
        OwnershipControls: Match.objectLike({
          Rules: Match.arrayWith([
            Match.objectLike({ ObjectOwnership: 'BucketOwnerPreferred' }),
          ]),
        }),
        LifecycleConfiguration: Match.objectLike({
          Rules: Match.arrayWith([
            Match.objectLike({
              Id: 'expire-after-90-days',
              Status: 'Enabled',
              ExpirationInDays: 90,
            }),
          ]),
        }),
      }),
    );
  });

  it('configures the distribution to log to the access-log bucket', () => {
    template.hasResourceProperties('AWS::CloudFront::Distribution', {
      DistributionConfig: Match.objectLike({
        Logging: Match.objectLike({
          Bucket: Match.anyValue(),
          Prefix: 'cloudfront/',
          IncludeCookies: false,
        }),
      }),
    });
  });

  it('creates a 4xx-rate alarm on the distribution (OWASP A09)', () => {
    template.hasResourceProperties('AWS::CloudWatch::Alarm', {
      AlarmName: 'example-distribution-4xx-rate',
      MetricName: '4xxErrorRate',
      Namespace: 'AWS/CloudFront',
      Threshold: 5,
      EvaluationPeriods: 2,
      ComparisonOperator: 'GreaterThanOrEqualToThreshold',
      TreatMissingData: 'notBreaching',
    });
  });

  it('creates a single SNS topic for alarm notifications', () => {
    template.resourceCountIs('AWS::SNS::Topic', 1);
    template.hasResourceProperties('AWS::SNS::Topic', {
      TopicName: 'example-alarm-notifications',
    });
  });

  it('subscribes the configured alarm email to the SNS topic', () => {
    template.hasResourceProperties('AWS::SNS::Subscription', {
      Protocol: 'email',
      Endpoint: 'alerts@example.com',
    });
  });

  it('wires the 4xx alarm to fire on both ALARM and OK transitions', () => {
    // Both AlarmActions and OKActions point at the SNS topic so the
    // operator gets the recovered-state notification too.
    template.hasResourceProperties('AWS::CloudWatch::Alarm', {
      AlarmName: 'example-distribution-4xx-rate',
      AlarmActions: Match.arrayWith([Match.objectLike({ Ref: Match.anyValue() })]),
      OKActions: Match.arrayWith([Match.objectLike({ Ref: Match.anyValue() })]),
    });
  });

  // ---------------------------------------------------------------------------
  // Audit B-7 — combined OAC allow + TLS deny in a single bucket policy
  // ---------------------------------------------------------------------------

  it('attaches a single asset-bucket policy with OAC allow AND TLS deny (audit B-7)', () => {
    // Three CfnBucketPolicy resources after the OWASP A09 work:
    //   - SiteBucket policy (Origin Access Control)
    //   - AssetBucket policy (OAC allow + TLS deny — this test's focus)
    //   - CloudFrontLogs bucket policy (auto-added when `enableLogging`
    //     is set; grants the CloudFront LogDelivery service write access)
    template.resourceCountIs('AWS::S3::BucketPolicy', 3);

    template.hasResourceProperties('AWS::S3::BucketPolicy', {
      Bucket: 'example-test-assets',
      PolicyDocument: Match.objectLike({
        Statement: Match.arrayWith([
          Match.objectLike({
            Sid: 'AllowCloudFrontOacRead',
            Effect: 'Allow',
            Action: 's3:GetObject',
          }),
          Match.objectLike({
            Sid: 'DenyInsecureTransport',
            Effect: 'Deny',
            Action: 's3:*',
            Condition: {
              Bool: { 'aws:SecureTransport': 'false' },
            },
          }),
        ]),
      }),
    });
  });
});
