import * as cdk from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';

import { StorageStack } from '../lib/storage-stack';
import type { SiteConfig } from '../lib/site-config';

/**
 * CDK assertion tests for StorageStack.
 *
 * Requirements: 11.3, 11.11
 */
describe('StorageStack', () => {
  let template: Template;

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
    const stack = new StorageStack(app, 'TestStorageStack', {
      env: { account: '123456789012', region: 'us-east-1' },
      siteConfig,
    });
    template = Template.fromStack(stack);
  });

  // ---------------------------------------------------------------------------
  // DynamoDB table
  // ---------------------------------------------------------------------------

  describe('DynamoDB table', () => {
    it('creates a table named <namePrefix>-content', () => {
      template.hasResourceProperties('AWS::DynamoDB::GlobalTable', {
        TableName: 'example-content',
      });
    });

    it('uses PK / SK string keys', () => {
      template.hasResourceProperties('AWS::DynamoDB::GlobalTable', {
        AttributeDefinitions: Match.arrayWith([
          { AttributeName: 'PK', AttributeType: 'S' },
          { AttributeName: 'SK', AttributeType: 'S' },
        ]),
        KeySchema: Match.arrayWith([
          { AttributeName: 'PK', KeyType: 'HASH' },
          { AttributeName: 'SK', KeyType: 'RANGE' },
        ]),
      });
    });

    it('defines the GSI1 secondary index', () => {
      template.hasResourceProperties('AWS::DynamoDB::GlobalTable', {
        GlobalSecondaryIndexes: Match.arrayWith([
          Match.objectLike({
            IndexName: 'GSI1',
            KeySchema: Match.arrayWith([
              { AttributeName: 'GSI1PK', KeyType: 'HASH' },
              { AttributeName: 'GSI1SK', KeyType: 'RANGE' },
            ]),
          }),
        ]),
      });
    });

    it('enables point-in-time recovery (PITR)', () => {
      template.hasResourceProperties('AWS::DynamoDB::GlobalTable', {
        Replicas: Match.arrayWith([
          Match.objectLike({
            PointInTimeRecoverySpecification: {
              PointInTimeRecoveryEnabled: true,
            },
          }),
        ]),
      });
    });

    // -------------------------------------------------------------------------
    // Audit S-6 — DynamoDB deletion protection.  Refuses a direct
    // `dynamodb:DeleteTable` call without first turning protection off.
    // -------------------------------------------------------------------------
    it('enables DynamoDB deletion protection (audit S-6)', () => {
      // TableV2 nests deletion protection inside the Replicas array (one
      // entry per region) rather than emitting it at the top level.
      template.hasResourceProperties('AWS::DynamoDB::GlobalTable', {
        Replicas: Match.arrayWith([
          Match.objectLike({
            DeletionProtectionEnabled: true,
          }),
        ]),
      });
    });
  });

  // ---------------------------------------------------------------------------
  // S3 asset bucket
  // ---------------------------------------------------------------------------

  describe('S3 asset bucket', () => {
    it('blocks all public access', () => {
      template.hasResourceProperties('AWS::S3::Bucket', {
        PublicAccessBlockConfiguration: {
          BlockPublicAcls: true,
          BlockPublicPolicy: true,
          IgnorePublicAcls: true,
          RestrictPublicBuckets: true,
        },
      });
    });

    // -------------------------------------------------------------------------
    // Audit B-1 — globally unique bucket name embeds account + region so
    // forks don't collide with the upstream `example-assets` bucket.
    // -------------------------------------------------------------------------
    it('uses an account+region-suffixed bucket name (audit B-1)', () => {
      // The bucket name renders as a CFN Fn::Join with intrinsic refs to
      // AWS::AccountId and AWS::Region.  Assert the literal prefix and the
      // presence of those refs without coupling to exact join structure.
      template.hasResourceProperties('AWS::S3::Bucket', {
        BucketName: {
          'Fn::Join': [
            '',
            Match.arrayWith([
              'example-assets-',
              { Ref: 'AWS::AccountId' },
              '-',
              { Ref: 'AWS::Region' },
            ]),
          ],
        },
      });
    });

    // -------------------------------------------------------------------------
    // Audit B-7 — the asset bucket policy lives in FrontendStack to avoid
    // two competing AWS::S3::BucketPolicy resources.  StorageStack must NOT
    // create a bucket policy for the asset bucket.  The site bucket's
    // policy lives in FrontendStack as well.
    // -------------------------------------------------------------------------
    it('does NOT create a bucket policy for the asset bucket (audit B-7)', () => {
      template.resourceCountIs('AWS::S3::BucketPolicy', 0);
    });
  });
});
