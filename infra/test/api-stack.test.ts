import * as cdk from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';

import { ApiStack } from '../lib/api-stack';
import type { SiteConfig } from '../lib/site-config';
import { distributionIdSsmParamName } from '../lib/ssm-params';
import { StorageStack } from '../lib/storage-stack';

/**
 * CDK assertion tests for ApiStack.
 *
 * Requirements: 11.7, 11.8, 15.6
 */
describe('ApiStack', () => {
  let template: Template;

  const siteConfig: SiteConfig = {
    apexDomain: 'example.com',
    wwwDomain: 'www.example.com',
    namePrefix: 'example',
    displayName: 'example.com',
    gitHubRepo: 'example-owner/example-repo',
    alarmEmail: undefined,
  };
  const ssmParamName = distributionIdSsmParamName(siteConfig.namePrefix);

  beforeAll(() => {
    const app = new cdk.App();
    const env = { account: '123456789012', region: 'us-east-1' };

    const storageStack = new StorageStack(app, 'TestStorageStack', {
      env,
      siteConfig,
    });

    const apiStack = new ApiStack(app, 'TestApiStack', {
      env,
      siteConfig,
      table: storageStack.table,
      assetBucket: storageStack.assetBucket,
    });

    template = Template.fromStack(apiStack);
  });

  // ---------------------------------------------------------------------------
  // Lambda functions (Requirement 15.6)
  // ---------------------------------------------------------------------------

  describe('Lambda functions', () => {
    it('ReadHandler has ReservedConcurrentExecutions of 100', () => {
      template.hasResourceProperties('AWS::Lambda::Function', {
        ReservedConcurrentExecutions: 100,
        Environment: {
          Variables: Match.objectLike({
            TABLE_NAME: Match.anyValue(),
          }),
        },
      });
    });

    it('WriteHandler env carries the SSM parameter name (audit 4.13)', () => {
      template.hasResourceProperties('AWS::Lambda::Function', {
        ReservedConcurrentExecutions: 100,
        Environment: {
          Variables: Match.objectLike({
            TABLE_NAME: Match.anyValue(),
            ASSET_BUCKET: Match.anyValue(),
            CLOUDFRONT_DISTRIBUTION_ID_SSM_PARAM: ssmParamName,
          }),
        },
      });
    });

    it('exposes exactly two Node.js 24.x Lambda functions', () => {
      template.resourceCountIs('AWS::Lambda::Function', 2);
      template.allResourcesProperties('AWS::Lambda::Function', {
        ReservedConcurrentExecutions: 100,
        Runtime: 'nodejs24.x',
      });
    });
  });

  // ---------------------------------------------------------------------------
  // Cognito User Pool (Requirements 11.4, 9.1, 9.2)
  // ---------------------------------------------------------------------------

  describe('Cognito User Pool', () => {
    it('uses the namePrefix-derived pool name', () => {
      template.hasResourceProperties('AWS::Cognito::UserPool', {
        UserPoolName: 'example-admin-pool',
      });
    });

    it('disables self-registration', () => {
      template.hasResourceProperties('AWS::Cognito::UserPool', {
        AdminCreateUserConfig: {
          AllowAdminCreateUserOnly: true,
        },
      });
    });

    // -------------------------------------------------------------------------
    // Audit B-10 / D-6 — MFA OPTIONAL.  TOTP remains available and operators
    // are expected to enrol via the AWS console after first sign-in until
    // the Admin UI grows a TOTP enrolment screen.  See SECURITY.md.
    // -------------------------------------------------------------------------
    it('configures Cognito MFA as REQUIRED with TOTP only (Requirement 11.4)', () => {
      // The User Pool is created with `Mfa.REQUIRED` in api-stack.ts —
      // the admin UI's first-sign-in flow walks the user through TOTP
      // enrolment, so REQUIRED can be safely enforced from day zero.
      // SMS is intentionally disabled (`sms: false`), leaving only the
      // SOFTWARE_TOKEN_MFA factor on the pool.
      template.hasResourceProperties('AWS::Cognito::UserPool', {
        UserPoolName: 'example-admin-pool',
        MfaConfiguration: 'ON',
        EnabledMfas: ['SOFTWARE_TOKEN_MFA'],
      });
    });
  });

  // ---------------------------------------------------------------------------
  // Cognito User Pool Client — token validity (Audit Fix 5)
  // ---------------------------------------------------------------------------

  describe('Cognito User Pool Client', () => {
    it('configures a 7-day refresh token validity (audit Fix 5)', () => {
      template.hasResourceProperties('AWS::Cognito::UserPoolClient', {
        ClientName: 'example-admin-client',
        RefreshTokenValidity: 7 * 24 * 60,
        TokenValidityUnits: Match.objectLike({
          RefreshToken: 'minutes',
        }),
      });
    });

    it('keeps id and access token validity at 1 hour each', () => {
      template.hasResourceProperties('AWS::Cognito::UserPoolClient', {
        ClientName: 'example-admin-client',
        IdTokenValidity: 60,
        AccessTokenValidity: 60,
      });
    });

    it('opts in to user-existence error suppression (audit S-16)', () => {
      template.hasResourceProperties('AWS::Cognito::UserPoolClient', {
        ClientName: 'example-admin-client',
        PreventUserExistenceErrors: 'ENABLED',
      });
    });
  });

  // ---------------------------------------------------------------------------
  // API Gateway routes (Requirements 11.7, 11.8)
  // ---------------------------------------------------------------------------

  describe('API Gateway routes', () => {
    it.each([
      'POST /api/posts',
      'PUT /api/posts/{id}',
      'DELETE /api/posts/{id}',
      'POST /api/projects',
      'PUT /api/projects/{id}',
      'DELETE /api/projects/{id}',
      'POST /api/publications',
      'PUT /api/publications/{id}',
      'DELETE /api/publications/{id}',
      'POST /api/talks',
      'PUT /api/talks/{id}',
      'DELETE /api/talks/{id}',
      'POST /api/skills',
      'DELETE /api/skills/{id}',
      'GET /api/admin/posts',
    ])('write/admin route %s requires JWT', (routeKey) => {
      template.hasResourceProperties('AWS::ApiGatewayV2::Route', {
        RouteKey: routeKey,
        AuthorizationType: 'JWT',
        AuthorizerId: Match.anyValue(),
      });
    });

    it.each([
      'GET /api/posts',
      'GET /api/posts/{slug}',
      'GET /api/projects',
      'GET /api/publications',
      'GET /api/talks',
      'GET /api/skills',
    ])('public read route %s does NOT require auth', (routeKey) => {
      template.hasResourceProperties('AWS::ApiGatewayV2::Route', {
        RouteKey: routeKey,
        AuthorizationType: 'NONE',
      });
    });

    it('creates exactly one JWT authorizer', () => {
      template.resourceCountIs('AWS::ApiGatewayV2::Authorizer', 1);
    });
  });

  // ---------------------------------------------------------------------------
  // Audit S-3 — API Gateway throttling on the default stage
  // ---------------------------------------------------------------------------

  describe('API Gateway throttling', () => {
    it('configures default-route throttling on the auto-created stage', () => {
      template.hasResourceProperties('AWS::ApiGatewayV2::Stage', {
        DefaultRouteSettings: Match.objectLike({
          ThrottlingRateLimit: 50,
          ThrottlingBurstLimit: 100,
        }),
      });
    });
  });

  // ---------------------------------------------------------------------------
  // WriteHandler IAM scoping
  // ---------------------------------------------------------------------------

  describe('WriteHandler IAM (audit findings 4.13 + S-1)', () => {
    it('grants ssm:GetParameter scoped to the distribution-id parameter ARN', () => {
      // The WriteHandler reads two SSM parameters at cold start: the
      // CloudFront distribution ID (always) and the GitHub PAT (when
      // the auto-rebuild trigger is configured).  CDK renders the
      // two-element `resources` array as a JSON array of Fn::Join
      // intrinsics, so we match the distribution-id ARN as one entry
      // in the rendered array.
      template.hasResourceProperties('AWS::IAM::Policy', {
        PolicyDocument: Match.objectLike({
          Statement: Match.arrayWith([
            Match.objectLike({
              Effect: 'Allow',
              Action: 'ssm:GetParameter',
              Resource: Match.arrayWith([
                {
                  'Fn::Join': [
                    '',
                    Match.arrayWith([`:parameter${ssmParamName}`]),
                  ],
                },
              ]),
            }),
          ]),
        }),
      });
    });

    it('grants cloudfront:CreateInvalidation to the WriteHandler (audit S-1)', () => {
      template.hasResourceProperties('AWS::IAM::Policy', {
        PolicyDocument: Match.objectLike({
          Statement: Match.arrayWith([
            Match.objectLike({
              Sid: 'CloudFrontInvalidation',
              Effect: 'Allow',
              Action: Match.arrayWith(['cloudfront:CreateInvalidation']),
            }),
          ]),
        }),
      });
    });
  });
});
