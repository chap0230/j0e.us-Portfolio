import * as cdk from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { Code, Function as LambdaFunction, IFunction, Runtime } from 'aws-cdk-lib/aws-lambda';
import { Bucket, IBucket } from 'aws-cdk-lib/aws-s3';

import { CicdStack } from '../lib/cicd-stack';
import type { SiteConfig } from '../lib/site-config';

/**
 * CDK assertion tests for CicdStack.
 *
 * Requirements: 11.5, 11.6
 */
describe('CicdStack', () => {
  let template: Template;
  const account = '123456789012';
  const region = 'us-east-1';

  const siteConfig: SiteConfig = {
    apexDomain: 'example.com',
    wwwDomain: 'www.example.com',
    namePrefix: 'example',
    displayName: 'example.com',
    gitHubRepo: 'example-owner/example-repo',
    alarmEmail: undefined,
  };

  beforeAll(() => {
    const app = new cdk.App();
    const stubStack = new cdk.Stack(app, 'StubStack', {
      env: { account, region },
    });

    const siteBucket: IBucket = new Bucket(stubStack, 'StubSiteBucket');
    const readFn: IFunction = new LambdaFunction(stubStack, 'StubReadFn', {
      runtime: Runtime.NODEJS_24_X,
      handler: 'index.handler',
      code: Code.fromInline('exports.handler = async () => ({});'),
    });
    const writeFn: IFunction = new LambdaFunction(stubStack, 'StubWriteFn', {
      runtime: Runtime.NODEJS_24_X,
      handler: 'index.handler',
      code: Code.fromInline('exports.handler = async () => ({});'),
    });

    const stack = new CicdStack(app, 'TestCicdStack', {
      env: { account, region },
      siteConfig,
      siteBucket,
      distributionId: 'E1ABCDEFGHIJKL',
      readFn,
      writeFn,
    });

    template = Template.fromStack(stack);
  });

  // ---------------------------------------------------------------------------
  // gitHubRepo enforcement (audit S-14)
  // ---------------------------------------------------------------------------

  it('synth fails when gitHubRepo is missing (audit S-14)', () => {
    const app = new cdk.App();
    const stubStack = new cdk.Stack(app, 'BadStub', {
      env: { account, region },
    });
    const siteBucket: IBucket = new Bucket(stubStack, 'StubSiteBucket');
    const fn: IFunction = new LambdaFunction(stubStack, 'StubFn', {
      runtime: Runtime.NODEJS_24_X,
      handler: 'index.handler',
      code: Code.fromInline('exports.handler = async () => ({});'),
    });

    const noGitConfig: SiteConfig = {
      ...siteConfig,
      gitHubRepo: undefined,
    };

    expect(
      () =>
        new CicdStack(app, 'BadCicdStack', {
          env: { account, region },
          siteConfig: noGitConfig,
          siteBucket,
          distributionId: 'E1',
          readFn: fn,
          writeFn: fn,
        }),
    ).toThrow(/gitHubRepo/);
  });

  // ---------------------------------------------------------------------------
  // OIDC provider — issuer URL, audience, and BOTH GitHub thumbprints (B-2)
  // ---------------------------------------------------------------------------

  it('creates an OIDC provider with both published GitHub thumbprints', () => {
    template.hasResourceProperties('Custom::AWSCDKOpenIdConnectProvider', {
      Url: 'https://token.actions.githubusercontent.com',
      ClientIDList: ['sts.amazonaws.com'],
      ThumbprintList: [
        '6938fd4d98bab03faadb97b34396831e3780aea1',
        '1c58a3a8518e8759bf075b76b750d4f2df264fcd',
      ],
    });
  });

  // ---------------------------------------------------------------------------
  // Deploy role
  // ---------------------------------------------------------------------------

  it('creates the github-deploy role with namePrefix-derived name', () => {
    template.hasResourceProperties('AWS::IAM::Role', {
      RoleName: 'example-github-deploy-role',
    });
  });

  it('locks the trust policy to the configured repo + main branch', () => {
    template.hasResourceProperties('AWS::IAM::Role', {
      RoleName: 'example-github-deploy-role',
      AssumeRolePolicyDocument: Match.objectLike({
        Statement: Match.arrayWith([
          Match.objectLike({
            Action: 'sts:AssumeRoleWithWebIdentity',
            Effect: 'Allow',
            Condition: {
              StringEquals: {
                'token.actions.githubusercontent.com:aud': 'sts.amazonaws.com',
                'token.actions.githubusercontent.com:sub':
                  'repo:example-owner/example-repo:ref:refs/heads/main',
              },
            },
          }),
        ]),
      }),
    });
  });

  // ---------------------------------------------------------------------------
  // S3 + CloudFront permissions
  // ---------------------------------------------------------------------------

  it('grants S3 PutObject and DeleteObject on the site bucket', () => {
    template.hasResourceProperties('AWS::IAM::Role', {
      RoleName: 'example-github-deploy-role',
      Policies: Match.arrayWith([
        Match.objectLike({
          PolicyDocument: Match.objectLike({
            Statement: Match.arrayWith([
              Match.objectLike({
                Sid: 'SiteBucketWrite',
                Effect: 'Allow',
                Action: Match.arrayWith(['s3:PutObject', 's3:DeleteObject']),
              }),
            ]),
          }),
        }),
      ]),
    });
  });

  it('grants cloudfront:CreateInvalidation on the configured distribution', () => {
    template.hasResourceProperties('AWS::IAM::Role', {
      RoleName: 'example-github-deploy-role',
      Policies: Match.arrayWith([
        Match.objectLike({
          PolicyDocument: Match.objectLike({
            Statement: Match.arrayWith([
              Match.objectLike({
                Sid: 'CloudFrontInvalidation',
                Effect: 'Allow',
                Action: Match.arrayWith(['cloudfront:CreateInvalidation']),
              }),
            ]),
          }),
        }),
      ]),
    });
  });

  // ---------------------------------------------------------------------------
  // CloudFormation scoping (audit S-2)
  // ---------------------------------------------------------------------------

  it('grants CFN write verbs scoped to the Example*Stack family', () => {
    const expectedActions = [
      'cloudformation:CreateStack',
      'cloudformation:UpdateStack',
      'cloudformation:CreateChangeSet',
      'cloudformation:ExecuteChangeSet',
    ];
    template.hasResourceProperties('AWS::IAM::Role', {
      RoleName: 'example-github-deploy-role',
      Policies: Match.arrayWith([
        Match.objectLike({
          PolicyDocument: Match.objectLike({
            Statement: Match.arrayWith([
              Match.objectLike({
                Sid: 'CloudFormationWritesOnNonStorage',
                Effect: 'Allow',
                Action: Match.arrayWith(expectedActions),
                Resource: {
                  'Fn::Join': [
                    '',
                    Match.arrayWith([
                      `:cloudformation:${region}:${account}:stack/Example*Stack/*`,
                    ]),
                  ],
                },
              }),
            ]),
          }),
        }),
      ]),
    });
  });

  it('explicitly Denies CFN writes against the storage stack (audit S-2)', () => {
    template.hasResourceProperties('AWS::IAM::Role', {
      RoleName: 'example-github-deploy-role',
      Policies: Match.arrayWith([
        Match.objectLike({
          PolicyDocument: Match.objectLike({
            Statement: Match.arrayWith([
              Match.objectLike({
                Sid: 'DenyStorageStackWrites',
                Effect: 'Deny',
                Action: Match.arrayWith([
                  'cloudformation:UpdateStack',
                  'cloudformation:DeleteStack',
                  'cloudformation:CreateChangeSet',
                  'cloudformation:ExecuteChangeSet',
                ]),
                Resource: {
                  'Fn::Join': [
                    '',
                    Match.arrayWith([
                      `:cloudformation:${region}:${account}:stack/ExampleStorageStack/*`,
                    ]),
                  ],
                },
              }),
            ]),
          }),
        }),
      ]),
    });
  });

  it('does NOT include cloudformation:* anywhere', () => {
    const role = template.findResources('AWS::IAM::Role', {
      Properties: { RoleName: 'example-github-deploy-role' },
    });
    const policies = Object.values(role)[0]?.Properties?.Policies as Array<{
      PolicyDocument: {
        Statement: Array<{ Action: string | string[] }>;
      };
    }>;
    for (const policy of policies) {
      for (const stmt of policy.PolicyDocument.Statement) {
        const actions = Array.isArray(stmt.Action) ? stmt.Action : [stmt.Action];
        expect(actions).not.toContain('cloudformation:*');
      }
    }
  });

  // ---------------------------------------------------------------------------
  // Lambda + CDK bootstrap permissions
  // ---------------------------------------------------------------------------

  it('grants lambda:UpdateFunctionCode on the Read & Write handlers', () => {
    template.hasResourceProperties('AWS::IAM::Role', {
      RoleName: 'example-github-deploy-role',
      Policies: Match.arrayWith([
        Match.objectLike({
          PolicyDocument: Match.objectLike({
            Statement: Match.arrayWith([
              Match.objectLike({
                Sid: 'LambdaUpdateCode',
                Effect: 'Allow',
                Action: Match.arrayWith(['lambda:UpdateFunctionCode']),
              }),
            ]),
          }),
        }),
      ]),
    });
  });

  it('grants iam:PassRole scoped to cdk-* roles', () => {
    template.hasResourceProperties('AWS::IAM::Role', {
      RoleName: 'example-github-deploy-role',
      Policies: Match.arrayWith([
        Match.objectLike({
          PolicyDocument: Match.objectLike({
            Statement: Match.arrayWith([
              Match.objectLike({
                Sid: 'CdkPassExecutionRole',
                Effect: 'Allow',
                Action: 'iam:PassRole',
                Resource: {
                  'Fn::Join': [
                    '',
                    Match.arrayWith([`:iam::${account}:role/cdk-*`]),
                  ],
                },
              }),
            ]),
          }),
        }),
      ]),
    });
  });

  // ---------------------------------------------------------------------------
  // CFN output
  // ---------------------------------------------------------------------------

  it('exports the deploy role ARN as GitHubDeployRoleArn', () => {
    template.hasOutput('GitHubDeployRoleArn', {
      Export: { Name: 'example-GitHubDeployRoleArn' },
    });
  });
});
