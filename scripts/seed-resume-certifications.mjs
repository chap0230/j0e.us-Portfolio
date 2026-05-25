#!/usr/bin/env node
/**
 * One-off seed script for the Resume singleton's certifications array.
 *
 * Replaces `resume.certifications` with the placeholder list below —
 * edit the `CERTIFICATIONS` constant with your own entries before
 * running. The summary, jobs, education, and skillGroups fields are
 * preserved exactly as they exist on the singleton; only the
 * certifications array (and `updatedAt`) is touched.
 *
 * Idempotent — re-running yields the same DynamoDB item, modulo the
 * `updatedAt` timestamp.
 *
 * Usage:
 *   AWS_REGION=us-east-1 TABLE_NAME=example-content \
 *     node scripts/seed-resume-certifications.mjs
 *
 *   --dry-run   Print the next state without writing.
 *
 * Requires `dynamodb:GetItem` and `dynamodb:PutItem` on the table.
 */

import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
} from '@aws-sdk/lib-dynamodb';

const REGION = process.env.AWS_REGION ?? 'us-east-1';
const TABLE = process.env.TABLE_NAME ?? 'example-content';
const DRY_RUN = process.argv.includes('--dry-run');

const RESUME_KEY = { PK: 'RESUME#singleton', SK: 'RESUME#singleton' };

/**
 * Replace with your own certifications, sorted by issue date descending.
 *
 * Fields:
 *   - `name`   (required): Certification name.
 *   - `issuer` (required): Issuing organization.
 *   - `date`   (required): ISO `YYYY-MM` (year-month).
 *   - `url`    (required): Public verification URL (e.g. a Credly badge
 *                          shareable link).
 */
const CERTIFICATIONS = [
  {
    name: 'Example Certification',
    issuer: 'Example Issuer',
    date: '2024-01',
    url: 'https://example.com/credentials/example-1',
  },
];

async function loadResume(doc) {
  const out = await doc.send(new GetCommand({ TableName: TABLE, Key: RESUME_KEY }));
  return out.Item ?? null;
}

async function main() {
  const client = new DynamoDBClient({ region: REGION });
  const doc = DynamoDBDocumentClient.from(client);

  console.log(`Region: ${REGION}`);
  console.log(`Table:  ${TABLE}`);
  console.log(`Source: ${CERTIFICATIONS.length} certifications queued`);

  const current = await loadResume(doc);
  if (!current) {
    console.error(
      'Resume singleton not found at PK=SK=RESUME#singleton.  Refusing to ' +
        'create a blank resume just to seed certifications — populate the ' +
        'other sections via the admin UI first.',
    );
    process.exit(1);
  }
  console.log(
    `Existing: ${(current.certifications ?? []).length} certifications in singleton`,
  );

  const next = {
    ...current,
    certifications: CERTIFICATIONS,
    updatedAt: new Date().toISOString(),
  };

  if (DRY_RUN) {
    console.log('\n--dry-run: not writing.  Next certifications array:');
    console.log(JSON.stringify(next.certifications, null, 2));
    return;
  }

  await doc.send(new PutCommand({ TableName: TABLE, Item: next }));
  console.log(
    `\nDone: wrote ${CERTIFICATIONS.length} certifications to ${TABLE}.`,
  );
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
