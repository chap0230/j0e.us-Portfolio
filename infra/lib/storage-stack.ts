import * as cdk from 'aws-cdk-lib';
import { Aws, RemovalPolicy } from 'aws-cdk-lib';
import { AttributeType, Billing, TableV2 } from 'aws-cdk-lib/aws-dynamodb';
import {
  BlockPublicAccess,
  Bucket,
  HttpMethods,
  IBucket,
} from 'aws-cdk-lib/aws-s3';
import { ITable } from 'aws-cdk-lib/aws-dynamodb';
import { Construct } from 'constructs';

import type { SiteConfig } from './site-config';

/**
 * Props for {@link StorageStack}.
 *
 * Receives the resolved {@link SiteConfig} so the DynamoDB table and S3
 * asset bucket use the configured `namePrefix` rather than hardcoded
 * literals.  This is important because S3 bucket names are globally
 * unique — a hardcoded bucket name would make every fork's first
 * `cdk deploy` fail with `BucketAlreadyExists`.
 */
export interface StorageStackProps extends cdk.StackProps {
  readonly siteConfig: SiteConfig;
}

/**
 * StorageStack provisions the persistent data layer:
 *   - DynamoDB single-table `<namePrefix>-content` with GSI1, on-demand
 *     billing, point-in-time recovery, and DynamoDB deletion protection.
 *   - S3 asset bucket `<namePrefix>-assets-<account>-<region>` for binary
 *     media (post images, project screenshots).  The account+region suffix
 *     is mandatory because S3 bucket names are globally unique.
 *
 * Both resources use `RemovalPolicy.RETAIN` to protect data across stack
 * updates and deletions.  The asset bucket's TLS-only deny lives in
 * FrontendStack — see the comment at the asset-bucket declaration below
 * (audit B-7).
 *
 * Requirements: 11.1, 11.3, 11.5, 11.11
 */
export class StorageStack extends cdk.Stack {
  /** The DynamoDB single-table used for all content entities. */
  public readonly table: ITable;

  /** The S3 bucket used for binary assets (post images, project screenshots). */
  public readonly assetBucket: IBucket;

  constructor(scope: Construct, id: string, props: StorageStackProps) {
    super(scope, id, props);

    const { namePrefix } = props.siteConfig;

    // -------------------------------------------------------------------------
    // DynamoDB single-table: <namePrefix>-content
    //
    // Single-table design — all content types (Post, Project, Publication,
    // Talk, SkillGroup) share this table.  Access patterns are served via
    // the primary key (PK/SK) and the GSI1 global secondary index
    // (GSI1PK/GSI1SK).
    //
    // Audit: S-6 — `deletionProtectionEnabled: true` adds a server-side
    // guard that even an `iam:DeleteTable` call will refuse until the
    // protection is explicitly removed.  This complements RETAIN (which
    // only protects against CFN-driven deletes) and the deploy-role's
    // explicit Deny on `cloudformation:DeleteStack` against the
    // storage stack (cicd-stack.ts).
    //
    // Requirements: 11.3, 11.11
    // -------------------------------------------------------------------------
    const table = new TableV2(this, 'ContentTable', {
      tableName: `${namePrefix}-content`,
      partitionKey: { name: 'PK', type: AttributeType.STRING },
      sortKey: { name: 'SK', type: AttributeType.STRING },
      globalSecondaryIndexes: [
        {
          indexName: 'GSI1',
          partitionKey: { name: 'GSI1PK', type: AttributeType.STRING },
          sortKey: { name: 'GSI1SK', type: AttributeType.STRING },
        },
      ],
      // On-demand billing — no capacity planning required for a personal
      // portfolio.
      billing: Billing.onDemand(),
      // Point-in-time recovery — enables restore to any second in the last
      // 35 days (Requirement 11.11).  Audit 4.12: structured spec form.
      pointInTimeRecoverySpecification: {
        pointInTimeRecoveryEnabled: true,
      },
      // Audit S-6: refuse a direct `dynamodb:DeleteTable` call without an
      // explicit prior `UpdateTable` to disable protection.
      deletionProtection: true,
      // RETAIN ensures the table (and all content) survives stack deletion.
      removalPolicy: RemovalPolicy.RETAIN,
    });

    this.table = table;

    // -------------------------------------------------------------------------
    // S3 asset bucket: <namePrefix>-assets-<account>-<region>
    //
    // Stores binary assets: post featured images and project screenshots.
    // Objects are served via CloudFront (/assets/* behavior) — direct
    // public access is blocked at the bucket level.
    //
    // Bucket naming (audit B-1)
    // -------------------------
    // S3 bucket names are globally unique across all AWS accounts.  A
    // hardcoded bucket name would block every fork's first deploy with
    // `BucketAlreadyExists`.  Embed the account ID and region in the name
    // so each installation produces a name that is guaranteed to be
    // distinct from the upstream (and from any other concurrent
    // deployment).
    //
    // We intentionally do NOT set `enforceSSL: true` here.  CDK's
    // `enforceSSL` adds an `aws:SecureTransport=false` deny statement to
    // the bucket's policy, which CloudFormation models as a separate
    // `AWS::S3::BucketPolicy` resource.  FrontendStack then attaches its
    // own `CfnBucketPolicy` (the OAC grant for CloudFront) to the same
    // bucket, and S3 only honors a single bucket policy per bucket — the
    // second `BucketPolicy` resource overwrites the first, silently
    // dropping the TLS-only deny (audit B-7).
    //
    // FrontendStack now owns the asset bucket policy entirely: it includes
    // both the OAC `s3:GetObject` allow AND the `aws:SecureTransport=false`
    // deny in a single combined `CfnBucketPolicy` resource.
    //
    // Requirements: 11.1, 11.3
    // -------------------------------------------------------------------------
    const { apexDomain } = props.siteConfig;
    const wwwDomain = `www.${apexDomain}`;

    const assetBucket = new Bucket(this, 'AssetBucket', {
      bucketName: `${namePrefix}-assets-${Aws.ACCOUNT_ID}-${Aws.REGION}`,
      // Block all public access — objects are served exclusively via
      // CloudFront OAC.
      blockPublicAccess: BlockPublicAccess.BLOCK_ALL,
      // RETAIN ensures assets survive stack deletion.
      removalPolicy: RemovalPolicy.RETAIN,
      // CORS — allow the admin UI to PUT directly to the bucket via the
      // presigned URLs minted by the write Lambda's
      // POST /api/admin/uploads/presign endpoint.  Only the apex + www
      // origins are trusted, and only PUT is opened (GET stays exclusively
      // CloudFront-mediated via the OAC policy in FrontendStack).
      cors: [
        {
          allowedOrigins: [`https://${apexDomain}`, `https://${wwwDomain}`],
          allowedMethods: [HttpMethods.PUT],
          allowedHeaders: ['Content-Type', 'Content-Length'],
          maxAge: 3000,
        },
      ],
    });

    this.assetBucket = assetBucket;
  }
}
